import "server-only";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export function openDatabase(filename = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "annoying.db")) {
  if (filename !== ":memory:") fs.mkdirSync(path.dirname(filename), { recursive: true });
  const sqlite = new Database(filename);
  sqlite.pragma("foreign_keys = ON"); sqlite.pragma("busy_timeout = 5000"); sqlite.pragma("journal_mode = WAL");
  return { sqlite, db: drizzle(sqlite, { schema }) };
}

const globalDb = globalThis as typeof globalThis & { annoyingDatabase?: ReturnType<typeof openDatabase> };
export const database = globalDb.annoyingDatabase ?? openDatabase();
if (process.env.NODE_ENV !== "production") globalDb.annoyingDatabase = database;
