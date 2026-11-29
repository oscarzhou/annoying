import { isLocalDate } from "@/domain/expense";
import { assertTrustedOrigin, householdContext, readJsonBody, requireIdentifier } from "@/features/auth/server";
import { householdCurrencyView, resolveCurrencyPeriod, scheduleHouseholdCurrencyChange } from "@/features/ledger/currency-period-service";

function failure(error: unknown) {
  if (error instanceof Response) return error;
  const message = error instanceof Error ? error.message : "Currency period unavailable.";
  const status = /owner/i.test(message) ? 403 : /not found/i.test(message) ? 404 : 400;
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const householdId = requireIdentifier(params.get("householdId"), "Household identifier");
    await householdContext(householdId);
    const date = params.get("date");
    if (date) {
      if (!isLocalDate(date)) return Response.json({ error: "A valid expense date is required." }, { status: 400 });
      const period = resolveCurrencyPeriod(householdId, date);
      return Response.json({ date, currency: period.currency, period });
    }
    return Response.json(householdCurrencyView(householdId));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    assertTrustedOrigin(request);
    const body = await readJsonBody(request);
    const householdId = requireIdentifier(body.householdId, "Household identifier");
    const context = await householdContext(householdId, true);
    if (typeof body.currency !== "string") return Response.json({ error: "Currency is invalid." }, { status: 400 });
    if (body.effectiveFrom !== undefined && typeof body.effectiveFrom !== "string") return Response.json({ error: "Effective date is invalid." }, { status: 400 });
    const period = scheduleHouseholdCurrencyChange({ householdId, actorUserId: context.session.user.id, currency: body.currency.toUpperCase(), effectiveFrom: body.effectiveFrom });
    return Response.json({ period, view: householdCurrencyView(householdId) });
  } catch (error) { return failure(error); }
}
