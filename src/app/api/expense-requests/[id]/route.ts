import { householdContext, requireIdentifier } from "@/features/auth/server";
import { getRequest, LedgerError } from "@/features/ledger/expense-service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const householdId = requireIdentifier(new URL(request.url).searchParams.get("householdId"), "Household identifier");
    const context = await householdContext(householdId);
    return Response.json(getRequest(requireIdentifier((await params).id, "Request identifier"), householdId, context.session.user.id));
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof LedgerError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Request unavailable." }, { status: 500 });
  }
}
