import { assertTrustedOrigin, householdContext, readJsonBody, requireIdentifier } from "@/features/auth/server";
import { archiveCategory, archiveTag, createCategory, createTag, listCategories, listTags, renameCategory, renameTag } from "@/features/ledger/taxonomy-service";

function failure(error: unknown) {
  if (error instanceof Response) return error;
  const message = error instanceof Error ? error.message : "Taxonomy request failed.";
  const status = /not found/i.test(message) ? 404 : 400;
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  try {
    const householdId = requireIdentifier(new URL(request.url).searchParams.get("householdId"), "Household identifier");
    await householdContext(householdId);
    return Response.json({ categories: listCategories(householdId), tags: listTags(householdId) });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    assertTrustedOrigin(request);
    const body = await readJsonBody(request);
    const householdId = requireIdentifier(body.householdId, "Household identifier");
    await householdContext(householdId);
    if (body.kind === "category") {
      if (typeof body.label !== "string") return Response.json({ error: "Category label is invalid." }, { status: 400 });
      return Response.json({ category: createCategory({ householdId, label: body.label, iconKey: typeof body.iconKey === "string" ? body.iconKey : undefined, colorKey: typeof body.colorKey === "string" ? body.colorKey : undefined }) }, { status: 201 });
    }
    if (body.kind === "tag") {
      if (typeof body.name !== "string") return Response.json({ error: "Tag name is invalid." }, { status: 400 });
      return Response.json({ tag: createTag({ householdId, name: body.name }) }, { status: 201 });
    }
    return Response.json({ error: "Taxonomy kind is invalid." }, { status: 400 });
  } catch (error) { return failure(error); }
}

export async function PATCH(request: Request) {
  try {
    assertTrustedOrigin(request);
    const body = await readJsonBody(request);
    const householdId = requireIdentifier(body.householdId, "Household identifier");
    await householdContext(householdId);
    const id = requireIdentifier(body.id, "Taxonomy identifier");
    if (body.kind === "category") {
      if (body.archived === true) archiveCategory(householdId, id);
      else if (typeof body.label === "string") renameCategory(householdId, id, body.label);
      else return Response.json({ error: "Category change is invalid." }, { status: 400 });
    } else if (body.kind === "tag") {
      if (body.archived === true) archiveTag(householdId, id);
      else if (typeof body.name === "string") renameTag(householdId, id, body.name);
      else return Response.json({ error: "Tag change is invalid." }, { status: 400 });
    } else return Response.json({ error: "Taxonomy kind is invalid." }, { status: 400 });
    return Response.json({ categories: listCategories(householdId), tags: listTags(householdId) });
  } catch (error) { return failure(error); }
}
