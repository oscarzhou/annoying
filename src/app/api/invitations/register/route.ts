import { database } from "@/db/database";
import { user } from "@/db/schema";
import { eq } from "drizzle-orm";
import { claimInvitation, completeInvitationClaim, releaseInvitationClaim } from "@/features/auth/invitation-service";
import { assertTrustedOrigin, authJsonResponse, authResponseUserId, callAuth, consumeRateLimit, readJsonBody, requestRateLimitKey, stringInput } from "@/features/auth/server";

export async function POST(request: Request) {
  let claim: ReturnType<typeof claimInvitation> | null = null;
  try {
    assertTrustedOrigin(request); consumeRateLimit(requestRateLimitKey(request, "invite-register"), 8, 60_000);
    const body = await readJsonBody(request);
    const token = stringInput(body.token, { min: 32, max: 256 });
    const email = stringInput(body.email, { trim: true, lower: true, min: 3, max: 254 });
    const name = stringInput(body.name, { trim: true, min: 2, max: 80 });
    const password = stringInput(body.password, { min: 12, max: 128 });
    if (!token || !email?.includes("@") || !name || !password) return Response.json({ error: "Check the invitation and account details." }, { status: 400 });
    claim = claimInvitation(token, email);
    let authResponse = await callAuth("sign-up/email", { email, password, name });
    if (!authResponse.ok) authResponse = await callAuth("sign-in/email", { email, password });
    if (!authResponse.ok) { releaseInvitationClaim(claim); return Response.json({ error: "Account registration could not be completed." }, { status: 400 }); }
    const userId = await authResponseUserId(authResponse);
    if (!userId || !(await database.db.select({ id: user.id }).from(user).where(eq(user.id, userId)).get())) throw new Error("Authenticated account missing after invitation registration");
    completeInvitationClaim(claim, userId); claim = null;
    const response = authJsonResponse(authResponse, { ok: true }, 201); response.headers.set("referrer-policy", "no-referrer"); return response;
  } catch (error) {
    if (claim) releaseInvitationClaim(claim);
    if (error instanceof Response) return error;
    return Response.json({ error: "Invitation registration failed safely. Retry with the same details." }, { status: 500 });
  }
}
