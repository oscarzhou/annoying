import "server-only";
import path from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { database } from "./database";

export function runMigrations() { migrate(database.db, { migrationsFolder: path.join(process.cwd(), "drizzle") }); }
