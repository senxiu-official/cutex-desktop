// workflows.empty only after a successful read; a failed read shows its error, not "no runs" (audit B5 workflows.empty).
import { describe, expect, it } from "vitest";
import { runListView } from "../src/renderer/src/modules/workflows/model";

describe("workflow run list view", () => {
  it("loading, list, empty and error are told apart", () => {
    expect(runListView(false, null, 0)).toBe("loading");
    expect(runListView(true, null, 0)).toBe("empty");
    expect(runListView(true, "workflow_runs: offline", 0)).toBe("error");
    // Runs read earlier stay listed under a later read error.
    expect(runListView(true, "workflow_runs: offline", 2)).toBe("list");
    expect(runListView(true, null, 2)).toBe("list");
  });
});
