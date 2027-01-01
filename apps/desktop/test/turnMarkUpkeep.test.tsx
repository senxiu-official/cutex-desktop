// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SidebarSnapshot } from "../src/shared/ipc";
import { useApp } from "../src/renderer/src/store";
import { useTurnMarkUpkeep } from "../src/renderer/src/lib/attentionView";
import { useDesks } from "../src/renderer/src/lib/deskStore";
import { setFoldedTest } from "../src/renderer/src/lib/foldedTest";
import { defaultLayout } from "../src/renderer/src/lib/paneLayout";
import { usePanes } from "../src/renderer/src/lib/paneStore";
import { beginResumeForTest, resetResumeGateForTest } from "../src/renderer/src/lib/resumeGate";
import { viewKey } from "../src/renderer/src/lib/viewKey";
import { startWindowRoute } from "../src/renderer/src/lib/windowRoute";
import { noteShownIn, resetWindowsForTest } from "../src/renderer/src/lib/windowScope";
import { markSeenOn, recordTurnEndOn, turnMarksOn } from "../src/renderer/src/lib/turnUnread";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Upkeep() {
  useTurnMarkUpkeep();
  return null;
}
const original = useApp.getState();
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  useApp.setState({ sidebar: null, byHost: {}, hosts: null, selectedId: null, selectedHost: null, views: {}, view: { kind: "conversation" } });
  root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Upkeep)));
});
afterEach(() => {
  act(() => root.unmount());
  resetResumeGateForTest();
  setFoldedTest(null);
  resetWindowsForTest();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const host of ["local", "ssh"]) for (const id of Object.keys(turnMarksOn(host))) markSeenOn(host, id);
  useApp.setState(original, true);
});

const unread = (id: string, host = "local") => recordTurnEndOn(host, id, { turnId: "old", status: "failed" }, false, 100);
function publish(ids: string[], flags: Partial<SidebarSnapshot> = {}) {
  const active = ids.map(cutexSessionId => ({
    cutexSessionId, runtime: { activeTurnId: "new", activeTurnObservedAt: new Date(200).toISOString() },
  })) as SidebarSnapshot["active"];
  useApp.setState({ sidebar: { active, retired: [], hostRows: {}, projects: null, ...flags } });
}

it("settles known rows but retains absent local marks until the active list is complete", () => {
  unread("a");
  unread("b");
  unread("b", "ssh");
  const archives = { partial: true, archivedPending: { count: 1 }, activeComplete: true } as const;
  publish(["a"], { ...archives, cached: true });
  expect(turnMarksOn("local").a?.failed).toBe(false);
  expect(turnMarksOn("local").b?.failed).toBe(true);
  publish(["a"], { partial: true, loading: { loaded: 1, total: 1 }, archivedPending: { count: 0 } });
  expect(turnMarksOn("local").b?.failed).toBe(true);
  publish(["a"], { partial: true, archivedPending: { count: 1 } });
  publish(["a"], { partial: true });
  expect(turnMarksOn("local").b?.failed).toBe(true);
  publish(["a", "b"]);
  expect(turnMarksOn("local").b?.failed).toBe(false);
  publish(["a"], archives);
  expect(turnMarksOn("local").b).toBeUndefined();
  expect(turnMarksOn("ssh").b?.failed).toBe(true);
  publish([]);
  expect(turnMarksOn("local")).toEqual({});
});

it("clears only the focused window's unfolded columns, including the selected host, in one write", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  unread("same");
  unread("same", "ssh");
  const views = ["beside", "desk", "folded", "hidden"].map(sessionId => {
    unread(sessionId);
    return { hostId: "local", sessionId, visible: sessionId !== "hidden" };
  });
  useApp.setState({ selectedId: "same", selectedHost: "ssh", views: Object.fromEntries(views.map(v => [viewKey(v.hostId, v.sessionId), v])) });
  setFoldedTest((_host, id) => id === "folded");
  noteShownIn("desk", viewKey("local", "desk"), true);
  noteShownIn("main", viewKey("local", "beside"), true);
  try {
    const writes = vi.spyOn(Storage.prototype, "setItem");
    window.dispatchEvent(new FocusEvent("focus"));
    vi.advanceTimersByTime(300);
    expect(turnMarksOn("ssh")).toEqual({});
    expect(Object.keys(turnMarksOn("local")).sort()).toEqual(["desk", "folded", "hidden", "same"]);
    expect(writes.mock.calls.filter(([key]) => key === "cutex-desktop.turnMarks")).toHaveLength(1);
  } finally {
    noteShownIn("desk", viewKey("local", "desk"), false);
    noteShownIn("main", viewKey("local", "beside"), false);
  }
});

it("rechecks focus after the frame and leaves a folded selection unread", () => {
  vi.useFakeTimers();
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  unread("main");
  useApp.setState({ selectedId: "main" });
  window.dispatchEvent(new FocusEvent("focus"));
  vi.advanceTimersByTime(1);
  focus.mockReturnValue(false);
  window.dispatchEvent(new FocusEvent("blur"));
  vi.advanceTimersByTime(300);
  expect(turnMarksOn("local").main).toBeDefined();
  setFoldedTest(() => true);
  focus.mockReturnValue(true);
  window.dispatchEvent(new FocusEvent("focus"));
  vi.advanceTimersByTime(300);
  expect(turnMarksOn("local").main).toBeDefined();
});

it("waits for desk routing and does not read a restored selection on a fleeting focus", () => {
  vi.useFakeTimers();
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const win = frame.contentWindow!;
  const mainFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const deskFocus = vi.spyOn(win.document, "hasFocus").mockReturnValue(true);
  const deskId = "d000000000001";
  useDesks.setState({ desks: [{ deskId, handle: { deskId, win, root: win.document.body, dispose: () => {} }, content: { kind: "probe" } }] });
  const layout = (sessionId: string) => defaultLayout({ sidebarOpen: true, sidebarWidth: 256, hostId: "local", sessionId });
  const main = usePanes.getState().layout;
  usePanes.setState({ layout: layout("a") });
  usePanes.of(deskId).setState({ layout: layout("b") });
  useApp.setState({ selectedId: "a", select: async (selectedId, host, opts) => {
    if (!opts?.keepUnread) markSeenOn(host ?? "local", selectedId);
    useApp.setState({ selectedId, selectedHost: host ?? "local" });
  } });
  const stop = startWindowRoute();
  unread("a");
  unread("b");
  try {
    beginResumeForTest();
    win.dispatchEvent(new (win as typeof window).FocusEvent("focus"));
    expect(useApp.getState().selectedId).toBe("b");
    expect(turnMarksOn("local").b).toBeDefined();
    vi.advanceTimersByTime(1);
    deskFocus.mockReturnValue(false);
    mainFocus.mockReturnValue(true);
    window.dispatchEvent(new FocusEvent("focus"));
    vi.advanceTimersByTime(300);
    expect(Object.keys(turnMarksOn("local"))).toEqual(["b"]);
    mainFocus.mockReturnValue(false);
    deskFocus.mockReturnValue(true);
    win.dispatchEvent(new (win as typeof window).FocusEvent("focus"));
    vi.advanceTimersByTime(300);
    expect(turnMarksOn("local")).toEqual({});
  } finally {
    stop();
    useDesks.setState({ desks: [] });
    usePanes.of("main").setState({ layout: main });
    frame.remove();
  }
});
