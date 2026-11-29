import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";

/** Timestamps written when 0003 and 0004 were briefly moved after 0002. They are not journal values. */
const historicalCreatedAt: Record<string, number> = {
  "0003_nostalgic_hellfire_club": 1796000000000,
  "0004_sour_randall": 1796100000000,
};

/** A table that exists only after this migration's SQL has been applied. */
const materializedTable: Record<string, string> = {
  "0000_graceful_pandemic": "user",
  "0003_nostalgic_hellfire_club": "category",
  "0004_sour_randall": "expense_participant",
};

export class MigrationHistoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationHistoryError";
  }
}

export type JournalMigration = { idx: number; tag: string; when: number; hash: string; sql: string };

export function readJournalMigrations(migrationsFolder: string): JournalMigration[] {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  const parsed = JSON.parse(fs.readFileSync(journalPath, "utf8")) as { entries?: unknown };
  if (!Array.isArray(parsed.entries) || parsed.entries.length === 0) throw new MigrationHistoryError("The migration journal has no entries.");
  return parsed.entries.map((entry, index) => {
    if (!isJournalEntry(entry) || entry.idx !== index) throw new MigrationHistoryError("The migration journal is not a contiguous list.");
    const sql = fs.readFileSync(path.join(migrationsFolder, `${entry.tag}.sql`), "utf8");
    return { idx: index, tag: entry.tag, when: entry.when, hash: migrationHash(sql), sql };
  });
}

export function executeMigrationSql(sqlite: Database.Database, sql: string) {
  for (const statement of migrationStatements(sql)) sqlite.exec(statement);
}

export function applySqlMigrations(sqlite: Database.Database, migrationsFolder: string) {
  const migrations = readJournalMigrations(migrationsFolder);
  const byTag = new Map(migrations.map((migration) => [migration.hash, migration]));
  if (byTag.size !== migrations.length) throw new MigrationHistoryError("The migration journal repeats a SQL hash.");
  sqlite.exec(`CREATE TABLE IF NOT EXISTS __drizzle_migrations (
    id SERIAL PRIMARY KEY,
    hash text NOT NULL,
    created_at numeric
  )`);
  const rows = sqlite.prepare("select hash, created_at as createdAt from __drizzle_migrations order by id").all() as Array<{ hash: unknown; createdAt: unknown }>;
  const recorded = new Map<string, number>();
  for (const row of rows) {
    if (typeof row.hash !== "string" || recorded.has(row.hash)) throw new MigrationHistoryError("Migration metadata contains a duplicate or invalid hash.");
    const migration = byTag.get(row.hash);
    if (!migration) throw new MigrationHistoryError(`Migration history has an unknown hash ${row.hash}.`);
    const createdAt = typeof row.createdAt === "number" || typeof row.createdAt === "string" ? Number(row.createdAt) : Number.NaN;
    const accepted = [migration.when, historicalCreatedAt[migration.tag]].filter((value): value is number => value !== undefined);
    if (!accepted.includes(createdAt)) throw new MigrationHistoryError(`Migration ${migration.tag} was recorded with created_at ${String(row.createdAt)}, which is not an accepted historical timestamp.`);
    recorded.set(row.hash, createdAt);
  }
  let missing = false;
  for (const migration of migrations) {
    if (recorded.has(migration.hash)) {
      if (missing) throw new MigrationHistoryError(`Migration ${migration.tag} is recorded, but an earlier migration is missing.`);
    } else {
      missing = true;
    }
  }
  const pending = migrations.filter((migration) => !recorded.has(migration.hash));
  sqlite.transaction(() => {
    for (const migration of pending) {
      const table = materializedTable[migration.tag];
      if (table && tableExists(sqlite, table)) throw new MigrationHistoryError(`Migration ${migration.tag} is not recorded, but table ${table} already exists.`);
      try {
        executeMigrationSql(sqlite, migration.sql);
      } catch (error) {
        if (error instanceof MigrationHistoryError) throw error;
        const detail = error instanceof Error ? error.message : "unknown error";
        throw new MigrationHistoryError(`Migration ${migration.tag} failed and was rolled back. ${detail}`);
      }
      sqlite.prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)").run(migration.hash, migration.when);
    }
  })();
}

function migrationHash(sql: string) {
  return crypto.createHash("sha256").update(sql).digest("hex");
}

function migrationStatements(sql: string) {
  return sql.split("--> statement-breakpoint").map((part) => part.trim()).filter((part) => part.length > 0);
}

function tableExists(sqlite: Database.Database, name: string) {
  return sqlite.prepare("select 1 as found from sqlite_master where type = 'table' and name = ?").get(name) !== undefined;
}

function isJournalEntry(value: unknown): value is { idx: number; tag: string; when: number } {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as { idx?: unknown; tag?: unknown; when?: unknown };
  return typeof entry.idx === "number" && typeof entry.tag === "string" && entry.tag.length > 0 && typeof entry.when === "number";
}
