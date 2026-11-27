import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const port = readPort(args);
const detected = localOrigins(port);
const existing = (process.env.TRUSTED_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
const trustedOrigins = [...new Set([...existing, ...detected])];
if (trustedOrigins.some((origin) => origin.includes("*"))) {
  console.error("TRUSTED_ORIGINS cannot contain wildcards");
  process.exit(1);
}

process.env.TRUSTED_ORIGINS = trustedOrigins.join(",");
const phoneOrigin = detected.find((origin) => !origin.startsWith("http://localhost:") && !origin.startsWith("http://127.0.0.1:"));
if (!process.env.APP_BASE_URL) process.env.APP_BASE_URL = phoneOrigin ?? `http://127.0.0.1:${port}`;
if (!process.env.BETTER_AUTH_URL) process.env.BETTER_AUTH_URL = process.env.APP_BASE_URL;

console.log(`Trusted origins: ${process.env.TRUSTED_ORIGINS}`);

const nextPackage = createRequire(import.meta.url).resolve("next/package.json");
const nextBin = path.join(path.dirname(nextPackage), "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "start", ...args], { stdio: "inherit", env: process.env });
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});

function readPort(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-p" || arg === "--port") return argv[index + 1] ?? process.env.PORT ?? "3000";
    if (arg.startsWith("--port=")) return arg.slice("--port=".length);
    if (arg.startsWith("-p") && arg.length > 2) return arg.slice(2);
  }
  return process.env.PORT ?? "3000";
}

function localOrigins(serverPort) {
  const hosts = new Set(["localhost", "127.0.0.1"]);
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      const ipv4 = entry.family === "IPv4" || entry.family === 4;
      if (ipv4 && !entry.internal && !entry.address.startsWith("169.254.")) hosts.add(entry.address);
    }
  }
  return [...hosts].map((host) => `http://${host}:${serverPort}`);
}
