import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { restoreLocalSnapshot, snapshotTables } from "@/lib/local-persistence";

let db: Database.Database;
let directory: string;
let snapshotPath: string;
beforeEach(() => {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  for (const table of snapshotTables) db.exec(`CREATE TABLE "${table}" (id INTEGER PRIMARY KEY, name TEXT)`);
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "eurocap-restore-"));
  snapshotPath = path.join(directory, "latest.json");
});
afterEach(() => { db.close(); fs.rmSync(directory, { recursive: true, force: true }); });
function writeSnapshot(inventory: unknown[] = [{ id: 2, name: "school item" }]) {
  fs.writeFileSync(snapshotPath, JSON.stringify({ format: "EUROCAP-data-v1", tables: { rooms: [{id:1, name:"room"}], settings: [{id:1, name:"operator"}], inventory } }));
}
describe("local snapshot restoration", () => {
  it("imports an empty database and is idempotent", () => {
    writeSnapshot();
    expect(restoreLocalSnapshot(db, snapshotPath)).toBe(true);
    expect(db.prepare("SELECT name FROM inventory").pluck().get()).toBe("school item");
    expect(restoreLocalSnapshot(db, snapshotPath)).toBe(false);
  });
  it("never overwrites existing records, even if inventory is empty", () => {
    writeSnapshot();
    db.exec("INSERT INTO rooms VALUES (8, 'existing')");
    expect(restoreLocalSnapshot(db, snapshotPath)).toBe(false);
    expect(db.prepare("SELECT name FROM rooms").pluck().get()).toBe("existing");
  });
  it("rolls back all rows on an invalid snapshot", () => {
    writeSnapshot([{id:2, unexpected: "bad"}]);
    expect(() => restoreLocalSnapshot(db, snapshotPath)).toThrow();
    expect(db.prepare("SELECT count(*) FROM rooms").pluck().get()).toBe(0);
  });
});
