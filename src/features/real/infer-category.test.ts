import { describe, expect, test } from "vitest";
import { inferCategoryLabel } from "./infer-category";

describe("category inference", () => {
  test("treats meeting friends as socializing even when food is mentioned", () => {
    expect(inferCategoryLabel("buying snack to meet friends")).toBe("Socializing");
    expect(inferCategoryLabel("coffee with a friend")).toBe("Socializing");
  });

  test("uses a specific category when the description has one clear topic", () => {
    expect(inferCategoryLabel("snack")).toBe("Dining");
    expect(inferCategoryLabel("rent")).toBe("Housing");
    expect(inferCategoryLabel("bus to work")).toBe("Transport");
  });

  test("does not match a keyword inside a longer word", () => {
    expect(inferCategoryLabel("business cards")).toBeNull();
    expect(inferCategoryLabel("care package")).toBeNull();
  });

  test("falls back only when a category is required and nothing more specific matches", () => {
    expect(inferCategoryLabel("printer ink")).toBeNull();
    expect(inferCategoryLabel("printer ink", { allowFallback: true })).toBe("Other");
    expect(inferCategoryLabel("  ", { allowFallback: true })).toBeNull();
  });
});
