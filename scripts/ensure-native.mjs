import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

try {
  const Database = createRequire(import.meta.url)("better-sqlite3");
  new Database(":memory:").close();
} catch (error) {
  if (!(error instanceof Error) || !("code" in error) || error.code !== "ERR_DLOPEN_FAILED") throw error;
  console.log(`Rebuilding better-sqlite3 for Node ${process.version}`);
  const result = spawnSync("npm", ["rebuild", "better-sqlite3"], { stdio: "inherit", shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
