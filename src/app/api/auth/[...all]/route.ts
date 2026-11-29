import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { isPublicRegistrationPath } from "@/features/auth/route-security";
import { consumeRateLimit, requestRateLimitKey } from "@/features/auth/server";
const handler = toNextJsHandler(auth);
const guard = (method: keyof typeof handler) => async (request: Request) => { if (isPublicRegistrationPath(request.url)) return Response.json({ error: "Registration requires setup or a valid invitation." }, { status: 403 }); if (method === "POST" && new URL(request.url).pathname.toLowerCase().includes("/sign-in/")) consumeRateLimit(requestRateLimitKey(request, "login"), 10, 60_000); return handler[method](request); };
export const GET = guard("GET"); export const POST = guard("POST"); export const PATCH = guard("PATCH"); export const PUT = guard("PUT"); export const DELETE = guard("DELETE");
