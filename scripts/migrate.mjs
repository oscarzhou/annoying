import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";

const { applySqlMigrations } = await import(pathToFileURL(path.join(process.cwd(), "src/db/apply-sql-migrations.ts")).href);
const filename = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "annoying.db");
fs.mkdirSync(path.dirname(filename), { recursive: true });
const sqlite = new Database(filename);
sqlite.pragma("foreign_keys = ON");
sqlite.pragma("busy_timeout = 5000");
sqlite.pragma("journal_mode = WAL");
applySqlMigrations(sqlite, path.join(process.cwd(), "drizzle"));
sqlite.close();
console.log("Database migrations applied.");
