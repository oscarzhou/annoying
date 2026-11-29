import "server-only";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { database } from "@/db/database";
import { instanceState } from "@/db/schema";
import { resolveHouseholdContextForUser } from "./membership-service";
import { env } from "@/lib/env";
import { isSupportedCurrency } from "@/domain/money";

export const hashToken = (value: string) => createHash("sha256").update(value).digest("hex");
export const newBearerToken = () => randomBytes(32).toString("base64url");
export const newId = () => randomUUID();
export function validSetupToken(value: unknown) {
  if (typeof value !== "string") return false;
  const actual = Buffer.from(env.setupToken); const supplied = Buffer.from(value);
  return actual.length === supplied.length && timingSafeEqual(actual, supplied);
}
const jsonError = (error: string, status: number) => new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export function assertTrustedOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !env.trustedOrigins.includes(origin)) throw jsonError("This browser address is not allowed. Add it to TRUSTED_ORIGINS and restart the server.", 403);
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 16_384) throw jsonError("Request body too large", 413);
}
export async function readJsonBody(request: Request, maximumBytes = 16_384) {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") throw jsonError("Content-Type must be application/json", 415);
  if (!request.body) throw jsonError("Request body must be valid JSON", 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        throw jsonError("Request body too large", 413);
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    const parsed: unknown = JSON.parse(parts.join(""));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw jsonError("Request body must be a JSON object", 400);
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Response) throw error;
    throw jsonError("Request body must be valid JSON", 400);
  } finally {
    reader.releaseLock();
  }
}
export function stringInput(value: unknown, options: { trim?: boolean; lower?: boolean; min?: number; max: number }) {
  if (typeof value !== "string") return null;
  let result = options.trim ? value.trim() : value;
  if (options.lower) result = result.toLowerCase();
  if (result.length < (options.min ?? 0) || result.length > options.max) return null;
  return result;
}
export function requireIdentifier(value: unknown, label = "Identifier") {
  const identifier = typeof value === "string" ? value.trim() : "";
  if (!identifier || identifier.length > 128) throw jsonError(`${label} is required`, 400);
  return identifier;
}
export function requestRateLimitKey(request: Request, scope: string) {
  if (env.trustedProxyCidrs.length === 0) return `${scope}:shared`;
  for (const header of env.trustedProxyHeaders) {
    const value = request.headers.get(header)?.split(",", 1)[0]?.trim();
    if (value && value.length <= 128) return `${scope}:proxy:${value}`;
  }
  return `${scope}:shared`;
}
export async function currentSession() { return auth.api.getSession({ headers: await headers() }); }
export async function requireSession() { const value = await currentSession(); if (!value) throw new Response("Unauthorized", { status: 401 }); return value; }

export async function householdContext(requestedHouseholdId?: string, ownerOnly = false) {
  const sessionValue = await requireSession();
  const householdId = requestedHouseholdId === undefined ? undefined : requireIdentifier(requestedHouseholdId, "Household identifier");
  const context = await resolveHouseholdContextForUser(sessionValue.user.id, householdId, ownerOnly);
  return { session: sessionValue, ...context };
}

export async function instanceStatus() {
  return database.db.select().from(instanceState).where(eq(instanceState.id, 1)).get();
}

export async function callAuth(pathname: string, body: Record<string, unknown>) {
  return auth.handler(new Request(new URL(`/api/auth/${pathname}`, env.authURL), { method: "POST", headers: { "content-type": "application/json", origin: env.baseURL }, body: JSON.stringify(body) }));
}

export function authJsonResponse(authResponse: Response, body: Record<string, unknown>, status: number) {
  const responseHeaders = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  const cookies = typeof authResponse.headers.getSetCookie === "function" ? authResponse.headers.getSetCookie() : [authResponse.headers.get("set-cookie")].filter((value): value is string => Boolean(value));
  cookies.forEach((cookie) => responseHeaders.append("set-cookie", cookie));
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}
export async function authResponseUserId(authResponse: Response) {
  try {
    const payload = await authResponse.clone().json() as { user?: { id?: unknown } };
    return typeof payload.user?.id === "string" && payload.user.id ? payload.user.id : null;
  } catch { return null; }
}

export function consumeRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const transaction = database.sqlite.transaction(() => {
    const row = database.sqlite.prepare("select count, last_request as lastRequest from rate_limit where key = ?").get(key) as { count: number; lastRequest: number } | undefined;
    if (!row || now - row.lastRequest >= windowMs) { database.sqlite.prepare("insert into rate_limit(id,key,count,last_request) values(?,?,1,?) on conflict(key) do update set count=1,last_request=excluded.last_request").run(newId(), key, now); return; }
    if (row.count >= limit) throw jsonError("Too many requests", 429);
    database.sqlite.prepare("update rate_limit set count=count+1,last_request=? where key=?").run(now, key);
  }); transaction.immediate();
}

export const validHouseholdInput = (name: unknown, currency: unknown, timezone: unknown) => {
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanCurrency = typeof currency === "string" ? currency.toUpperCase() : "";
  const cleanTimezone = typeof timezone === "string" ? timezone : "";
  if (cleanName.length < 2 || cleanName.length > 80 || !isSupportedCurrency(cleanCurrency) || !env.supportedCurrencies.includes(cleanCurrency)) return null;
  try { new Intl.DateTimeFormat("en", { timeZone: cleanTimezone }).format(); } catch { return null; }
  return { name: cleanName, currency: cleanCurrency, timezone: cleanTimezone };
};
