import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const dataDirectory = path.resolve(process.cwd(), "data");
const databasePath = path.resolve(dataDirectory, "e2e.db");
if (path.dirname(databasePath) !== dataDirectory || path.basename(databasePath) !== "e2e.db") throw new Error("Unsafe E2E database path");
fs.mkdirSync(dataDirectory, { recursive: true });
for (const suffix of ["", "-shm", "-wal"]) { const target = `${databasePath}${suffix}`; if (fs.existsSync(target)) fs.rmSync(target); }
const sqlite = new Database(databasePath); sqlite.pragma("foreign_keys = ON"); sqlite.pragma("busy_timeout = 5000");
migrate(drizzle(sqlite), { migrationsFolder: path.resolve(process.cwd(), "drizzle") }); sqlite.close();
