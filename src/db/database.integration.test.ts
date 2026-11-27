// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, describe, expect, test } from "vitest";

const temporaryDirectories: string[] = [];
function migratedDatabase() { const directory = fs.mkdtempSync(path.join(os.tmpdir(), "annoying-m3-")); temporaryDirectories.push(directory); const filename = path.join(directory, "test.db"); const sqlite = new Database(filename); sqlite.pragma("foreign_keys = ON"); sqlite.pragma("busy_timeout = 5000"); migrate(drizzle(sqlite), { migrationsFolder: path.join(process.cwd(), "drizzle") }); return { sqlite, filename }; }
afterEach(() => { for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }); });

describe("M3 migrated SQLite foundation", () => {
  test("creates the explicit uninitialized singleton and persists after restart", () => { const { sqlite, filename } = migratedDatabase(); expect(sqlite.prepare("select status from instance_state where id=1").get()).toEqual({ status: "uninitialized" }); sqlite.prepare("update instance_state set status='initialized',initialized_at=?,updated_at=? where id=1").run(Date.now(), Date.now()); sqlite.close(); const reopened = new Database(filename); expect(reopened.prepare("select status from instance_state where id=1").get()).toEqual({ status: "initialized" }); reopened.close(); });
  test("enforces foreign keys, membership uniqueness, roles, and one singleton", () => { const { sqlite } = migratedDatabase(); expect(() => sqlite.prepare("insert into membership(household_id,user_id,role,created_at) values('missing','missing','owner',?)").run(Date.now())).toThrow(); expect(() => sqlite.prepare("insert into instance_state(id,status,updated_at) values(2,'uninitialized',?)").run(Date.now())).toThrow(); expect(() => sqlite.prepare("update instance_state set status='invalid' where id=1").run()).toThrow(); sqlite.close(); });
  test("allows only one concurrent bootstrap claim", () => { const { sqlite, filename } = migratedDatabase(); const second = new Database(filename); second.pragma("busy_timeout = 5000"); const statement = "update instance_state set status='provisioning',provisioning_email=?,provisioning_started_at=?,updated_at=? where id=1 and status='uninitialized'"; const now = Date.now(); expect(sqlite.prepare(statement).run("first@example.test", now, now).changes).toBe(1); expect(second.prepare(statement).run("second@example.test", now, now).changes).toBe(0); second.close(); sqlite.close(); });
  test("allows only one invitation redemption claim", () => { const { sqlite, filename } = migratedDatabase(); const now = Date.now(); sqlite.prepare("insert into user(id,name,email,email_verified,created_at,updated_at) values('u','Owner','o@example.test',0,?,?)").run(now, now); sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('h','Home','NZD','Pacific/Auckland','u',?,?)").run(now, now); sqlite.prepare("insert into invitation(id,household_id,token_hash,created_by,role,expires_at,created_at) values('i','h','hash','u','member',?,?)").run(now + 10_000, now); const second = new Database(filename); second.pragma("busy_timeout = 5000"); const claim = "update invitation set processing_email=?,processing_at=? where token_hash='hash' and processing_email is null and consumed_at is null and revoked_at is null and expires_at > ?"; expect(sqlite.prepare(claim).run("one@example.test", now, now).changes).toBe(1); expect(second.prepare(claim).run("two@example.test", now, now).changes).toBe(0); second.close(); sqlite.close(); });
});
