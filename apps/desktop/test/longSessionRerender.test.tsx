// @vitest-environment jsdom
// Long histories (perf 2026-12-01, 400 turns with 「全部」): per-row subscriptions must not re-render every row of
// the timeline on unrelated store changes. A sidebar refresh re-rendered every tool row, turn summary and file link
// (~1,200 components a refresh), and the 30 s clock re-rendered every turn's time even when its text stayed the same.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// lib/time starts its shared 30 s clock on import: fake timers from before that import.
vi.hoisted(() => { vi.useFakeTimers({ now: new Date(2026, 11, 1, 12, 0, 0) }); });
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  return {
    useApp: create(() => ({ sidebar: null as unknown, byHost: {}, hosts: { active: "local" }, selectedHost: null, selectedId: "s1", unrelated: 0 })),
    sidebarOf: (s: { sidebar: unknown }) => s.sidebar,
    agentHost: () => "local",
    featuresOf: () => new Set(),
    hostApi: () => ({}),
    viewHostIn: () => "local",
    viewOf: () => undefined,
  };
});

const { useApp } = await import("../src/renderer/src/store");
const { useConvWorkspace } = await import("../src/renderer/src/lib/conversationScope");
const { parseWorkspaceKey, workspaceKey, workspaceOf } = await import("../src/renderer/src/lib/workspace");
const { useWhen } = await import("../src/renderer/src/lib/time");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sidebar = (cwd: string, extra = 0) => ({
  active: [{ cutexSessionId: "s1", cwd }, ...Array.from({ length: extra }, (_, i) => ({ cutexSessionId: `x${i}`, cwd: "/x" }))],
  retired: [],
  hostRows: {},
  projects: { projects: [] },
}) as never;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("long-session row subscriptions", () => {
  it("workspaceOf answers once per sidebar snapshot and agent; its key round-trips", () => {
    const snap = sidebar("/work/a");
    const first = workspaceOf(snap, "s1");
    expect(first).toEqual({ scope: { kind: "session", id: "s1" }, root: "/work/a" });
    expect(workspaceOf(snap, "s1")).toBe(first);
    expect(workspaceOf(null, "s1")).toEqual({ scope: null, root: null });
    expect(parseWorkspaceKey(workspaceKey(first))).toEqual(first);
    expect(parseWorkspaceKey(workspaceKey(workspaceOf(snap, "nobody")))).toEqual({ scope: null, root: null });
  });

  it("a row reading its workspace re-renders when the root changes, not on every sidebar refresh", () => {
    let renders = 0;
    const roots: (string | null)[] = [];
    function Row() {
      renders++;
      roots.push(useConvWorkspace().root);
      return null;
    }
    useApp.setState({ sidebar: sidebar("/work/a") });
    act(() => root.render(h(Row)));
    expect(renders).toBe(1);
    // A refresh: a new snapshot with the same workspace (other agents changed), then an unrelated store change.
    act(() => useApp.setState({ sidebar: sidebar("/work/a", 3) }));
    act(() => useApp.setState({ unrelated: 1 } as never));
    expect(renders).toBe(1);
    act(() => useApp.setState({ sidebar: sidebar("/work/b") }));
    expect(renders).toBe(2);
    expect(roots.at(-1)).toBe("/work/b");
  });

  it("a turn's time re-renders on the clock only when its text changes", () => {
    let renders = 0;
    const texts: string[] = [];
    function When({ at }: { at: number }) {
      renders++;
      const text = useWhen(at, "en");
      texts.push(text);
      return null;
    }
    // Days ago: the text stays the same tick after tick.
    const old = Math.floor(new Date(2026, 10, 20, 9, 30).getTime() / 1000);
    act(() => root.render(h(When, { at: old })));
    const settled = renders;
    act(() => vi.advanceTimersByTime(30_000 * 4));
    expect(renders).toBe(settled);
    // Five minutes ago: "N min ago" moves with the clock.
    const recent = Math.floor(Date.now() / 1000) - 5 * 60;
    act(() => root.render(h(When, { at: recent })));
    const before = texts.at(-1);
    act(() => vi.advanceTimersByTime(30_000 * 4));
    expect(texts.at(-1)).not.toBe(before);
  });
});
