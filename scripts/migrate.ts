import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import path from "node:path";
import fs from "node:fs";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

const filename = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "annoying.db");
fs.mkdirSync(path.dirname(filename), { recursive: true });
const sqlite = new Database(filename); sqlite.pragma("foreign_keys = ON"); sqlite.pragma("busy_timeout = 5000"); sqlite.pragma("journal_mode = WAL");
migrate(drizzle(sqlite), { migrationsFolder: path.join(process.cwd(), "drizzle") });
sqlite.close();
console.log("Database migrations applied.");
