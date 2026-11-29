export const DRAFT_SCHEMA_VERSION = 2;

export type DraftEnvelope<T> = {
  schemaVersion: number;
  userId: string;
  householdId: string;
  expenseId: string | null;
  expectedRevisionId: string | null;
  draft: T;
};

export function draftStorageKey(userId: string, householdId: string, expenseId?: string) {
  return `annoying-draft-v2:${userId}:${householdId}:${expenseId ?? "new"}`;
}

export function parseDraftEnvelope<T>(raw: string, scope: { userId: string; householdId: string; expenseId: string | null }): DraftEnvelope<T> | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DraftEnvelope<T>>;
    if (parsed.schemaVersion !== DRAFT_SCHEMA_VERSION) return null;
    if (parsed.userId !== scope.userId || parsed.householdId !== scope.householdId) return null;
    if ((parsed.expenseId ?? null) !== scope.expenseId) return null;
    if (typeof parsed.expectedRevisionId !== "string" && parsed.expectedRevisionId !== null) return null;
    if (!parsed.draft || typeof parsed.draft !== "object") return null;
    return {
      schemaVersion: DRAFT_SCHEMA_VERSION,
      userId: parsed.userId,
      householdId: parsed.householdId,
      expenseId: parsed.expenseId ?? null,
      expectedRevisionId: parsed.expectedRevisionId ?? null,
      draft: parsed.draft,
    };
  } catch {
    return null;
  }
}

export function legacyDraftKey(key: string) {
  return key.startsWith("annoying-real-capture-v1:") || key.startsWith("annoying-real-edit-v1:");
}
