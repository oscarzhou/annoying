import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { database } from "@/db/database";
import * as schema from "@/db/schema";
import { env } from "./env";
import type { openDatabase } from "@/db/database";

export function createAuth(store: ReturnType<typeof openDatabase>) { return betterAuth({
  appName: "annoying.", baseURL: env.authURL, secret: env.authSecret, trustedOrigins: env.trustedOrigins,
  database: drizzleAdapter(store.db, { provider: "sqlite", schema, transaction: false }),
  emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128, autoSignIn: true },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  advanced: { useSecureCookies: env.authURL.startsWith("https://"), database: { validateSchema: true }, ipAddress: { ipAddressHeaders: env.trustedProxyHeaders, trustedProxies: env.trustedProxyCidrs } },
  rateLimit: { enabled: true, window: 60, max: 20, storage: "database", modelName: "rateLimit" },
  plugins: [nextCookies()],
}); }

export const auth = createAuth(database);
