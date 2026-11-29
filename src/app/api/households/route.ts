import { eq } from "drizzle-orm";
import { database } from "@/db/database";
import { household, membership, userPreference } from "@/db/schema";
import { requireCurrentMembership } from "@/features/auth/membership-service";
import { assertTrustedOrigin, householdContext, newId, readJsonBody, requireIdentifier, validHouseholdInput } from "@/features/auth/server";
import { initializeHouseholdLedger } from "@/features/ledger/currency-period-service";

export async function POST(request: Request) {
  try {
    assertTrustedOrigin(request);
    const { session, active } = await householdContext();
    const body = await readJsonBody(request);
    const input = validHouseholdInput(body.name, body.currency ?? "NZD", body.timezone ?? "Pacific/Auckland");
    if (!input) return Response.json({ error: "Enter a valid household name, supported currency, and IANA timezone." }, { status: 400 });
    const id = newId(); const now = new Date();
    database.sqlite.transaction(() => {
      requireCurrentMembership(active.household.id, session.user.id);
      database.db.insert(household).values({ id, name: input.name, defaultCurrency: input.currency, timezone: input.timezone, createdBy: session.user.id, createdAt: now, updatedAt: now }).run();
      database.db.insert(membership).values({ householdId: id, userId: session.user.id, role: "owner", createdAt: now }).run();
      initializeHouseholdLedger(id, input.currency, session.user.id, database, now.getTime());
      database.db.insert(userPreference).values({ userId: session.user.id, activeHouseholdId: id, updatedAt: now }).onConflictDoUpdate({ target: userPreference.userId, set: { activeHouseholdId: id, updatedAt: now } }).run();
    }).immediate();
    return Response.json({ id }, { status: 201 });
  } catch (error) { if (error instanceof Response) return error; return Response.json({ error: "Household could not be created." }, { status: 500 }); }
}

export async function PATCH(request: Request) {
  try {
    assertTrustedOrigin(request);
    const body = await readJsonBody(request);
    const context = await householdContext(requireIdentifier(body.householdId, "Household identifier"), true);
    const input = validHouseholdInput(body.name, context.active.household.defaultCurrency, body.timezone);
    if (!input) return Response.json({ error: "Enter valid household preferences." }, { status: 400 });
    if (body.currency !== undefined && body.currency !== context.active.household.defaultCurrency) {
      return Response.json({ error: "Currency changes require a confirmed effective date and are unavailable until the ledger settings milestone." }, { status: 409 });
    }
    database.sqlite.transaction(() => {
      requireCurrentMembership(context.active.household.id, context.session.user.id, true);
      database.db.update(household).set({ name: input.name, timezone: input.timezone, updatedAt: new Date() }).where(eq(household.id, context.active.household.id)).run();
    }).immediate();
    return Response.json({ ok: true });
  } catch (error) { if (error instanceof Response) return error; return Response.json({ error: "Household could not be updated." }, { status: 500 }); }
}
