import { describe, it, expect } from "vitest";
import { LEVEL_ORDER, LEVEL_LABELS, LEVEL_COLORS, levelIndex } from "@/lib/risk";

describe("risk levels", () => {
  it("orders levels from low to no_travel", () => {
    expect(LEVEL_ORDER).toHaveLength(5);
    expect(LEVEL_ORDER[0]).toBe("low");
    expect(LEVEL_ORDER[4]).toBe("no_travel");
  });

  it("returns the index of a level", () => {
    expect(levelIndex("severe")).toBe(3);
    expect(levelIndex("low")).toBe(0);
  });

  it("has a label and color for every level", () => {
    for (const level of LEVEL_ORDER) {
      expect(LEVEL_LABELS[level]).toBeTruthy();
      expect(LEVEL_COLORS[level]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(LEVEL_LABELS.no_travel).toBe("No travel");
  });
});
