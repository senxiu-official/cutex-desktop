// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AskDetail, AskSummary } from "../src/shared/ipc";
import type { TimelineState } from "../src/renderer/src/lib/timeline";

const mock = vi.hoisted(() => ({
  ask: vi.fn<() => Promise<AskDetail | null>>(), asks: vi.fn<() => Promise<AskSummary[]>>(async () => []),
  host: "", sidebar: { active: [] as { cutexSessionId: string }[], retired: [] },
  other: null as null | { active: { cutexSessionId: string }[]; retired: { cutexSessionId: string }[] },
  features: new Set<string>(),
  view: null as null | { timeline: TimelineState; version: number; textVersion: number },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: mock, apiFor: () => mock, bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (selector: (s: unknown) => unknown) => selector({ sidebar: mock.sidebar }) }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({
  useConvHost: () => mock.host, useConvScope: () => null,
  useConvFeatures: () => mock.features,
  useConvView: (_id: string, select: (v: unknown) => unknown) => select(mock.view),
  convSidebarOf: () => mock.other ?? mock.sidebar,
}));
vi.mock("../src/renderer/src/lib/viewHost", () => ({ useViewRows: () => [] }));

import { ASKS_FEATURE, delegationStatus, type DelegateCall } from "../src/renderer/src/lib/delegations";
import { useCardDelegation, useResolvedAskId, useResolvedSessionId } from "../src/renderer/src/lib/delegationsView";
import { mergeHostRows, startDelegationSync, useDelegations } from "../src/renderer/src/lib/delegationStore";
import { focusHostId } from "../src/renderer/src/lib/hostKeys";

const id = "ask-b036befd8dec42f4972f39575e38ffca";
const call: DelegateCall = { askId: id, title: "Review", brief: null, created: true, targetId: "worker", targetName: "Worker",
  snapshot: { execution: "queued", hold: { reason: "heldByRuntime", native: "gate_closed" } },
};
let root: Root;
let container: HTMLDivElement;
let stop: () => void;
let seen: string[];
function Card({ refId }: { refId: string }) {
  const askId = useResolvedAskId(refId);
  const { d, live } = useCardDelegation(askId, call, "director");
  const text = `${live ? "live" : "transcript"}:${delegationStatus(d).key}`;
  seen.push(text);
  return h("p", null, text);
}
beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  mock.host = focusHostId();
  mock.view = null;
  mock.sidebar = { active: [], retired: [] };
  mock.other = null;
  mock.features = new Set([ASKS_FEATURE]);
  mock.asks.mockClear();
  mock.ask.mockReset();
  seen = [];
  stop = startDelegationSync({ getState: () => ({ features: new Set([ASKS_FEATURE]), selectedId: null, selectedHost: null, byHost: {}, notify() {} }), subscribe: () => () => {} });
  useDelegations.getState().reset();
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); stop(); });

it("shares one roster across 100 target selectors and invalidates ambiguous cross-host suffixes", async () => {
  let visits = 0;
  const ids = Array.from({ length: 800 }, (_, n) => "cutex." + n.toString(16).padStart(32, "0"));
  const target = ids.at(-1)!;
  mock.sidebar.active = ids.map(id => ({ get cutexSessionId() { visits++; return id; } }));
  function Target({ value }: { value: string }) {
    return h("p", null, useResolvedSessionId(value) ?? "unknown");
  }
  const draw = () => act(async () => root.render(h("div", null, ...Array.from({ length: 100 }, (_, n) =>
    h(Target, { key: n, value: n ? target : "cutex.…" + target.slice(-6) })))));
  await draw();
  expect(container.textContent).toBe(target.repeat(100));
  expect(visits).toBeLessThanOrEqual(ids.length * 2);
  const first = visits;
  await draw();
  expect(visits).toBe(first);
  mock.other = { active: [], retired: [{ cutexSessionId: target }] };
  await draw();
  expect(container.textContent).toBe(target.repeat(100));
  mock.other = { active: [{ cutexSessionId: "cutex.f" + target.slice(-31) }], retired: [] };
  await draw();
  expect(container.textContent).toBe("unknown" + target.repeat(99));
  expect(visits).toBe(first);
});

it("shares transcript inference for visible cards, ignores text, and follows reads and prepends", async () => {
  mock.features = new Set();
  const ids = Array.from({ length: 200 }, (_, n) => "ask-" + n.toString(16).padStart(32, "0"));
  let receiptReads = 0;
  const timeline = { entries: new Map(), turns: [{ id: "t", entryIds: [...ids] }] } as unknown as TimelineState;
  const accesses = vi.spyOn(timeline.entries, "get");
  const expectCounts = (scans: number) => {
    expect(accesses.mock.calls.filter(([key]) => key.startsWith("ask-"))).toHaveLength(scans * ids.length);
    // TOOL caches its first envelope check. Legacy delegation results then cost two reads per scan.
    expect(receiptReads).toBe((1 + 2 * scans) * ids.length);
  };
  for (const key of ids) timeline.entries.set(key, {
    kind: "tool", id: key, turnId: "t", item: {
      type: "mcpToolCall", server: "cutex", tool: "agent_delegate", id: key, status: "completed",
      get result() { receiptReads++; return { structuredContent: { ok: true, delegation: key, title: key } }; },
    },
  });
  mock.view = { timeline, version: 1, textVersion: 0 };
  function Read({ refId }: { refId: string }) {
    const { d } = useCardDelegation(refId, call, "director");
    return h("p", null, d.title + (d.canResume ? "-resume" : ""));
  }
  const draw = () => act(async () => root.render(h("div", null, ...ids.slice(-20).map(refId => h(Read, { refId, key: refId })))));
  await draw();
  expect(container.textContent).toBe(ids.slice(-20).join(""));
  expectCounts(1);
  mock.view = { timeline, version: 2, textVersion: 1 };
  await draw();
  expectCounts(1);
  timeline.turns[0]!.entryIds.push("read");
  timeline.entries.set("read", { kind: "tool", id: "read", turnId: "t", item: {
    type: "mcpToolCall", id: "read", server: "cutex", tool: "delegation_read", status: "completed",
    result: { structuredContent: { delegation: ids.at(-1), waiting: { can_resume: true } } },
  } });
  mock.view = { timeline, version: 3, textVersion: 1 };
  await draw();
  expect(container.textContent).toContain(ids.at(-1) + "-resume");
  expectCounts(2);
  timeline.turns.unshift({ ...timeline.turns[0]!, id: "earlier", entryIds: [] });
  mock.view = { timeline, version: 4, textVersion: 1 };
  await draw();
  expectCounts(3);

  const records = (waiting: boolean) => ids.slice(-20).map(askId => ({
    askId, title: "live", target: "worker", revision: waiting ? 1 : 2, execution: "running",
    hold: waiting ? { reason: "waitingForEvent" } : null,
  } as AskSummary));
  await act(async () => useDelegations.setState({ byKey: mergeHostRows({}, mock.host, records(true)) }));
  expect(container.textContent).toContain("live-resume");
  mock.view = { timeline, version: 5, textVersion: 1 };
  await draw();
  expectCounts(4);
  await act(async () => useDelegations.setState({ byKey: mergeHostRows({}, mock.host, records(false)) }));
  mock.view = { timeline, version: 6, textVersion: 1 };
  await draw();
  expect(container.textContent).toBe("live".repeat(20));
  expectCounts(4);
});

it("loads a visible missing card when its host's capability arrives after mount", async () => {
  mock.features = new Set();
  const summary = { askId: id, revision: 24, execution: "answered", closed: "completed", hold: null,
    targetCutexSessionId: "worker", attempts: [] } as unknown as AskDetail;
  mock.ask.mockResolvedValue(summary);
  await act(async () => root.render(h(Card, { refId: id })));
  expect(mock.ask).not.toHaveBeenCalled();
  mock.features = new Set([ASKS_FEATURE]);
  await act(async () => root.render(h(Card, { refId: id })));
  expect(container.textContent).toBe("live:answered");
  expect(mock.ask).toHaveBeenCalledTimes(1);
});

it.each([id, "delegation-b036be", `delegation-${id.slice(4)}`])("replaces an old gate_closed tool snapshot with the directly loaded terminal record (%s)", async refId => {
  const summary = { askId: id, revision: 24, execution: "answered", closed: "completed", hold: null,
    requester: { kind: "agent", cutexSessionId: "director" }, target: "worker" } as AskSummary;
  mock.asks.mockResolvedValueOnce([summary]);
  mock.ask.mockResolvedValue({ ...summary, targetCutexSessionId: "worker", attempts: [] } as unknown as AskDetail);
  await act(async () => root.render(h(Card, { refId })));
  expect(seen).toContain("transcript:waitingResume");
  expect(container.textContent).toBe("live:answered");
  expect(mock.ask).toHaveBeenCalledWith(id);
  expect(mock.ask).toHaveBeenCalledTimes(1);
});
