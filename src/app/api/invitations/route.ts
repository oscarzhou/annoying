import { and, eq, isNull } from "drizzle-orm";
import { database } from "@/db/database";
import { invitation } from "@/db/schema";
import { requireCurrentMembership } from "@/features/auth/membership-service";
import { assertTrustedOrigin, consumeRateLimit, hashToken, householdContext, newBearerToken, newId, readJsonBody, requireIdentifier } from "@/features/auth/server";
import { env } from "@/lib/env";

export async function POST(request: Request) {
  try {
    assertTrustedOrigin(request); const body = await readJsonBody(request);
    const context = await householdContext(requireIdentifier(body.householdId, "Household identifier"), true);
    consumeRateLimit(`invite-create:${context.session.user.id}`, 10, 60_000);
    const token = newBearerToken(); const now = new Date();
    database.sqlite.transaction(() => {
      requireCurrentMembership(context.active.household.id, context.session.user.id, true);
      database.db.insert(invitation).values({ id: newId(), householdId: context.active.household.id, tokenHash: hashToken(token), createdBy: context.session.user.id, role: "member", createdAt: now, expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60_000) }).run();
    }).immediate();
    return Response.json({ url: new URL(`/invite?token=${encodeURIComponent(token)}`, env.baseURL).toString() }, { status: 201, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  } catch (error) { if (error instanceof Response) return error; return Response.json({ error: "Invitation could not be created." }, { status: 500 }); }
}

export async function DELETE(request: Request) {
  try {
    assertTrustedOrigin(request); const body = await readJsonBody(request);
    const context = await householdContext(requireIdentifier(body.householdId, "Household identifier"), true);
    const invitationId = requireIdentifier(body.invitationId, "Invitation identifier");
    const revoked = database.sqlite.transaction(() => {
      requireCurrentMembership(context.active.household.id, context.session.user.id, true);
      return database.db.update(invitation).set({ revokedAt: new Date() }).where(and(eq(invitation.id, invitationId), eq(invitation.householdId, context.active.household.id), isNull(invitation.consumedAt))).run().changes === 1;
    }).immediate();
    return Response.json({ revoked });
  } catch (error) { if (error instanceof Response) return error; return Response.json({ error: "Invitation could not be revoked." }, { status: 500 }); }
}
