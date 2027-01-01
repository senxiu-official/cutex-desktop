// @vitest-environment jsdom
// The commit counter (shared/commitCounter) with real React: installed before react-dom loads, every commit counts.
import { describe, expect, it } from "vitest";
import { commitsBetween, installCommitCounter } from "../src/shared/commitCounter";

describe("commit counter with react-dom", () => {
  it("counts the commits of a real root", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    installCommitCounter();
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { act } = React;
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(React.createElement("p", null, "one")));
    await act(async () => root.render(React.createElement("p", null, "two")));
    const state = (globalThis as { __cutexCommits?: { times: Float64Array; total: number } }).__cutexCommits;
    expect(state!.total).toBeGreaterThanOrEqual(2);
    expect(commitsBetween(state, 0, performance.now() + 1)).toBe(state!.total);
    await act(async () => root.unmount());
  });
});
