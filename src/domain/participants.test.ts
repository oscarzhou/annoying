import { describe, expect, test } from "vitest";
import { validateParticipantIds } from "./participants";

describe("participation rules", () => {
  test("normalizes a nonempty unique participant set into stable order", () => {
    expect(validateParticipantIds([" rosie ", "oscar"])).toEqual(["oscar", "rosie"]);
  });
  test("rejects empty, duplicate, malformed, and oversized identifiers", () => {
    expect(() => validateParticipantIds([])).toThrow(/one participant/);
    expect(() => validateParticipantIds(["oscar", "oscar"])).toThrow(/unique/);
    expect(() => validateParticipantIds([""])).toThrow(/non-empty/);
    expect(() => validateParticipantIds(["x".repeat(129)])).toThrow(/non-empty/);
  });
});
