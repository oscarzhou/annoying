import { describe, expect, test } from "vitest";
import { DRAFT_SCHEMA_VERSION, parseDraftEnvelope } from "./draft-storage";

const scope = { userId: "oscar", householdId: "home", expenseId: "expense-1" as string | null };

describe("persisted expense drafts", () => {
  test("restores a draft only for the same user, household, expense, and revision binding", () => {
    const raw = JSON.stringify({ schemaVersion: DRAFT_SCHEMA_VERSION, userId: "oscar", householdId: "home", expenseId: "expense-1", expectedRevisionId: "rev-1", draft: { description: "Lunch" } });
    expect(parseDraftEnvelope(raw, scope)?.draft).toEqual({ description: "Lunch" });
    expect(parseDraftEnvelope(raw, scope)?.expectedRevisionId).toBe("rev-1");
    expect(parseDraftEnvelope(raw, { ...scope, userId: "rosie" })).toBeNull();
    expect(parseDraftEnvelope(raw, { ...scope, householdId: "other" })).toBeNull();
    expect(parseDraftEnvelope(raw, { ...scope, expenseId: "expense-2" })).toBeNull();
  });

  test("ignores old unversioned drafts", () => {
    expect(parseDraftEnvelope(JSON.stringify({ description: "Lunch", amount: "10" }), { ...scope, expenseId: null })).toBeNull();
    expect(parseDraftEnvelope("{", scope)).toBeNull();
  });
});
