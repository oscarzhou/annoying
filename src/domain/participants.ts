export function validateParticipantIds(values: readonly string[]) {
  if (!Array.isArray(values) || values.length === 0) throw new Error("At least one participant is required.");
  const normalized = values.map((value) => {
    if (typeof value !== "string" || !value.trim() || value.trim().length > 128) throw new Error("Participant identifiers must be non-empty strings.");
    return value.trim();
  });
  if (new Set(normalized).size !== normalized.length) throw new Error("Participants must be unique.");
  return [...normalized].sort((a, b) => a.localeCompare(b));
}
