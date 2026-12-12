// @vitest-environment jsdom
// Which child delegations a yielded wait is bound to (orca study, owner-approved 2026-12-11; lib/childWait): read from
// the full record's `boundedContinuation.current.declaration.wake` or the tree snapshot's `continuation.waitingFor`,
// each child's state from its own live record. A returned child is 已交回, never 已验收 (cutex wakes on return);
// unknown kinds and states keep their raw code; more than four children name three and 「+N」.
import { act, createElement as h, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskDetail, AskSummary } from "../src/shared/ipc";

// The child-wait words are the real zh-CN ones (filled in); any other key reads as key(vars).
vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/lib/childWaitMessages");
  const words = zhCN as Record<string, string>;
  const t = (key: string, vars?: Record<string, unknown>) => key in words
    ? words[key]!.replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""))
    : vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(",")})` : key;
  return { useI18n: () => ({ locale: "zh-CN", t }) };
});
vi.mock("../src/renderer/src/lib/delegationsView", () => ({
  useStatusWord: () => (s: { key: string }) => `status:${s.key}`,
  useAgentNames: () => (id: string) => id,
  useDelegationContext: () => () => ({}),
}));
vi.mock("../src/renderer/src/lib/delegationOpen", () => ({ openDelegationDetail: vi.fn() }));

const { childStateOf, childWaitOfDetail, childWaitOfTreeContinuation, childWaitOfWake, childWaitSlice, isReturned } = await import("../src/renderer/src/lib/childWait");
const { useDelegations } = await import("../src/renderer/src/lib/delegationStore");
const { hostKey } = await import("../src/renderer/src/lib/hostKeys");
const { DelegationWaitingOn } = await import("../src/renderer/src/components/DelegationWaitingOn");
const { DelegationStatusMarkFor } = await import("../src/renderer/src/components/DelegationStatusMarkFor");
const { delegationStatus } = await import("../src/renderer/src/lib/delegations");
const messages = await import("../src/renderer/src/lib/childWaitMessages");

const HOST = "local";
const row = (askId: string, over: Partial<AskSummary> = {}): AskSummary => ({
  askId, title: `title ${askId}`, requester: { kind: "agent", cutexSessionId: "cutex.sora", name: "Sora" }, target: "cutex.mika", targetName: "Mika",
  execution: "running", hold: null, review: null, closed: null, queuePosition: null, attempts: 1, answerId: null, openQuestions: 0, ownerQuestions: 0,
  createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:10:00.000Z", revision: 3,
  attempt: { n: 1, state: "running", turnId: "t1", startedAt: "2026-12-11T00:01:00.000Z", endedAt: null },
  ...over,
});
const wake = (children: unknown[], until = "all") => ({ kind: "children", children, until });
const detail = (askId: string, w: unknown, over: Record<string, unknown> = {}): AskDetail => ({
  ...row(askId, { attempt: { n: 1, state: "yielded", turnId: "t1", startedAt: "2026-12-11T00:01:00.000Z", endedAt: "2026-12-11T00:05:00.000Z" } }),
  targetCutexSessionId: "cutex.sora",
  continuationWait: { state: "waiting", kind: "children", since: "2026-12-11T00:05:00.000Z", nextWakeAt: null },
  boundedContinuation: { current: { state: "waiting", declaration: { note: "", wake: w, revision: 1, yieldedAt: "2026-12-11T00:05:00.000Z" } }, stages: [], childFacts: [] },
  ...over,
} as unknown as AskDetail);
const seed = (rows: AskSummary[], details: Record<string, AskDetail | null> = {}) => useDelegations.setState({
  byKey: Object.fromEntries(rows.map((r) => [hostKey(HOST, r.askId), r])),
  details: Object.fromEntries(Object.entries(details).map(([id, d]) => [hostKey(HOST, id), d])),
});

// A client render: the store's server snapshot is its initial state, so a static render would not see the seeded records.
const mounted: (() => void)[] = [];
function renderToStaticMarkup(el: ReactElement): string {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(el));
  mounted.push(() => { act(() => root.unmount()); host.remove(); });
  return host.innerHTML;
}

beforeEach(() => seed([]));
afterEach(() => { while (mounted.length) mounted.pop()!(); });

describe("the declared wake", () => {
  it("reads children and until; skips duplicates and empty ids; a missing kind is a delegation", () => {
    expect(childWaitOfWake(wake([{ kind: "delegation", id: "ask-a" }, { id: "ask-b" }, { kind: "delegation", id: "ask-a" }, { kind: "delegation", id: "" }], "any")))
      .toEqual({ until: "any", children: [{ kind: "delegation", id: "ask-a" }, { kind: "delegation", id: "ask-b" }] });
    expect(childWaitOfWake(wake([{ kind: "native", id: "thread-1" }], "someday"))).toEqual({ until: "someday", children: [{ kind: "native", id: "thread-1" }] });
  });

  it("a timed wake, no children or a malformed value is none", () => {
    for (const raw of [null, undefined, "children", { kind: "after", delaySeconds: 600 }, wake([]), { kind: "children", children: "ask-a" }]) expect(childWaitOfWake(raw)).toBeNull();
  });

  it("the full record shows it only while its own wait is for children", () => {
    const d = detail("ask-p", wake([{ kind: "delegation", id: "ask-a" }]));
    expect(childWaitOfDetail(d)?.children.map((c) => c.id)).toEqual(["ask-a"]);
    expect(childWaitOfDetail({ ...d, continuationWait: null } as AskDetail)).toBeNull();
    expect(childWaitOfDetail({ ...d, continuationWait: { state: "waiting", kind: "after", since: null, nextWakeAt: null } } as AskDetail)).toBeNull();
    // An older record without the continuation data keeps today's display.
    const { boundedContinuation: _, ...old } = d as AskDetail & { boundedContinuation: unknown };
    expect(childWaitOfDetail(old as AskDetail)).toBeNull();
    expect(childWaitOfDetail(null)).toBeNull();
  });

  it("the tree snapshot's waitingFor while waiting or ready; null when cutex hid a child", () => {
    const waitingFor = wake([{ kind: "delegation", id: "ask-a" }]);
    expect(childWaitOfTreeContinuation({ state: "waiting", waitingFor })?.children).toHaveLength(1);
    expect(childWaitOfTreeContinuation({ state: "ready", waitingFor })?.children).toHaveLength(1);
    expect(childWaitOfTreeContinuation({ state: "paused", waitingFor })).toBeNull();
    expect(childWaitOfTreeContinuation({ state: "waiting", waitingFor: null })).toBeNull();
  });
});

describe("a child's state", () => {
  const child = { kind: "delegation", id: "ask-a" };
  it("returned is an answered record with an answer, accepted or not; not acceptance", () => {
    expect(childStateOf(child, row("ask-a", { execution: "answered", answerId: "ans-1", review: "awaitingAcceptance" }), undefined)).toEqual({ kind: "returned" });
    expect(childStateOf(child, row("ask-a", { execution: "answered", answerId: "ans-1", review: "accepted", closed: "accepted" }), undefined)).toEqual({ kind: "returned" });
    expect(childStateOf(child, row("ask-a", { execution: "answered", answerId: null }), undefined).kind).toBe("record");
    expect(isReturned({ execution: "answered", answer: { answerId: "ans-2" } })).toBe(true);
    expect(isReturned({ execution: "failed", answerId: "ans-3" })).toBe(false);
  });

  it("other records keep their own status; without one: loading, then unreadable; another kind raw", () => {
    const failed = row("ask-a", { execution: "failed", closed: "completed" });
    expect(childStateOf(child, failed, undefined)).toEqual({ kind: "record", record: failed });
    expect(childStateOf(child, undefined, undefined)).toEqual({ kind: "loading" });
    expect(childStateOf(child, undefined, null)).toEqual({ kind: "unreadable" });
    expect(childStateOf({ kind: "native", id: "thread-1" }, undefined, undefined)).toEqual({ kind: "unsupported", raw: "native" });
  });

  it("names four, or three and the rest as +N", () => {
    expect(childWaitSlice([1, 2, 3, 4])).toEqual({ named: [1, 2, 3, 4], more: 0 });
    expect(childWaitSlice([1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual({ named: [1, 2, 3], more: 6 });
  });
});

describe("the detail list and the hover line", () => {
  const ids = ["ask-7b2e41aa", "ask-a90c3daa", "ask-4f18e6aa"];
  const kids = [
    row(ids[0]!, { execution: "answered", answerId: "ans-w", review: "awaitingAcceptance", title: "Windows" }),
    row(ids[1]!, { title: "Linux" }),
    row(ids[2]!, { execution: "queued", attempt: null, queuePosition: 2, title: "macOS" }),
  ];

  it("waiting on all: the ones holding the wait first, returned last as 已交回, each tag opens its delegation", () => {
    seed(kids);
    const html = renderToStaticMarkup(h(DelegationWaitingOn, { hostId: HOST, wait: { until: "all", children: ids.map((id) => ({ kind: "delegation", id })) } }));
    expect(html).toContain("等全部 3 个 · 已交回 1 个");
    const order = [...html.matchAll(/data-child-wait="([^"]+)" data-child-state="([^"]+)"/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(order).toEqual([`${ids[1]}:record`, `${ids[2]}:record`, `${ids[0]}:returned`]);
    expect(html).toContain("已交回");
    expect(html).toContain("delegation.status.running");
    expect(html).toContain("delegation.status.queuedAt");
    expect(html.match(/data-child-wait-open=""/g)).toHaveLength(3);
    expect(html).not.toContain("data-child-wait-more");
  });

  it("waiting on any; one child is 等 1 个子委托", () => {
    seed(kids);
    expect(renderToStaticMarkup(h(DelegationWaitingOn, { hostId: HOST, wait: { until: "any", children: ids.map((id) => ({ kind: "delegation", id })) } }))).toContain("等任一（共 3 个） · 已交回 1 个");
    expect(renderToStaticMarkup(h(DelegationWaitingOn, { hostId: HOST, wait: { until: "any", children: [{ kind: "delegation", id: ids[1]! }] } }))).toContain("等 1 个子委托");
  });

  it("unreadable, another kind and an unknown state show what is known with the raw code; they do not open", () => {
    seed([row("ask-weird", { execution: "telepathy" as AskSummary["execution"] })], { "ask-gone": null });
    const html = renderToStaticMarkup(h(DelegationWaitingOn, { hostId: HOST, wait: { until: "all", children: [{ kind: "delegation", id: "ask-gone" }, { kind: "native", id: "thread-7f3a9c" }, { kind: "delegation", id: "ask-weird" }] } }));
    expect(html).toContain('data-child-wait="ask-gone" data-child-state="unreadable"');
    expect(html).toContain('data-child-wait="thread-7f3a9c" data-child-state="unsupported"');
    expect(html).toContain("native");
    expect(html).toContain("telepathy");
    // Only the readable delegation opens.
    expect(html.match(/data-child-wait-open=""/g)).toHaveLength(1);
  });

  it("nine children: three named and +6", () => {
    const many = Array.from({ length: 9 }, (_, i) => row(`ask-${i}0000000`, { title: `batch ${i}` }));
    seed(many);
    const html = renderToStaticMarkup(h(DelegationWaitingOn, { hostId: HOST, wait: { until: "all", children: many.map((r) => ({ kind: "delegation", id: r.askId })) } }));
    expect(html.match(/data-child-wait="/g)).toHaveLength(3);
    expect(html).toContain(">+6<");
    // None returned: the head is the count alone.
    expect(html).toContain('data-child-wait-head="">等全部 9 个<');
  });

  it("the status hover names the children of a parent that waits on them (from its stored record)", () => {
    const parent = row("ask-parent", { attempt: { n: 1, state: "yielded", turnId: "t1", startedAt: "2026-12-11T00:01:00.000Z", endedAt: "2026-12-11T00:05:00.000Z" }, continuationWait: { state: "waiting", kind: "children", since: "2026-12-11T00:05:00.000Z", nextWakeAt: null } });
    seed([parent, ...kids], { "ask-parent": detail("ask-parent", wake(ids.map((id) => ({ kind: "delegation", id })))) });
    const status = delegationStatus(parent);
    const html = renderToStaticMarkup(h(DelegationStatusMarkFor, { status, name: "Mika", ask: { hostId: HOST, askId: "ask-parent" } }));
    expect(html).toContain("等全部 3 个 · 已交回 1 个：#a90c3d delegation.status.running(name=Mika,n=,host=) · #4f18e6 delegation.status.queuedAt(name=Mika,n=2,host=) · #7b2e41 已交回");
    // Without the delegation named, or for a timed wait, the hover is the status's own.
    expect(renderToStaticMarkup(h(DelegationStatusMarkFor, { status, name: "Mika" }))).not.toContain("等全部");
    expect(renderToStaticMarkup(h(DelegationStatusMarkFor, { status: delegationStatus({ ...parent, continuationWait: { state: "waiting", kind: "after", since: null, nextWakeAt: null } }), name: "Mika", ask: { hostId: HOST, askId: "ask-parent" } }))).not.toContain("等全部");
  });
});

describe("words", () => {
  it("zh-CN and en have the same keys; a returned child is 已交回, never 验收", () => {
    expect(Object.keys(messages.en).sort()).toEqual(Object.keys(messages.zhCN).sort());
    expect(messages.zhCN["delegation.childWait.returned"]).toBe("已交回");
    for (const v of Object.values(messages.zhCN)) expect(v).not.toContain("验收");
    expect(messages.en["delegation.childWait.returned"]).toBe("Returned");
  });
});
