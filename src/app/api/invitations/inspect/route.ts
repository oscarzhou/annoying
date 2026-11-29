import { and, eq, gt, isNull } from "drizzle-orm";
import { database } from "@/db/database";
import { household, invitation } from "@/db/schema";
import { hashToken } from "@/features/auth/server";
export async function GET(request: Request) { const token = new URL(request.url).searchParams.get("token") ?? ""; if (token.length < 32) return Response.json({ valid: false }, { status: 404 }); const row = await database.db.select({ householdName: household.name, expiresAt: invitation.expiresAt }).from(invitation).innerJoin(household, eq(invitation.householdId, household.id)).where(and(eq(invitation.tokenHash, hashToken(token)), isNull(invitation.revokedAt), isNull(invitation.consumedAt), gt(invitation.expiresAt, new Date()))).get(); return Response.json(row ? { valid: true, ...row } : { valid: false }, { headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } }); }
