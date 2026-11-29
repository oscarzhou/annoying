// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, test } from "vitest";
import { applySqlMigrations, executeMigrationSql, MigrationHistoryError, readJournalMigrations } from "./apply-sql-migrations";

const directories: string[] = [];
const folder = path.join(process.cwd(), "drizzle");
const bumpedCreatedAt = { "0003_nostalgic_hellfire_club": 1796000000000, "0004_sour_randall": 1796100000000 };

function temporaryDatabase() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "annoying-journal-"));
  directories.push(directory);
  const sqlite = new Database(path.join(directory, "test.db"));
  sqlite.pragma("foreign_keys = ON");
  return sqlite;
}

function record(sqlite: Database.Database, migrations: ReturnType<typeof readJournalMigrations>, createdAtFor: (tag: string, when: number) => number) {
  const insert = sqlite.prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)");
  for (const migration of migrations) insert.run(migration.hash, createdAtFor(migration.tag, migration.when));
}

function ensureMigrationTable(sqlite: Database.Database) {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS __drizzle_migrations (
    id SERIAL PRIMARY KEY,
    hash text NOT NULL,
    created_at numeric
  )`);
}

function seedIdentity(sqlite: Database.Database) {
  const now = 1_700_000_000_000;
  sqlite.prepare("insert into user(id,name,email,email_verified,created_at,updated_at) values('owner','Owner','owner@example.test',0,?,?)").run(now, now);
  sqlite.prepare("insert into account(id,account_id,provider_id,user_id,password,created_at,updated_at) values('account','owner','credential','owner','hashed-password',?,?)").run(now, now);
  sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('home','Home','NZD','Pacific/Auckland','owner',?,?)").run(now, now);
  sqlite.prepare("insert into membership(household_id,user_id,role,created_at) values('home','owner','owner',?)").run(now);
  sqlite.prepare("update instance_state set status='initialized', initialized_at=?, updated_at=? where id=1").run(now, now);
}

function seedLedger(sqlite: Database.Database) {
  const now = 1_700_000_000_000;
  sqlite.prepare("insert into household_currency_period(id,household_id,currency,effective_from,created_by,created_at) values('period','home','NZD','0001-01-01','owner',?)").run(now);
  sqlite.prepare("insert into expense(id,household_id,created_by,created_at,updated_at) values('expense','home','owner',?,?)").run(now, now);
  sqlite.prepare(`insert into expense_revision(id,expense_id,household_id,revision_number,currency_period_id,ledger_amount_minor,ledger_currency,original_text,description,expense_date,frequency,expectation,is_deleted,sealed_at,actor_user_id,created_at)
    values('revision','expense','home',1,'period',1250,'NZD','Lunch','Lunch','2026-11-27','one_off','expected',0,?,'owner',?)`).run(now, now);
  sqlite.prepare(`insert into expense_request(id,household_id,expense_id,operation,requester_user_id,proposed_revision_id,policy,candidate_user_ids,state,created_at)
    values('request','home','expense','create','owner','revision','all_required','["owner"]','pending',?)`).run(now);
  sqlite.prepare("insert into expense_approval(request_id,user_id,decision,comment,decided_at) values('request','owner','approve','kept',?)").run(now);
  sqlite.prepare("update expense_request set state='approved', decided_at=?, resolution_cause='decision' where id='request'").run(now);
  sqlite.prepare("update expense set current_revision_id='revision' where id='expense'").run();
}

function migrationRows(sqlite: Database.Database) {
  return sqlite.prepare("select hash, created_at as createdAt from __drizzle_migrations order by id").all();
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

describe("migration journal compatibility", () => {
  test("installs a clean database and does not replay migrations on startup", () => {
    const sqlite = temporaryDatabase();
    applySqlMigrations(sqlite, folder);
    const first = migrationRows(sqlite);
    expect(first).toHaveLength(5);
    expect(sqlite.prepare("select name from sqlite_master where type='table' and name='expense_participant'").get()).toEqual({ name: "expense_participant" });
    applySqlMigrations(sqlite, folder);
    expect(migrationRows(sqlite)).toEqual(first);
    sqlite.close();
  });

  test("upgrades an M3 database created from migrations 0000-0002 and keeps its accounts", () => {
    const sqlite = temporaryDatabase();
    const migrations = readJournalMigrations(folder);
    for (const migration of migrations.slice(0, 3)) executeMigrationSql(sqlite, migration.sql);
    ensureMigrationTable(sqlite);
    record(sqlite, migrations.slice(0, 3), (_tag, when) => when);
    seedIdentity(sqlite);
    sqlite.prepare("update household set default_currency='KWD', name='Kept Home' where id='home'").run();
    applySqlMigrations(sqlite, folder);
    expect(migrationRows(sqlite).map((row) => (row as { createdAt: number }).createdAt)).toEqual(migrations.map((migration) => migration.when));
    expect(sqlite.prepare("select email from user where id='owner'").get()).toEqual({ email: "owner@example.test" });
    expect(sqlite.prepare("select password from account where id='account'").get()).toEqual({ password: "hashed-password" });
    expect(sqlite.prepare("select name, default_currency as currency from household where id='home'").get()).toEqual({ name: "Kept Home", currency: "KWD" });
    expect(sqlite.prepare("select status from instance_state where id=1").get()).toEqual({ status: "initialized" });
    expect(sqlite.prepare("select currency from household_currency_period where household_id='home'").get()).toEqual({ currency: "KWD" });
    expect(sqlite.prepare("select count(*) as count from category where household_id='home'").get()).toEqual({ count: 15 });
    expect(sqlite.prepare("select name from sqlite_master where type='table' and name='expense_allocation'").get()).toBeUndefined();
    const before = migrationRows(sqlite);
    applySqlMigrations(sqlite, folder);
    expect(migrationRows(sqlite)).toEqual(before);
    sqlite.close();
  });

  test("reopens an M4.2 database recorded with the original timestamps without rewriting it", () => {
    const sqlite = temporaryDatabase();
    applySqlMigrations(sqlite, folder);
    seedIdentity(sqlite);
    seedLedger(sqlite);
    const recorded = migrationRows(sqlite);
    const journal = readJournalMigrations(folder);
    expect(recorded.map((row) => (row as { createdAt: number }).createdAt)).toEqual(journal.map((migration) => migration.when));
    applySqlMigrations(sqlite, folder);
    expect(migrationRows(sqlite)).toEqual(recorded);
    expect(sqlite.prepare("select description, ledger_amount_minor as amount from expense_revision where id='revision'").get()).toEqual({ description: "Lunch", amount: 1250 });
    expect(sqlite.prepare("select comment from expense_approval where request_id='request'").get()).toEqual({ comment: "kept" });
    expect(sqlite.prepare("select password from account where id='account'").get()).toEqual({ password: "hashed-password" });
    sqlite.close();
  });

  test("does not replay a database whose 0003 and 0004 rows use the bumped timestamps", () => {
    const sqlite = temporaryDatabase();
    const migrations = readJournalMigrations(folder);
    for (const migration of migrations) executeMigrationSql(sqlite, migration.sql);
    ensureMigrationTable(sqlite);
    record(sqlite, migrations, (tag, when) => bumpedCreatedAt[tag as keyof typeof bumpedCreatedAt] ?? when);
    seedIdentity(sqlite);
    seedLedger(sqlite);
    const recorded = migrationRows(sqlite);
    applySqlMigrations(sqlite, folder);
    expect(migrationRows(sqlite)).toEqual(recorded);
    expect(sqlite.prepare("select name from household where id='home'").get()).toEqual({ name: "Home" });
    expect(sqlite.prepare("select description from expense_revision where id='revision'").get()).toEqual({ description: "Lunch" });
    expect(sqlite.prepare("select comment from expense_approval where request_id='request'").get()).toEqual({ comment: "kept" });
    sqlite.close();
  });

  test("fails without changing data when migration history or schema does not match", () => {
    const sqlite = temporaryDatabase();
    const migrations = readJournalMigrations(folder);
    for (const migration of migrations.slice(0, 3)) executeMigrationSql(sqlite, migration.sql);
    ensureMigrationTable(sqlite);
    record(sqlite, migrations.slice(0, 3), (_tag, when) => when);
    seedIdentity(sqlite);
    sqlite.exec("create table category (id text primary key)");
    expect(() => applySqlMigrations(sqlite, folder)).toThrow(MigrationHistoryError);
    expect(sqlite.prepare("select email from user where id='owner'").get()).toEqual({ email: "owner@example.test" });
    expect(migrationRows(sqlite)).toHaveLength(3);
    sqlite.prepare("drop table category").run();
    sqlite.prepare("insert into __drizzle_migrations (hash, created_at) values('not-a-real-migration', 1)").run();
    expect(() => applySqlMigrations(sqlite, folder)).toThrow(/unknown hash/);
    sqlite.close();
  });

  test("fails when a later migration is recorded without the migrations before it", () => {
    const sqlite = temporaryDatabase();
    const migrations = readJournalMigrations(folder);
    const first = migrations[0];
    const second = migrations[1];
    const fourth = migrations[4];
    if (!first || !second || !fourth) throw new Error("The journal fixture is missing a migration.");
    for (const migration of [first, second]) executeMigrationSql(sqlite, migration.sql);
    ensureMigrationTable(sqlite);
    record(sqlite, [first, second, fourth], (tag, when) => bumpedCreatedAt[tag as keyof typeof bumpedCreatedAt] ?? when);
    seedIdentity(sqlite);
    expect(() => applySqlMigrations(sqlite, folder)).toThrow(/earlier migration is missing/);
    expect(migrationRows(sqlite)).toHaveLength(3);
    expect(sqlite.prepare("select name from sqlite_master where type='table' and name='category'").get()).toBeUndefined();
    expect(sqlite.prepare("select email from user where id='owner'").get()).toEqual({ email: "owner@example.test" });
    sqlite.close();
  });
});
