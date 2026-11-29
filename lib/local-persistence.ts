import type Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const snapshotTables = ["rooms", "settings", "inventory", "inventory_photos", "photo_cleanup_queue", "inspections", "inspection_results", "inspection_unexpected_items", "transfers", "item_history", "app_metadata"] as const;

export function restoreLocalSnapshot(db: Database.Database, filename: string): boolean {
  return db.transaction(() => {
    // Never merge into, clear, or overwrite an initialized database.
    if (snapshotTables.some(table => Boolean(db.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get()))) return false;
    const snapshot = JSON.parse(fs.readFileSync(filename, "utf8"));
    if (snapshot?.format !== "EUROCAP-data-v1" || !snapshot.tables || !Array.isArray(snapshot.tables.rooms) || !Array.isArray(snapshot.tables.settings) || !Array.isArray(snapshot.tables.inventory) || snapshot.tables.settings.length !== 1 || snapshot.tables.settings[0]?.id !== 1) throw new Error("Invalid EUROCAP snapshot.");
    for (const table of snapshotTables) {
      const rows = snapshot.tables[table] ?? [];
      if (!Array.isArray(rows)) throw new Error("Invalid snapshot table: " + table);
      const allowed = new Set((db.prepare(`PRAGMA table_info("${table}")`).all() as {name: string}[]).map(column => column.name));
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Invalid snapshot row.");
        const columns = Object.keys(row);
        if (!columns.length || columns.some(column => !allowed.has(column))) throw new Error("Invalid snapshot columns: " + table);
        db.prepare(`INSERT INTO "${table}" (${columns.map(column => '"' + column + '"').join(",")}) VALUES (${columns.map(() => "?").join(",")})`).run(...columns.map(column => row[column]));
      }
    }
    if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error("Snapshot foreign key check failed.");
    return true;
  }).immediate();
}

let inFlight: Promise<void> | undefined;
export function dailyLocalBackup(database: Database.Database): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    if (!process.env.DATABASE_PATH || process.env.NODE_ENV === "test" || process.env.VERCEL || process.env.VERCEL_ENV) return;
    const directory = process.env.EUROCAP_BACKUP_DIR || path.join(path.dirname(path.resolve(process.env.DATABASE_PATH)), "sqlite-backups");
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const day = new Date().toISOString().slice(0, 10);
    const destination = path.join(directory, `eurocap-${day}.db`);
    if (!fs.existsSync(destination)) {
      const temporary = path.join(directory, `.${day}-${randomUUID()}.tmp`);
      try {
        fs.closeSync(fs.openSync(temporary, "wx", 0o600));
        await database.backup(temporary);
        fs.chmodSync(temporary, 0o600);
        // Publish atomically without overwriting another process's successful backup.
        try { fs.linkSync(temporary, destination); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      } finally { fs.rmSync(temporary, { force: true }); }
    }
    const copies = fs.readdirSync(directory).filter(name => /^eurocap-\d{4}-\d{2}-\d{2}\.db$/.test(name)).sort().reverse();
    for (const name of copies.slice(14)) fs.rmSync(path.join(directory, name), { force: true });
  })().finally(() => { inFlight = undefined; });
  return inFlight;
}

export function startLocalBackups(db: Database.Database) {
  if (!process.env.DATABASE_PATH || process.env.NODE_ENV === "test" || process.env.VERCEL || process.env.VERCEL_ENV) return;
  const run = () => { void dailyLocalBackup(db).catch(error => console.error("Local SQLite backup failed:", error)); };
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}
