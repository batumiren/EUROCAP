import type Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { readSheet } from "read-excel-file/node";
import { parse } from "csv-parse/sync";
import { CONDITIONS, STATUSES } from "@/lib/types";
import { AppError } from "@/lib/services";
import { getOperator } from "@/lib/db";

export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;
export const inventoryHeaders = ["ნივთის კოდი", "დასახელება", "ოთახი", "რაოდენობა", "მდგომარეობა", "სტატუსი", "ბოლო შემოწმების თარიღი", "აღწერა / შენიშვნა", "პასუხისმგებელი პირი", "რეგისტრაციის თარიღი", "არქივის მდგომარეობა"];
type Cell = string | number | boolean | Date | null;
export type ImportRows = Cell[][];

export async function parseInventoryFile(filename: string, contents: Buffer): Promise<ImportRows> {
  if (!contents.length || contents.length > IMPORT_MAX_BYTES) throw new AppError("აირჩიეთ არაცარიელი ფაილი, მაქსიმუმ 4 მბ.");
  try {
    if (/\.xlsx$/i.test(filename)) {
      let size = 0; let files = 0;
      // Inspect the ZIP directory before the spreadsheet library decompresses it.
      unzipSync(contents, { filter: entry => {
        size += entry.originalSize; files++;
        if (size > 32 * 1024 * 1024 || files > 500) throw new Error("Workbook too large");
        return false;
      } });
      const rows = await readSheet(contents);
      if (rows.length > 10001) throw new Error("Too many rows");
      return rows as ImportRows;
    }
    if (/\.csv$/i.test(filename)) {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(contents);
      const firstLine = text.split(/\r?\n/, 1)[0];
      const delimiter = firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
      const rows = parse(text, { bom: true, delimiter, skip_empty_lines: true, max_record_size: 100000, to: 10002 }) as ImportRows;
      if (rows.length > 10001) throw new Error("Too many rows");
      return rows;
    }
  } catch {
    throw new AppError("ფაილი ვერ წაიკითხა. გამოიყენეთ UTF-8 CSV ან XLSX (მაქსიმუმ 10 000 ჩანაწერი). ფორმულების ნაცვლად ჩაწერეთ მნიშვნელობები.");
  }
  throw new AppError("აირჩიეთ XLSX ან CSV ფაილი.");
}

function text(value: Cell | undefined) { return value === null || value === undefined ? "" : String(value); }
const dateFormatter = new Intl.DateTimeFormat("ka-GE", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tbilisi" });
function importedDate(value: Cell | undefined, previous: string | null, required: boolean) {
  const input = text(value).trim();
  if (previous && input === dateFormatter.format(new Date(previous))) return previous;
  if (!input && !required) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/.test(input)) {
    const date = new Date(input);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === input.slice(0, 10)) return date.toISOString();
  }
  // Existing exports use Georgian medium dates in Asia/Tbilisi.
  const match = input.match(/^(\d{1,2})\s+([^\s]+)\s+(\d{4}),?\s+(\d{1,2}):(\d{2})$/);
  const months = ["იან", "თებ", "მარ", "აპრ", "მაი", "ივნ", "ივლ", "აგვ", "სექ", "ოქტ", "ნოე", "დეკ"];
  if (match) {
    const month = months.indexOf(match[2].replace(/\.$/, "")) + 1;
    const date = new Date(`${match[3]}-${String(month).padStart(2, "0")}-${match[1].padStart(2, "0")}T${match[4].padStart(2, "0")}:${match[5]}:00+04:00`);
    if (month && !Number.isNaN(date.getTime()) && dateFormatter.format(date) === input) return date.toISOString();
  }
  throw new Error("თარიღი უნდა იყოს სწორი Excel თარიღი ან YYYY-MM-DD / ISO ფორმატში.");
}

type ImportRoom = { id: number | null; name: string; archived_at: string | null };

export function importInventoryRows(
  database: Database.Database,
  rows: ImportRows,
  apply = false,
  expectedRevision?: string,
  createMissing = false,
) {
  const runImport = database.transaction(() => {
    const headers = (rows[0] ?? []).map(value => text(value).trim());
    if (inventoryHeaders.some(header => headers.filter(value => value === header).length !== 1)) {
      throw new AppError("სვეტების სათაურები არ ემთხვევა ექსპორტს. გამოიყენეთ საიტიდან ჩამოტვირთული ფაილი და არ შეცვალოთ სათაურები.");
    }
    const seen = new Set<string>();
    const plans: Array<{ code: string; room: ImportRoom; old: Record<string, any> | undefined; values: unknown[]; previous: unknown[]; changed: boolean }> = [];
    const rooms = database.prepare("SELECT id,name,archived_at FROM rooms ORDER BY id").all() as ImportRoom[];
    const missingRooms = new Map<string, ImportRoom>();
    const findItem = database.prepare("SELECT * FROM inventory WHERE code=?");
    const now = new Date().toISOString();
    for (let index = 1; index < rows.length; index++) {
      const row = rows[index];
      if (row.every(value => !text(value).trim())) continue;
      const cell = (header: string) => row[headers.indexOf(header)];
      const code = text(cell(inventoryHeaders[0])).trim();
      try {
        if (!code || seen.has(code)) throw new Error("ნივთის კოდი ცარიელია ან მეორდება.");
        seen.add(code);
        const old = findItem.get(code) as Record<string, any> | undefined;
        if (!old && (!/^EUR-[0-9]{6,}$/.test(code) || !Number.isSafeInteger(Number(code.slice(4))) || Number(code.slice(4)) < 1)) {
          throw new Error("ახალი ნივთის კოდი უნდა იყოს EUR- ფორმატში (მაგალითად EUR-000001).");
        }
        const name = text(cell(inventoryHeaders[1])).trim();
        const roomName = text(cell(inventoryHeaders[2])).trim();
        if (!roomName) throw new Error("ოთახის დასახელება სავალდებულოა.");
        const roomKey = roomName.toLocaleLowerCase();
        let room = rooms.find(candidate => candidate.name.toLocaleLowerCase() === roomKey) ?? missingRooms.get(roomKey);
        if (!room) {
          room = { id: null, name: roomName, archived_at: null };
          missingRooms.set(roomKey, room);
        }
        const quantityText = text(cell(inventoryHeaders[3])).trim();
        const quantity = Number(quantityText);
        const condition = text(cell(inventoryHeaders[4])).trim();
        const status = text(cell(inventoryHeaders[5])).trim();
        const archive = text(cell(inventoryHeaders[10])).trim();
        if (!name) throw new Error("დასახელება სავალდებულოა.");
        if (!quantityText || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error("რაოდენობა უნდა იყოს დადებითი მთელი რიცხვი.");
        if (!CONDITIONS.includes(condition as typeof CONDITIONS[number])) throw new Error("მდგომარეობა არასწორია.");
        if (!STATUSES.includes(status as typeof STATUSES[number])) throw new Error("სტატუსი არასწორია.");
        if (!["აქტიური", "დაარქივებული"].includes(archive)) throw new Error("არქივის მდგომარეობა უნდა იყოს აქტიური ან დაარქივებული.");
        if (archive === "აქტიური" && room.archived_at) throw new Error("აქტიური ნივთი დაარქივებულ ოთახში ვერ განთავსდება.");
        const values = [name, room.id, quantity, condition, status, importedDate(cell(inventoryHeaders[6]), old?.last_inspected_at ?? null, false), text(cell(inventoryHeaders[7])).trim(), text(cell(inventoryHeaders[8])).trim(), importedDate(cell(inventoryHeaders[9]), old?.registered_at ?? null, true), archive === "დაარქივებული" ? old?.archived_at ?? now : null];
        const previous = old ? [old.name, old.room_id, old.quantity, old.condition, old.status, old.last_inspected_at, old.notes, old.responsible_person, old.registered_at, old.archived_at] : [];
        plans.push({ code, room, old, values, previous, changed: JSON.stringify(values) !== JSON.stringify(previous) });
      } catch (error) {
        throw new AppError(`სტრიქონი ${index + 1} (${code || "კოდის გარეშე"}): ${error instanceof Error ? error.message : "არასწორი მონაცემები."}`);
      }
    }
    if (!plans.length) throw new AppError("ფაილში ინვენტარის ჩანაწერები არ არის.");
    const revision = createHash("sha256").update(JSON.stringify({
      rows,
      matches: plans.map(({ old, room }) => [old, room]),
    })).digest("hex");
    if (apply && revision !== expectedRevision) throw new AppError("ინვენტარი შეიცვალა. თავიდან შეამოწმეთ ფაილი და დაადასტურეთ იმპორტი.", 409);
    const changes = plans.filter(plan => plan.changed);
    const created = plans.filter(plan => !plan.old).length;
    const newRooms = Array.from(missingRooms.values(), room => room.name);
    if (apply && !createMissing && (created || newRooms.length)) {
      throw new AppError("დაადასტურეთ ახალი ოთახებისა და ნივთების დამატება.", 409);
    }
    if (apply && changes.length) {
      const insertRoom = database.prepare("INSERT INTO rooms (name) VALUES (?)");
      for (const room of missingRooms.values()) {
        room.id = Number(insertRoom.run(room.name).lastInsertRowid);
      }
      const operator = getOperator(database);
      const update = database.prepare("UPDATE inventory SET name=?,room_id=?,quantity=?,condition=?,status=?,last_inspected_at=?,notes=?,responsible_person=?,registered_at=?,archived_at=?,updated_at=? WHERE id=?");
      const insertItem = database.prepare("INSERT INTO inventory (code,name,room_id,quantity,condition,status,last_inspected_at,notes,responsible_person,registered_at,archived_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
      const history = database.prepare("INSERT INTO item_history (inventory_id,action,details,operator_email,created_at) VALUES (?,?,?,?,?)");
      for (const plan of changes) {
        plan.values[1] = plan.room.id;
        if (!plan.old) {
          const id = Number(insertItem.run(plan.code, ...plan.values, now).lastInsertRowid);
          history.run(id, "ჩანაწერის შექმნა", "ფაილიდან იმპორტი", operator.operator_email, now);
          continue;
        }
        update.run(...plan.values, now, plan.old.id);
        const fields = ["დასახელება", "ოთახი", "რაოდენობა", "მდგომარეობა", "სტატუსი", "ბოლო შემოწმების თარიღი", "აღწერა / შენიშვნა", "პასუხისმგებელი პირი", "რეგისტრაციის თარიღი", "არქივის მდგომარეობა"];
        history.run(plan.old.id, "ფაილიდან იმპორტი", fields.filter((_, index) => plan.previous[index] !== plan.values[index]).join(", "), operator.operator_email, now);
      }
    }
    return { total: plans.length, updated: changes.length - created, created, unchanged: plans.length - changes.length, newRooms, revision };
  });
  return apply ? runImport.immediate() : runImport();
}
