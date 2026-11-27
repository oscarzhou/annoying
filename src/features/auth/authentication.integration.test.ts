// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, describe, expect, test } from "vitest";
import { openDatabase } from "@/db/database";
import { createAuth } from "@/lib/auth";
import { listHouseholdMemberships, resolveHouseholdContextForUser } from "./membership-service";

const directories: string[] = [];
function store() { const directory = fs.mkdtempSync(path.join(os.tmpdir(), "annoying-auth-")); directories.push(directory); const filename = path.join(directory, "test.db"); const sqlite = new Database(filename); migrate(drizzle(sqlite), { migrationsFolder: path.join(process.cwd(), "drizzle") }); sqlite.close(); return openDatabase(filename); }
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }); });

async function authenticated(db: ReturnType<typeof store>, email: string) {
  const instance = createAuth(db);
  const response = await instance.handler(new Request("http://localhost:3000/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ name: "Security Test", email, password: "valid-password-1234" }) }));
  expect(response.status).toBe(200);
  const payload = await response.clone().json() as { user: { id: string } };
  const cookieHeader = response.headers.getSetCookie().find((value) => value.includes("session"));
  if (!cookieHeader) throw new Error("Session cookie missing");
  return { instance, userId: payload.user.id, headers: new Headers({ cookie: cookieHeader.split(";", 1)[0] }) };
}

describe("real Better Auth session enforcement", () => {
  test("rejects an expired session", async () => { const db = store(); const account = await authenticated(db, "expired@example.test"); expect(await account.instance.api.getSession({ headers: account.headers })).not.toBeNull(); db.sqlite.prepare("update session set expires_at=? where user_id=?").run(Date.now() - 1, account.userId); expect(await account.instance.api.getSession({ headers: account.headers })).toBeNull(); db.sqlite.close(); });
  test("rejects a server-side revoked session", async () => { const db = store(); const account = await authenticated(db, "revoked@example.test"); db.sqlite.prepare("delete from session where user_id=?").run(account.userId); expect(await account.instance.api.getSession({ headers: account.headers })).toBeNull(); db.sqlite.close(); });
  test("revalidates revoked household membership while retaining other authorized access", async () => { const db = store(); const account = await authenticated(db, "member@example.test"); const now = Date.now(); for (const [id, name] of [["one", "One"], ["two", "Two"]]) { db.sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values(?,?,'NZD','Pacific/Auckland',?,?,?)").run(id, name, account.userId, now, now); db.sqlite.prepare("insert into membership(household_id,user_id,role,created_at) values(?,?,'owner',?)").run(id, account.userId, now); } expect(await account.instance.api.getSession({ headers: account.headers })).not.toBeNull(); db.sqlite.prepare("delete from membership where household_id='one' and user_id=?").run(account.userId); await expect(resolveHouseholdContextForUser(account.userId, "one", false, db)).rejects.toMatchObject({ status: 403 }); expect((await resolveHouseholdContextForUser(account.userId, "two", false, db)).active.household.id).toBe("two"); db.sqlite.prepare("delete from membership where household_id='two' and user_id=?").run(account.userId); expect(await listHouseholdMemberships(account.userId, db)).toEqual([]); await expect(resolveHouseholdContextForUser(account.userId, undefined, false, db)).rejects.toMatchObject({ status: 403 }); expect(await account.instance.api.getSession({ headers: account.headers })).not.toBeNull(); db.sqlite.close(); });
});
