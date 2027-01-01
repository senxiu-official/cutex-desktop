import { describe, expect, it } from "vitest";
import { DEFAULT_REASONING_VIEW, migrateReasoningView, REASONING_VIEW_REV } from "../src/renderer/src/lib/reasoningView";

describe("migrateReasoningView", () => {
  it("defaults to collapsed", () => {
    expect(DEFAULT_REASONING_VIEW).toBe("collapsed");
    expect(migrateReasoningView(undefined, undefined)).toBe("collapsed");
    expect(migrateReasoningView("bogus", REASONING_VIEW_REV)).toBe("collapsed");
  });

  // Public-release defaults audit (2026-12-21): an unmarked value may be a choice; upgrades never change it.
  it("keeps 'expanded' saved before rev 2 (the old default or a choice: not known)", () => {
    expect(migrateReasoningView("expanded", undefined)).toBe("expanded");
    expect(migrateReasoningView("expanded", 1)).toBe("expanded");
  });

  it("keeps choices made since, and non-default old values", () => {
    expect(migrateReasoningView("expanded", REASONING_VIEW_REV)).toBe("expanded");
    expect(migrateReasoningView("hidden", undefined)).toBe("hidden");
    expect(migrateReasoningView("collapsed", undefined)).toBe("collapsed");
  });
});
