import "server-only";
import path from "node:path";
import { provisionMissingDefaultCategories } from "@/features/ledger/taxonomy-service";
import { applySqlMigrations } from "./apply-sql-migrations";
import { database } from "./database";

export function runMigrations() {
  applySqlMigrations(database.sqlite, path.join(process.cwd(), "drizzle"));
  provisionMissingDefaultCategories(database);
}
