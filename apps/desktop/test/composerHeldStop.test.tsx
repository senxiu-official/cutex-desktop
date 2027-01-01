// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { delivery } from "../src/renderer/src/lib/inputLedger/testkit";

const fixture = vi.hoisted(() => ({ inputList: vi.fn(), sidebar: vi.fn(), sessionWork: vi.fn(), stopTurn: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy(fixture, { get: (target, m) => m === "then" ? undefined : Reflect.get(target, m) ?? (() => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});

const { I18nProvider } = await import("../src/renderer/src/i18n");
const { Composer } = await import("../src/renderer/src/components/Composer");
const { useApp } = await import("../src/renderer/src/store");
const { startAppModules } = await import("../src/renderer/src/modules/app");
startAppModules([]);
const id = "cutex.s1";
const time = (ms: number) => new Date(Date.UTC(2026, 11, 27) + ms).toISOString();
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each([
  ["unknown", "management"],
  ["unknown", "ledger"],
  ["idle", "ledger"],
  ["idle", "management"],
] as const)("renders an enabled Stop for %s when %s confirms the held turn", async (workState, source) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const turn = { turnId: `${source}-${workState}`, kind: "owner" as const, startedAt: time(100), inputIds: [], askId: null };
  const row = { cutexSessionId: id, displayName: "Agent", groups: [], native: { threadId: "main" }, workState, observedAt: time(500),
    runtime: { status: "online", appServerConnected: true, runtimeGeneration: 1, activeTurnId: workState === "idle" ? null : turn.turnId,
      activeTurnObservedAt: workState === "idle" ? time(50) : time(100), lastEventAt: time(150), workState } };
  const sidebar = { active: [row], retired: [], projects: null, hostRows: {} };
  useApp.setState({ sidebar: sidebar as never, selectedHost: "local", selectedId: id, view: { kind: "conversation" }, inputs: {},
    features: new Set(["queue-pause", "input-ledger-v1", "owner-idle-busy-timeline-v1"]) });
  const paused = source === "ledger";
  const observed = delivery(paused ? "held" : "turn", 1, { turn, reason: paused ? "paused" : null, observedAt: time(200) });
  fixture.inputList.mockResolvedValue({ ledgerEpoch: "e", stateRevision: 1, records: [], delivery: observed, complete: true });
  fixture.sessionWork.mockResolvedValue("held");
  fixture.stopTurn.mockResolvedValue({});
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(h(I18nProvider, null, h(Composer, { name: "Agent", busy: false, queue: [], timeline: null, sessionId: id, profile: null })));
      await useApp.getState().refreshInputs(id, "local");
    });
    expect(fixture.sessionWork).toHaveBeenCalledTimes(paused ? 0 : 1);
    expect(useApp.getState().sidebar!.active[0]!.workState).toBe("held");
    // Even a new list read 15 seconds later can still carry the same cached
    // runtime row. It must not remove Stop while that held turn is current.
    fixture.sidebar.mockResolvedValue({ ...sidebar, active: [{ ...row, observedAt: time(15_500) }] });
    await act(async () => { await useApp.getState().refreshSidebar(); });
    expect(useApp.getState().sidebar!.active[0]!.observedAt).toBe(time(15_500));
    const stop = host.querySelector<HTMLButtonElement>("[data-stop-button]");
    expect(stop?.disabled).toBe(false);
    await act(async () => { stop!.click(); });
    expect(fixture.stopTurn).toHaveBeenCalledWith(id);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
