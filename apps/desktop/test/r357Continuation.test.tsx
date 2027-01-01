// @vitest-environment jsdom
// r357 (owner 2026-12-28, D:/at/r357-wake/r357-desktop-contract.md v1): stalls and condition waits in plain words; 继续
// follows canResume and the approval card (revision / digest / epoch); a viewer without the right to decide sees only;
// older hosts (no r357 fields) keep their words.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AskSummary } from "../src/shared/ipc";
import type { ContinuationResumeRead } from "../src/shared/delegationUpgradePreview";
import { en } from "../src/renderer/src/i18n/en";

type Runtime = { status: string; activeTurnId: string | null; runtimeGeneration: number };
const fx = vi.hoisted(() => ({
  owner: true, runtime: null as Runtime | null, start: null as { phase: string; since: number } | null, archived: false,
  read: vi.fn(), action: vi.fn(), decision: vi.fn(), operation: vi.fn(), bringOnline: vi.fn(), refresh: vi.fn(), gate: null as null | (() => void), features: new Set<string>(),
}));
vi.mock("../src/renderer/src/store", () => {
  const state = () => ({ sidebar: {
    active: fx.runtime && !fx.archived ? [{ cutexSessionId: "kai", runtime: fx.runtime }] : [],
    retired: fx.archived ? [{ cutexSessionId: "kai" }] : [],
  }, notify: () => {} });
  return {
    useApp: Object.assign((select: (s: unknown) => unknown) => select(state()), { getState: state }),
    sidebarOf: (s: { sidebar: unknown }) => s.sidebar,
    featuresOf: () => fx.features,
  };
});
vi.mock("../src/renderer/src/lib/menus", () => ({ runtimeItem: () => ({ label: "Start", onSelect: fx.bringOnline }) }));
vi.mock("../src/renderer/src/lib/runtimeStart", () => ({ runtimeStartView: () => fx.start }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useHostAccess: () => ({ isOwner: fx.owner, known: true }) }));
vi.mock("../src/renderer/src/lib/delegationsView", () => ({ useAgentNames: () => (id: string) => id === "kai" ? "Kai" : id }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({
  refreshDelegation: fx.refresh,
  delegationApi: () => ({ delegationContinuationResume: fx.read, delegationUpgradeAction: fx.action, delegationContinuationDecision: fx.decision, delegationUpgradeOperation: fx.operation }),
  onContinuationGate: (_host: string, _project: string, listener: () => void) => { fx.gate = listener; return () => { fx.gate = null; }; },
}));
vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: keyof typeof en, params: Record<string, string | number> = {}) =>
    (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ""));
  return { useI18n: () => ({ t, locale: "en" }), translate: t };
});

let DelegationContinuationAllow: typeof import("../src/renderer/src/components/DelegationContinuationAllow").DelegationContinuationAllow;
let reads: typeof import("../src/renderer/src/lib/continuationReads");
let unresolved: typeof import("../src/renderer/src/lib/delegationOperations").unresolvedUpgradeActions;
beforeAll(async () => {
  // Warm the imports outside the per-test hook budget (full-suite runs are slow to transform).
  ({ DelegationContinuationAllow } = await import("../src/renderer/src/components/DelegationContinuationAllow"));
  ({ unresolvedUpgradeActions: unresolved } = await import("../src/renderer/src/lib/delegationOperations"));
  reads = await import("../src/renderer/src/lib/continuationReads");
}, 60_000);

const ask = (over: Partial<AskSummary> = {}): AskSummary => ({
  askId: "ask-1", title: "Poll CI", requester: { kind: "owner" }, target: "kai", projectId: "proj", execution: "queued",
  attempts: 3, createdAt: "2026-11-25T00:00:00Z", updatedAt: "2026-11-25T00:00:00Z", revision: 7,
  continuationWait: { state: "limited", kind: "followUp", since: "2026-11-25T00:00:00Z", nextWakeAt: null },
  ...over,
} as AskSummary);
const ok: ContinuationResumeRead = { nodeHostId: "canonical", allowed: true, expectedRevision: 4, projectPaused: false, blockedReason: null, approval: null, limit: null };
const approval = { id: "cap-1", revision: 2, digest: "b".repeat(64), authorityEpoch: 5, allowedActions: { approve: true, deny: true } };
const online = (over: Partial<Runtime> = {}): Runtime => ({ status: "online", activeTurnId: null, runtimeGeneration: 3, ...over });
const receipt = (actionId: string, effectState: "committed" | "none") => ({
  schema: "cutex.delegation-operation.v1", actionId, operation: "continuation.resume", operationId: "op-1", status: "completed",
  effectState, outcomeUnknown: false, requestDigest: "a".repeat(64), revision: 5,
});
const result = (effectState: "committed" | "none") => async (_p: string, action: { actionId: string }) => ({ effectState, receipt: receipt(action.actionId, effectState) });

let root: Root; let el: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const render = async (d: AskSummary = ask()) => { await act(async () => root.render(h(DelegationContinuationAllow, { d, host: "local" }))); await flush(); };
const q = (name: string) => el.querySelector<HTMLButtonElement>(`[data-continuation-resume=${name}]`);
const allowButton = () => q("allow");
const reasonEl = () => el.querySelector("[data-continuation-resume-reason]");
const reason = () => reasonEl()?.textContent ?? null;
const click = async (b: HTMLButtonElement) => { await act(async () => b.click()); await flush(); };

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear(); unresolved.restore();
  fx.owner = true; fx.runtime = online(); fx.start = null; fx.gate = null; fx.archived = false; fx.features = new Set();
  fx.read.mockReset().mockResolvedValue(ok);
  fx.action.mockReset().mockImplementation(result("committed"));
  fx.operation.mockReset();
  fx.decision.mockReset().mockImplementation(async (_p: string, request: { actionId: string }) => ({ effectState: "committed", receipt: receipt(request.actionId, "committed") }));
  fx.bringOnline.mockReset().mockResolvedValue(undefined);
  fx.refresh.mockReset().mockResolvedValue(undefined);
  // An r357 host unless a test says otherwise (the host's featureList: CONTINUATION_TREE_FEATURES).
  reads.resetContinuationReadsForTest({ gate: () => true });
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

vi.mock("../src/renderer/src/lib/time", async (orig) => ({ ...(await orig<object>()), useClock: () => NOW }));
const NOW = Date.parse("2026-12-28T10:00:00Z");

import { continuationFacts, minutesSince } from "../src/shared/continuationFacts";
import { conditionWait, deadlineWords, noticeWords, pausedStory, spanWords } from "../src/renderer/src/lib/continuationStory";
import { continuationTrailing } from "../src/renderer/src/lib/continuationWait";
import { registeredWaitForm, delegationWaitForm } from "../src/renderer/src/lib/nextUpDelegation";
import { delegationStatus } from "../src/renderer/src/lib/delegations";
import { statusWords } from "../src/renderer/src/lib/delegationStatusWords";

const t = (key: string, params: Record<string, string | number> = {}) => (en[key as keyof typeof en] ?? key).replace(/\{(\w+)\}/g, (_, n: string) => String(params[n] ?? ""));
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const stall = (over: Record<string, unknown> = {}) => ({
  state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall", waitKind: "after", deadlineAt: null,
  lastProgressAt: ago(75), pausedAt: ago(12), notification: { recipientLabel: "Alice", state: "delivered", at: ago(11) },
  canResume: true, resumeBlockedReason: null, emptyWakes: 8, stallThreshold: 8, ...over,
});

describe("continuationFacts", () => {
  it("is null for an older host's continuation (no r357 field; canResume alone is a provider-limit retry)", () => {
    expect(continuationFacts({ state: "paused", kind: "after", pauseReason: "quota", canResume: true })).toBeNull();
    expect(continuationFacts(null)).toBeNull();
  });
  it("reads the fields tolerantly: malformed ones are unknown, an unknown notice state is never 已通知", () => {
    const f = continuationFacts(stall({ waitKind: "teleport", deadlineAt: "soon", notification: { recipientLabel: "  ", state: "read" }, emptyWakes: -1 }))!;
    // A kind this app does not know is "other" (shown neutrally); a malformed one unknown.
    expect(f.waitKind).toBe("other");
    expect(continuationFacts(stall({ waitKind: 42 }))!.waitKind).toBeNull();
    expect(f.deadlineAt).toBeNull();
    expect(f.notification).toEqual({ recipientLabel: null, state: null, at: null });
    expect(f.emptyWakes).toBeNull();
    expect(noticeWords(t, f)).toBeNull();
  });
  it("minutes are floored and never below zero", () => {
    expect(minutesSince(ago(75.9), NOW)).toBe(75);
    expect(minutesSince(new Date(NOW + 60_000).toISOString(), NOW)).toBe(0);
    expect(minutesSince(null, NOW)).toBeNull();
  });
});

describe("plain words", () => {
  it("a stall: how long without progress and who was told (only once delivered)", () => {
    const story = pausedStory(t, continuationFacts(stall())!, NOW, 8);
    expect(story.full).toBe("No progress on this delegation for 75 min; paused");
    expect(story.short).toBe("No progress for 75 min; paused");
    expect(story.notice).toBe("Alice was notified to decide");
    expect(story.tip).toContain("Paused for 12 min");
  });
  it("the status line (card header, lists) uses the same words; an older host keeps 连续 N 次", () => {
    const words = (cont: Record<string, unknown>) => statusWords(t as never, delegationStatus({ execution: "running", continuationWait: cont } as never), "Akari", NOW);
    expect(words(stall())).toBe("No progress for 75 min; paused · Alice was notified to decide");
    const old = words({ state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall" });
    expect(old).toBe(t("delegation.status.continuationPausedStall", { n: 8 }));
  });
  it("other notice stages say the stage; a hidden recipient is never named", () => {
    const words = (n: unknown) => noticeWords(t, continuationFacts(stall({ notification: n }))!);
    expect(words({ recipientLabel: "Alice", state: "queued" })).toBe(en["delegation.cont.notify.queued"]);
    expect(words({ recipientLabel: "Alice", state: "peerAccepted" })).toBe(en["delegation.cont.notify.peerAccepted"]);
    expect(words({ recipientLabel: "Alice", state: "failed" })).toBe(en["delegation.cont.notify.failed"]);
    expect(words({ recipientLabel: null, state: "delivered" })).toBe(en["delegation.cont.notify.deliveredHidden"]);
    expect(words(null)).toBeNull();
  });
  it("without a progress time it counts wakes; spans grow to hours and days", () => {
    expect(pausedStory(t, continuationFacts(stall({ lastProgressAt: null, emptyWakes: 8 }))!, NOW, 8).short).toBe("No progress in 8 wakes; paused");
    expect(spanWords(t, 119)).toBe("119 min");
    expect(spanWords(t, 125)).toBe("2 h");
    expect(spanWords(t, 3 * 1440)).toBe("3 d");
    expect(pausedStory(t, continuationFacts(stall({ pauseReason: "budget" }))!, NOW, 8).full).toBe(en["delegation.status.continuationPaused"]);
  });
  it("a condition wait says what it waits for and until when, and is a registered 接下来 form", () => {
    for (const [kind, key] of [["command", "delegation.cont.wait.command"], ["processExit", "delegation.cont.wait.processExit"], ["file", "delegation.cont.wait.file"], ["http", "delegation.cont.wait.http"]] as const) {
      const cont = { state: "waiting", kind: "after", since: ago(5), nextWakeAt: null, waitKind: kind, deadlineAt: new Date(NOW + 45 * 60_000).toISOString() };
      expect(conditionWait(continuationFacts(cont), NOW)).toEqual({ key });
      expect(continuationTrailing(cont, NOW)).toEqual({ key });
      const status = delegationStatus({ execution: "running", continuationWait: cont } as never);
      expect(registeredWaitForm(delegationWaitForm(status, NOW)!)).toBe(kind);
      expect(deadlineWords(t, continuationFacts(cont), NOW)!.text).toMatch(/^until .+ at most$/);
    }
    // after / children keep their words.
    expect(conditionWait(continuationFacts({ state: "waiting", kind: "children", waitKind: "children" }), NOW)).toBeNull();
  });
  it("r357 A r3: a lost condition says when it will be interrupted; an unknown kind reads neutrally; both are registered 接下来 forms", () => {
    const deadline = new Date(NOW + 30 * 60_000).toISOString();
    const lost = { state: "waiting", kind: "interrupted", since: ago(5), nextWakeAt: null, waitKind: "interrupted", deadlineAt: deadline };
    const trailing = continuationTrailing(lost, NOW)!;
    expect(trailing).toMatchObject({ key: "delegation.cont.wait.interruptedAt" });
    expect(t(trailing.key, { time: (trailing as { time: string }).time })).toMatch(/^wait condition lost; it will be interrupted and woken at .+/);
    // Its time is in its own words: no 「最长到」 beside it, the exact time still on hover.
    expect(deadlineWords(t, continuationFacts(lost), NOW)).toMatchObject({ text: "" });
    expect(registeredWaitForm(delegationWaitForm(delegationStatus({ execution: "running", continuationWait: lost } as never), NOW)!)).toBe("interrupted");
    // Review 81a2d8fc6 P3-2: a deadline already passed (the host wakes it now) never reads as a past time.
    const past = { ...lost, deadlineAt: new Date(NOW - 60_000).toISOString() };
    expect(continuationTrailing(past, NOW)).toEqual({ key: "delegation.cont.wait.interruptedSoon" });
    expect(t("delegation.cont.wait.interruptedSoon")).toBe("wait condition lost; it will be interrupted and woken shortly");
    // Without a deadline, and a light row without the tree's facts.
    expect(continuationTrailing({ ...lost, deadlineAt: null }, NOW)).toEqual({ key: "delegation.cont.wait.interrupted" });
    expect(continuationTrailing({ state: "waiting", kind: "interrupted", since: ago(5), nextWakeAt: null }, NOW)).toEqual({ key: "delegation.cont.wait.interrupted" });
    // A kind this app does not know (row or node).
    const other = { state: "waiting", kind: "queueDrain", since: ago(5), nextWakeAt: null };
    expect(continuationTrailing(other, NOW)).toEqual({ key: "delegation.cont.wait.other" });
    expect(continuationTrailing({ ...other, waitKind: "queueDrain", deadlineAt: deadline }, NOW)).toEqual({ key: "delegation.cont.wait.other" });
    expect(registeredWaitForm(delegationWaitForm(delegationStatus({ execution: "running", continuationWait: other } as never), NOW)!)).toBe("other");
    expect(en["delegation.cont.wait.other"]).toBeTruthy();
  });
});

describe("the card's 继续 on an r357 host", () => {
  const read = (over: Partial<ContinuationResumeRead> = {}): ContinuationResumeRead => ({
    nodeHostId: "canonical", allowed: true, expectedRevision: 4, projectPaused: false, blockedReason: null,
    approval: { id: "cap-1", revision: 2, digest: "b".repeat(64), authorityEpoch: 5, allowedActions: { approve: true, deny: true } },
    limit: null, stall: { emptyWakes: 8, threshold: 8 }, facts: continuationFacts(stall()), ...over,
  });
  it("says the stall in words and who was told; 继续 sends the card's revision / digest / epoch", async () => {
    fx.read.mockResolvedValue(read());
    await render(ask({ continuationWait: stall() as never }));
    expect(el.textContent).toContain("No progress on this delegation for 75 min; paused");
    expect(el.textContent).toContain("Alice was notified to decide");
    await click(allowButton()!);
    expect(fx.decision).toHaveBeenCalledTimes(1);
    expect(fx.decision.mock.calls[0]![1]).toMatchObject({ delegationId: "ask-1", approvalId: "cap-1", expectedRevision: 2, expectedDigest: "b".repeat(64), expectedEpoch: 5, decision: "approve" });
  });
  it("the node must allow it too (contract): canResume false keeps 继续 off, with the reason on hover", async () => {
    fx.read.mockResolvedValue(read({ allowed: false, blockedReason: "handlerBusy" }));
    await render(ask({ continuationWait: stall({ canResume: false, resumeBlockedReason: "handlerBusy" }) as never }));
    expect(allowButton()!.disabled).toBe(true);
    expect(allowButton()!.parentElement!.getAttribute("data-tip")).toBeTruthy();
    expect(reason()).toBe(en["delegation.cont.working"].replace("{name}", "Kai"));
  });
  it("a viewer without the right to decide sees the words and a 继续 that says why", async () => {
    fx.owner = false;
    await render(ask({ continuationWait: stall() as never }));
    expect(el.querySelector("[data-continuation-readonly]")).not.toBeNull();
    expect(el.textContent).toContain("No progress on this delegation for 75 min; paused");
    expect(el.querySelector("[data-continuation-readonly] [data-tip]")!.getAttribute("data-tip")).toBe(en["delegation.cont.resumeNoAuthority"]);
    expect(fx.read).not.toHaveBeenCalled();
  });
  it("an older host keeps its words (no facts)", async () => {
    fx.read.mockResolvedValue(read({ facts: null }));
    await render(ask({ continuationWait: { state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall" } }));
    expect(el.textContent).toContain(en["delegation.cont.pausedStall"].replace("{n}", "8"));
  });
});

describe("the compact 继续 (接下来 row, composer line)", () => {
  let DelegationStallResume: typeof import("../src/renderer/src/components/DelegationStallResume").DelegationStallResume;
  beforeAll(async () => { ({ DelegationStallResume } = await import("../src/renderer/src/components/DelegationStallResume")); }, 60_000);
  const show = async (d: AskSummary) => { await act(async () => root.render(h(DelegationStallResume, { d, host: "local" }))); await flush(); };
  const button = () => el.querySelector<HTMLButtonElement>("[data-testid=stall-resume]");
  it("absent on older hosts; on r357 it re-reads the card and approves only while the node and the card allow it", async () => {
    await show(ask({ continuationWait: { state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall" } }));
    expect(button()).toBeNull();
    fx.read.mockResolvedValue({ ...ok, approval, facts: continuationFacts(stall()) });
    await show(ask({ continuationWait: stall() as never }));
    expect(button()!.getAttribute("aria-disabled")).toBe("false");
    await click(button()!);
    expect(fx.decision.mock.calls[0]![1]).toMatchObject({ expectedRevision: 2, expectedDigest: "b".repeat(64), expectedEpoch: 5, decision: "approve" });
    // The card changed meanwhile (the node no longer allows it): nothing is sent.
    fx.decision.mockClear();
    fx.read.mockResolvedValue({ ...ok, allowed: false, approval, facts: continuationFacts(stall()) });
    await click(button()!);
    expect(fx.decision).not.toHaveBeenCalled();
  });
  it("not allowed or no right to decide: stays, says why on hover, sends nothing", async () => {
    await show(ask({ continuationWait: stall({ canResume: false, resumeBlockedReason: "handlerBusy" }) as never }));
    expect(button()!.getAttribute("aria-disabled")).toBe("true");
    expect(button()!.getAttribute("data-tip")).toContain("Kai");
    await click(button()!);
    expect(fx.decision).not.toHaveBeenCalled();
    fx.owner = false;
    await show(ask({ continuationWait: stall() as never }));
    expect(button()!.getAttribute("data-tip")).toBe(en["delegation.cont.resumeNoAuthority"]);
  });
  it("P3-2: the card this row was drawn with must let this viewer approve; until it is read 继续 waits and says so", async () => {
    let answer: (r: ContinuationResumeRead) => void = () => {};
    fx.read.mockReturnValue(new Promise<ContinuationResumeRead>((done) => { answer = done; }));
    await show(ask({ continuationWait: stall() as never }));
    expect(button()!.getAttribute("aria-disabled")).toBe("true");
    expect(button()!.getAttribute("data-tip")).toBe(en["delegation.cont.resumeLoading"]);
    await act(async () => answer({ ...ok, approval: { ...approval, allowedActions: { approve: false, deny: false } }, facts: continuationFacts(stall()) }));
    await flush();
    expect(button()!.getAttribute("aria-disabled")).toBe("true");
    expect(button()!.getAttribute("data-tip")).toBe(en["delegation.cont.resumeNoAuthority"]);
    await click(button()!);
    expect(fx.decision).not.toHaveBeenCalled();
  });
  it("P3-1: approves only the card it was drawn with — a newer card at the press is 已变化, nothing sent, the row re-read", async () => {
    fx.read.mockResolvedValue({ ...ok, approval, facts: continuationFacts(stall()) });
    await show(ask({ continuationWait: stall() as never }));
    expect(button()!.getAttribute("aria-disabled")).toBe("false");
    const before = fx.read.mock.calls.length;
    fx.read.mockResolvedValue({ ...ok, approval: { ...approval, id: "cap-9", revision: 9, digest: "c".repeat(64) }, facts: continuationFacts(stall()) });
    await click(button()!);
    expect(fx.decision).not.toHaveBeenCalled();
    // The press's read, then the row's own re-read after the invalidation.
    expect(fx.read.mock.calls.length).toBeGreaterThanOrEqual(before + 2);
    expect(fx.refresh).toHaveBeenCalled();
    // Same id, a newer revision: also changed.
    fx.read.mockResolvedValue({ ...ok, approval: { ...approval, revision: 3 }, facts: continuationFacts(stall()) });
    await show(ask({ continuationWait: stall() as never, revision: 8 }));
    fx.read.mockResolvedValue({ ...ok, approval: { ...approval, revision: 4 }, facts: continuationFacts(stall()) });
    await click(button()!);
    expect(fx.decision).not.toHaveBeenCalled();
  });
});

// Rush 2026-12-28 (B+C 1ac03b9c7): the /v2/asks row keeps a light wait; the r357 fields are the tree node's only. Alice
// 2026-12-28: Q5 the tree's 继续 is the card's decision on an r357 host; Q6 a stall the viewer may continue joins 接下来.
describe("r357 facts from the tree node (light ask rows)", () => {
  const light = () => ({ state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall" });
  const treeRead = (over: Partial<ContinuationResumeRead> = {}): ContinuationResumeRead => ({ ...ok, facts: continuationFacts(stall()), approval, ...over });

  it("a light row has no facts of its own; with the node's merged in, its words are the plain ones", async () => {
    const { withTreeFacts } = await import("../src/renderer/src/lib/continuationReads");
    const row = ask({ execution: "running", continuationWait: light() as never });
    expect(continuationFacts(row.continuationWait)).toBeNull();
    const merged = withTreeFacts(row, continuationFacts(stall()));
    expect(statusWords(t as never, delegationStatus(merged as never), "Kai", NOW)).toBe("No progress for 75 min; paused · Alice was notified to decide");
    // An older host's node (no facts): the row stays as it is.
    expect(withTreeFacts(row, null)).toBe(row);
  });

  it("reads the node once per continuation shape, and again after an invalidation (continuationPaused)", async () => {
    const { useContinuationRead, invalidateContinuationRead, resetContinuationReadsForTest } = await import("../src/renderer/src/lib/continuationReads");
    resetContinuationReadsForTest({ gate: () => true });
    fx.read.mockReset().mockResolvedValue(treeRead());
    const seen: unknown[] = [];
    function Probe({ d }: { d: AskSummary }) { seen.push(useContinuationRead("local", d)?.facts?.lastProgressAt ?? null); return null; }
    const row = ask({ execution: "running", continuationWait: light() as never });
    await act(async () => root.render(h(Probe, { d: row })));
    await act(async () => {});
    expect(fx.read).toHaveBeenCalledTimes(1);
    expect(seen.at(-1)).toBe(ago(75));
    await act(async () => root.render(h(Probe, { d: { ...row } })));
    expect(fx.read).toHaveBeenCalledTimes(1);
    await act(async () => invalidateContinuationRead("local", "ask-1"));
    await act(async () => {});
    expect(fx.read).toHaveBeenCalledTimes(2);
    // A new pause (since moved): a new read.
    await act(async () => root.render(h(Probe, { d: { ...row, continuationWait: { ...light(), since: ago(1) } as never } })));
    await act(async () => {});
    expect(fx.read).toHaveBeenCalledTimes(3);
  });

  it("Q6: a stalled delegation joins 接下来 only when its node is r357, allows continuing and the card lets this viewer approve", async () => {
    const { joinStalled } = await import("../src/renderer/src/lib/continuationReads");
    const { stalledForAgent } = await import("../src/renderer/src/lib/delegations");
    const mk = (askId: string, cw: Record<string, unknown>, over: Partial<AskSummary> = {}) => ask({ askId, execution: "running", continuationWait: cw as never, ...over });
    const byId = Object.fromEntries([
      mk("s-ok", light()), mk("s-noapprove", light()), mk("s-blocked", light()), mk("s-old", light()), mk("s-loading", light()),
      mk("s-quota", { ...light(), pauseReason: "providerLimit", blockedReason: "providerLimit" }),
      mk("s-other", light(), { target: "eva" }), mk("s-closed", light(), { closed: { reason: "completed" } as never }),
      mk("s-waiting", { state: "waiting", kind: "after", since: ago(1), nextWakeAt: null }),
    ].map((d) => [d.askId, d]));
    const stalled = stalledForAgent(byId, "kai").map((d) => d.askId);
    expect(stalled).toEqual(expect.arrayContaining(["s-ok", "s-noapprove", "s-blocked", "s-old", "s-loading"]));
    expect(stalled).not.toEqual(expect.arrayContaining(["s-other"]));
    expect(stalled.includes("s-closed") || stalled.includes("s-waiting")).toBe(false);
    const reads = {
      "s-ok": treeRead(), "s-noapprove": treeRead({ approval: { ...approval, allowedActions: { approve: false, deny: false } } }),
      "s-blocked": treeRead({ allowed: false }), "s-old": { ...ok, approval } as ContinuationResumeRead, "s-loading": undefined,
    };
    const base = [mk("q-1", { state: "waiting", kind: "after", since: ago(1), nextWakeAt: null }, { execution: "queued" })];
    expect(joinStalled(base, stalledForAgent(byId, "kai"), reads).map((d) => d.askId)).toEqual(["q-1", "s-ok"]);
  });

  it("Q5: on an r357 node the tree's 继续 is the card's decision; without approve it stays and says why; older nodes keep the legacy resume", async () => {
    const { ContinuationStatus } = await import("../src/renderer/src/modules/delegations/ContinuationStatus");
    const node = (cont: Record<string, unknown>) => ({ kind: "delegation", id: "ask-1", hostId: "local", projectId: "proj", closed: null, title: "Poll CI", target: { kind: "agent", sessionId: "kai", name: "Kai" },
      allowedActions: { resumeContinuation: true }, continuation: { revision: 3, ...cont } }) as never;
    const onAction = vi.fn().mockResolvedValue(undefined);
    const onCardResume = vi.fn().mockResolvedValue(undefined);
    const r357 = { ...stall(), approval: { allowedActions: { approve: true } } };
    await act(async () => root.render(h(ContinuationStatus, { node: node(r357), busy: false, phase: "running", onAction, onCardResume })));
    const card = el.querySelector<HTMLButtonElement>("[data-continuation-card-resume]")!;
    expect(el.textContent).toContain("No progress on this delegation for 75 min; paused");
    await act(async () => card.click());
    expect(onCardResume).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
    await act(async () => root.render(h(ContinuationStatus, { node: node({ ...r357, approval: { allowedActions: { approve: false } } }), busy: false, phase: "running", onAction, onCardResume })));
    const off = el.querySelector<HTMLButtonElement>("[data-continuation-card-resume]")!;
    expect(off.disabled).toBe(true);
    expect(off.parentElement!.getAttribute("data-tip")).toBe(en["delegation.cont.resumeNoAuthority"]);
    // P3-3: every disabled state says why — the node does not allow it (its reason), the project is paused, busy.
    const tipOf = async (n: unknown, phase: "running" | "paused", busy: boolean) => {
      await act(async () => root.render(h(ContinuationStatus, { node: n as never, busy, phase, onAction, onCardResume })));
      const b = el.querySelector<HTMLButtonElement>("[data-continuation-card-resume]")!;
      return [b.disabled, b.parentElement!.getAttribute("data-tip")];
    };
    const blockedNode = { ...(node(r357) as object), allowedActions: { resumeContinuation: false, resumeContinuationBlockedReason: "handlerBusy" } };
    expect(await tipOf(blockedNode, "running", false)).toEqual([true, en["delegation.cont.working"].replace("{name}", "Kai")]);
    expect(await tipOf({ ...(node(r357) as object), allowedActions: { resumeContinuation: false } }, "running", false)).toEqual([true, en["delegation.cont.resumeNotAllowed"]]);
    expect(await tipOf(node(r357), "paused", false)).toEqual([true, en["delegation.cont.projectPaused"]]);
    expect(await tipOf(node(r357), "running", true)).toEqual([true, en["delegation.cont.resumeBusy"]]);
    expect(await tipOf(node(r357), "running", false)).toEqual([false, null]);
    // An older host's node (no r357 facts): the legacy continuation-revision resume.
    await act(async () => root.render(h(ContinuationStatus, { node: node({ state: "paused", kind: "after", since: ago(12), nextWakeAt: null, limitReason: "stall" }), busy: false, phase: "running", onAction, onCardResume })));
    expect(el.querySelector("[data-continuation-card-resume]")).toBeNull();
    await act(async () => el.querySelector<HTMLButtonElement>("button")!.click());
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ kind: "resumeContinuation", expectedRevision: 3 }));
  });
});

// Review 2026-12-28 P2-1 / P3-4 (Alice: EVA's CPU and request count): which rows read the tree node, on which hosts, how
// many at a time, and what a failed or superseded read leaves.
describe("tree reads: only r357 hosts, only the rows the node says more about, two at a time", () => {
  const light = (over: Record<string, unknown> = {}) => ({ state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall", ...over });
  const rows = (n: number, cw: Record<string, unknown>) => Array.from({ length: n }, (_, i) => ask({ askId: `ask-${i}`, execution: "running", continuationWait: cw as never }));
  function Many({ list }: { list: AskSummary[] }) { reads.useContinuationReads("local", list); return null; }

  it("an older host (no r357 feature) gets no read at all: the same requests as before r357", async () => {
    reads.resetContinuationReadsForTest({ gate: () => false });
    await act(async () => root.render(h(Many, { list: rows(6, light()) })));
    await flush();
    function One({ d }: { d: AskSummary }) { reads.useContinuationRead("local", d); reads.useContinuationFacts("local", d); reads.useRowWithFacts("local", d); return null; }
    await act(async () => root.render(h(One, { d: rows(1, light())[0]! })));
    await flush();
    expect(fx.read).not.toHaveBeenCalled();
  });
  it("an r357 host is one whose featureList has the tree, the continuation and delegation-continuation-conditions-v1", () => {
    const src = (features: string[], known = true) => ({ hosts: { active: "local" }, features: new Set(features), featuresKnown: known, byHost: {} }) as never;
    const all = [...reads.CONTINUATION_TREE_FEATURES];
    expect(all).toContain("delegation-continuation-conditions-v1");
    expect(reads.hostReadsTree(src(all), "local")).toBe(true);
    expect(reads.hostReadsTree(src(all.filter((f) => f !== "delegation-continuation-conditions-v1")), "local")).toBe(false);
    expect(reads.hostReadsTree(src(all, false), "local")).toBe(false);
    expect(reads.hostReadsTree(src(all), "other-host")).toBe(false);
  });
  it("reads paused rows and external-condition waits; after / children / jobs waits, ready and limited rows read nothing", async () => {
    expect(reads.wantsTreeRead(ask({ continuationWait: light() as never }))).toBe(true);
    for (const kind of ["command", "processExit", "file", "http", "interrupted", "queueDrain"]) expect(reads.wantsTreeRead(ask({ continuationWait: { state: "waiting", kind, since: null, nextWakeAt: null } }))).toBe(true);
    for (const kind of ["after", "children", "jobs"]) expect(reads.wantsTreeRead(ask({ continuationWait: { state: "waiting", kind, since: null, nextWakeAt: null } }))).toBe(false);
    expect(reads.wantsTreeRead(ask({ continuationWait: { state: "ready", kind: "command", since: null, nextWakeAt: null } }))).toBe(false);
    expect(reads.wantsTreeRead(ask({ continuationWait: { state: "limited", kind: "after", since: null, nextWakeAt: null } }))).toBe(false);
    expect(reads.wantsTreeRead(ask({ continuationWait: light() as never, closed: { reason: "completed" } as never }))).toBe(false);
  });
  it("at most two reads at a time per host; the rest wait in order", async () => {
    const pending: ((r: ContinuationResumeRead) => void)[] = [];
    fx.read.mockImplementation(() => new Promise<ContinuationResumeRead>((done) => pending.push(done)));
    await act(async () => root.render(h(Many, { list: rows(5, light()) })));
    await flush();
    expect(fx.read).toHaveBeenCalledTimes(reads.MAX_PER_HOST);
    await act(async () => pending.shift()!({ ...ok, facts: null }));
    await flush();
    expect(fx.read).toHaveBeenCalledTimes(3);
    while (pending.length) { await act(async () => pending.shift()!({ ...ok, facts: null })); await flush(); }
    expect(fx.read).toHaveBeenCalledTimes(5);
    expect(fx.read.mock.calls.map((c) => c[1])).toEqual(["ask-0", "ask-1", "ask-2", "ask-3", "ask-4"]);
  });
  it("P3-4: a failed read is not an answer (not cached as an older host) and is tried again after its backoff", async () => {
    vi.useFakeTimers();
    try {
      let clock = 0;
      reads.resetContinuationReadsForTest({ gate: () => true, now: () => clock });
      fx.read.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ...ok, approval, facts: continuationFacts(stall()) });
      const seen: unknown[] = [];
      function Probe({ d }: { d: AskSummary }) { seen.push(reads.useContinuationRead("local", d)); return null; }
      const d = rows(1, light())[0]!;
      await act(async () => root.render(h(Probe, { d })));
      await flush();
      expect(fx.read).toHaveBeenCalledTimes(1);
      expect(seen.at(-1)).toBeUndefined(); // loading, never null
      await act(async () => root.render(h(Probe, { d: { ...d } })));
      expect(fx.read).toHaveBeenCalledTimes(1); // within the backoff
      clock += 30_000;
      await act(async () => { vi.advanceTimersByTime(30_000); });
      await flush();
      expect(fx.read).toHaveBeenCalledTimes(2);
      expect((seen.at(-1) as ContinuationResumeRead).facts).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("P3-4: after an invalidation an older read's answer never lands over the newer one", async () => {
    const pending: ((r: ContinuationResumeRead) => void)[] = [];
    fx.read.mockImplementation(() => new Promise<ContinuationResumeRead>((done) => pending.push(done)));
    const seen: unknown[] = [];
    function Probe({ d }: { d: AskSummary }) { seen.push(reads.useContinuationRead("local", d)?.facts?.lastProgressAt ?? null); return null; }
    await act(async () => root.render(h(Probe, { d: rows(1, light())[0]! })));
    await flush();
    await act(async () => reads.invalidateContinuationRead("local", "ask-0"));
    await flush();
    expect(pending).toHaveLength(2);
    // The newer read answers first, then the older one: the newer stays.
    await act(async () => pending[1]!({ ...ok, facts: continuationFacts(stall({ lastProgressAt: ago(5) })) }));
    await flush();
    await act(async () => pending[0]!({ ...ok, facts: continuationFacts(stall({ lastProgressAt: ago(99) })) }));
    await flush();
    expect(seen.at(-1)).toBe(ago(5));
  });
});

// Review 81a2d8fc6 P3-1: the detail header and the delegation lists say what the card says, without reads of their own.
describe("one read per row, shared with the header and the lists", () => {
  const light = () => ({ state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall" });
  const row = () => ask({ execution: "running", continuationWait: light() as never });
  const r357Read = (): ContinuationResumeRead => ({ ...ok, approval, facts: continuationFacts(stall()) });

  it("the card's 允许继续 read is left for the row: the header (no fetch) and a list show its facts, with no read of their own", async () => {
    fx.read.mockResolvedValue(r357Read());
    const seen: { header: string | null; list: string | null }[] = [];
    function Header({ d }: { d: AskSummary }) {
      const merged = reads.useRowWithFacts("local", d, false);
      const cached = reads.useCachedRowFacts("local");
      seen.push({ header: continuationFacts(merged.continuationWait)?.lastProgressAt ?? null, list: continuationFacts(cached(d).continuationWait)?.lastProgressAt ?? null });
      return h(DelegationContinuationAllow, { d, host: "local" });
    }
    const d = row();
    await act(async () => root.render(h(Header, { d })));
    await flush();
    expect(fx.read).toHaveBeenCalledTimes(1); // the card's own read only
    expect(seen.at(-1)).toEqual({ header: ago(75), list: ago(75) });
    expect(statusWords(t as never, delegationStatus(reads.withTreeFacts(d, continuationFacts(stall())) as never), "Kai", NOW)).toBe("No progress for 75 min; paused · Alice was notified to decide");
  });
  it("without a read already made, a list row stays as it is and nothing is read", async () => {
    const seen: (string | null)[] = [];
    function List({ list }: { list: AskSummary[] }) { const cached = reads.useCachedRowFacts("local"); for (const d of list) seen.push(continuationFacts(cached(d).continuationWait)?.lastProgressAt ?? null); return null; }
    const d = row();
    await act(async () => root.render(h(List, { list: [d] })));
    await flush();
    expect(fx.read).not.toHaveBeenCalled();
    expect(seen.at(-1)).toBeNull();
    // A read for another shape (an older pause) is not used.
    reads.noteContinuationRead("local", { ...d, revision: 1 }, r357Read(), reads.reserveContinuationRead());
    await act(async () => root.render(h(List, { list: [{ ...d }] })));
    expect(seen.at(-1)).toBeNull();
  });
  it("a header that may fetch reads once (a waiting row on a lost condition: its time in the header)", async () => {
    const deadline = new Date(NOW + 30 * 60_000).toISOString();
    fx.read.mockResolvedValue({ ...ok, facts: continuationFacts({ waitKind: "interrupted", deadlineAt: deadline }) });
    const seen: unknown[] = [];
    function Header({ d }: { d: AskSummary | null }) { const m = reads.useRowWithFacts("local", d); seen.push(m ? continuationTrailing(m.continuationWait!, NOW) : null); return null; }
    const d = ask({ execution: "running", continuationWait: { state: "waiting", kind: "interrupted", since: ago(5), nextWakeAt: null } });
    await act(async () => root.render(h(Header, { d })));
    await flush();
    await act(async () => root.render(h(Header, { d: { ...d } })));
    await flush();
    expect(fx.read).toHaveBeenCalledTimes(1);
    expect(seen.at(-1)).toMatchObject({ key: "delegation.cont.wait.interruptedAt" });
    // A row not loaded yet (null) is fine.
    await act(async () => root.render(h(Header, { d: null })));
    expect(seen.at(-1)).toBeNull();
  });
});

// Review fd5250142 P2-1 / P3-1: reads are ordered by when they were asked; a paused row the card reads is read once.
describe("shared reads: the order they were asked in, one per row", () => {
  const light = () => ({ state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall" });
  const row = () => ask({ execution: "running", continuationWait: light() as never });
  const withCard = (revision: number): ContinuationResumeRead => ({ ...ok, approval: { ...approval, revision }, facts: continuationFacts(stall()) });
  function Cached({ d, seen }: { d: AskSummary; seen: (number | null)[] }) {
    seen.push(reads.useContinuationRead("local", d, false)?.approval?.revision ?? null);
    return null;
  }

  it("P2-1: read 1 (card v2) answering after read 2 (card v3) leaves v3", async () => {
    const d = row();
    const first = reads.reserveContinuationRead();
    const second = reads.reserveContinuationRead();
    reads.noteContinuationRead("local", d, withCard(3), second);
    reads.noteContinuationRead("local", d, withCard(2), first);
    const seen: (number | null)[] = [];
    await act(async () => root.render(h(Cached, { d, seen })));
    expect(seen.at(-1)).toBe(3);
  });
  it("P2-1: the card's own re-read (continuationChanged) answering first wins over its earlier read answering late", async () => {
    const pending: ((r: ContinuationResumeRead) => void)[] = [];
    fx.read.mockImplementation(() => new Promise<ContinuationResumeRead>((done) => pending.push(done)));
    const d = row();
    const seen: (number | null)[] = [];
    function Both() { return h("div", null, h(DelegationContinuationAllow, { d, host: "local" }), h(Cached, { d, seen })); }
    await act(async () => root.render(h(Both)));
    await flush();
    await act(async () => fx.gate?.()); // the card's readKey changes; the row's shape does not
    await flush();
    expect(pending).toHaveLength(2);
    await act(async () => pending[1]!(withCard(3)));
    await flush();
    await act(async () => pending[0]!(withCard(2)));
    await flush();
    expect(seen.at(-1)).toBe(3);
  });
  it("P3-1: where the 允许继续 card reads the row (a local paused row, an owner, not a provider limit), the row's words do not", async () => {
    const d = row();
    expect(reads.cardReadsContinuation(d, true)).toBe(true);
    expect(reads.cardReadsContinuation(d, false)).toBe(false);
    expect(reads.cardReadsContinuation({ ...d, remote: { hostId: "peer" } as never }, true)).toBe(false);
    expect(reads.cardReadsContinuation(ask({ continuationWait: { state: "paused", kind: "after", since: null, nextWakeAt: null, pauseReason: "quota", canResume: true } }), true)).toBe(false);
    expect(reads.cardReadsContinuation(ask({ continuationWait: { state: "waiting", kind: "command", since: null, nextWakeAt: null } }), true)).toBe(false);
    expect(reads.cardReadsContinuation(null, true)).toBe(false);
    // The opened timeline card: its status line (fetch = !cardReads) and its 允许继续 together read once.
    fx.read.mockResolvedValue(withCard(2));
    function Card({ d: r }: { d: AskSummary }) {
      const merged = reads.useRowWithFacts("local", r, !reads.cardReadsContinuation(r, true));
      return h("div", { "data-line": continuationFacts(merged.continuationWait)?.lastProgressAt ?? "" }, h(DelegationContinuationAllow, { d: r, host: "local" }));
    }
    await act(async () => root.render(h(Card, { d })));
    await flush();
    expect(fx.read).toHaveBeenCalledTimes(1);
    expect(el.querySelector("[data-line]")!.getAttribute("data-line")).toBe(ago(75));
  });
});

// Review 0b4167872 P3-1: the card's answer is not lost behind a newer shared read that fails.
describe("a card's read fills in behind a newer shared read without an answer", () => {
  const light = () => ({ state: "paused", kind: "after", since: ago(12), nextWakeAt: null, pauseReason: "stall" });
  const withCard = (revision: number): ContinuationResumeRead => ({ ...ok, approval: { ...approval, revision }, facts: continuationFacts(stall()) });

  it("card read first (G1), shared read after (G2) fails: the card's answer stays; a G2 that succeeds replaces it", async () => {
    const d = ask({ execution: "running", continuationWait: light() as never });
    const shared: { ok: (r: ContinuationResumeRead) => void; fail: (e: Error) => void }[] = [];
    fx.read.mockImplementation(() => new Promise<ContinuationResumeRead>((ok, fail) => shared.push({ ok, fail })));
    const seen: (number | null)[] = [];
    function Line() { seen.push(reads.useContinuationRead("local", d)?.approval?.revision ?? null); return null; }
    const g1 = reads.reserveContinuationRead(); // the card's request goes out first
    await act(async () => root.render(h(Line)));
    await flush();
    expect(shared).toHaveLength(1); // the shared read (G2)
    reads.noteContinuationRead("local", d, withCard(2), g1); // the card answers
    await flush();
    expect(seen.at(-1)).toBe(2);
    await act(async () => shared[0]!.fail(new Error("offline")));
    await flush();
    expect(seen.at(-1)).toBe(2); // kept through the backoff, not "loading"
    // Same order, the shared read succeeding: its newer answer wins.
    reads.invalidateContinuationRead("local", d.askId);
    const g3 = reads.reserveContinuationRead(); // the card asks first again
    await act(async () => root.render(h(Line)));
    await flush();
    reads.noteContinuationRead("local", d, withCard(2), g3);
    await flush();
    expect(seen.at(-1)).toBe(2);
    await act(async () => shared.at(-1)!.ok(withCard(3)));
    await flush();
    expect(seen.at(-1)).toBe(3);
  });
});
