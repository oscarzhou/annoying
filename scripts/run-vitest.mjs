import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";

// Vitest 4.1 externalizes its own package by file URL. On Windows, Node
// treats file:///d:/ and file:///D:/ as different modules. Git Bash and
// npm launch this repo with a lowercase drive letter, while Vite's /@fs
// id uses the canonical uppercase drive. describe() then runs in a second
// @vitest/runner whose state was never installed, and collection throws
// before any test. Spawn the CLI from the native realpath so both copies
// share one module instance. This does not change the locked Vitest version.
const vitestPackage = createRequire(import.meta.url).resolve("vitest/package.json");
const vitestBin = realpathSync.native(path.join(path.dirname(vitestPackage), "vitest.mjs"));
const child = spawn(process.execPath, [vitestBin, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
