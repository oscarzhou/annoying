import { database } from "@/db/database";
import { user } from "@/db/schema";
import { eq } from "drizzle-orm";
import { assertTrustedOrigin, authJsonResponse, authResponseUserId, callAuth, consumeRateLimit, readJsonBody, requestRateLimitKey, stringInput, validHouseholdInput, validSetupToken } from "@/features/auth/server";
import { claimSetup, completeSetup, releaseSetupClaim } from "@/features/auth/setup-service";

export async function POST(request: Request) {
  let claim: ReturnType<typeof claimSetup> | null = null;
  try {
    assertTrustedOrigin(request); consumeRateLimit(requestRateLimitKey(request, "setup"), 5, 60_000);
    const body = await readJsonBody(request);
    if (!validSetupToken(body.setupToken)) return Response.json({ error: "Setup credentials are invalid." }, { status: 403 });
    const group = validHouseholdInput(body.householdName, body.currency ?? "NZD", body.timezone ?? "Pacific/Auckland");
    const email = stringInput(body.email, { trim: true, lower: true, min: 3, max: 254 });
    const name = stringInput(body.name, { trim: true, min: 2, max: 80 });
    const password = stringInput(body.password, { min: 12, max: 128 });
    if (!group || !email?.includes("@") || !name || !password) return Response.json({ error: "Check the setup fields and password requirements." }, { status: 400 });
    claim = claimSetup(email);
    let authResponse = await callAuth("sign-up/email", { email, password, name });
    if (!authResponse.ok) authResponse = await callAuth("sign-in/email", { email, password });
    if (!authResponse.ok) { releaseSetupClaim(claim); return Response.json({ error: "Account setup could not be completed." }, { status: 400 }); }
    const userId = await authResponseUserId(authResponse);
    if (!userId || !(await database.db.select({ id: user.id }).from(user).where(eq(user.id, userId)).get())) throw new Error("Authenticated account missing after setup");
    completeSetup(claim, userId, group); claim = null;
    return authJsonResponse(authResponse, { ok: true }, 201);
  } catch (error) {
    if (claim) releaseSetupClaim(claim);
    if (error instanceof Response) return error;
    console.error("Setup failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Setup could not be completed. Retry with the same account after recovery if required." }, { status: 500 });
  }
}
