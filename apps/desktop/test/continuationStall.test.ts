// delegation-continuation-stall-v1 (owner 2026-11-28, cutex feat/continuation-stall-detect): no fixed 32-wake / 24 h cap;
// a self-waking delegation pauses after 8 wakes in a row without new progress or for usage on older hosts. Status words, the 接下来
// mapping, attempt rows, the 需要你 kind and the requester's notices (pure parts; cards in delegationContinuationAllow /
// continuationInbox tests, reads in continuationResumeRead).
import { describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AskSummary, ContinuationWait } from "../src/shared/ipc";
import type { UpgradeNode } from "../src/renderer/src/modules/delegations/upgradeTypes";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
const { ContinuationStatus } = await import("../src/renderer/src/modules/delegations/ContinuationStatus");
import type { ExternalMessage } from "../src/renderer/src/lib/timeline";
import { attemptRowKey, continuationActor, continuationResultState, delegationResultItems, delegationStatus } from "../src/renderer/src/lib/delegations";
import { nextUpDelegationStatus } from "../src/renderer/src/lib/nextUpDelegation";
import { needsYouOf, reasonOfKind } from "../src/renderer/src/lib/needItems";
import { pauseReasonOf, STALL_WAKES } from "../src/renderer/src/lib/continuationWait";
import { en, zhCN } from "../src/renderer/src/lib/continuationWaitMessages";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";
const zhHant = Object.fromEntries(Object.keys(zhCN).map((k) => [k, zhHantCN[k as keyof typeof zhHantCN]])) as Record<keyof typeof zhCN, string>;

const wait = (over: Partial<ContinuationWait> = {}): ContinuationWait => ({ state: "paused", kind: "after", since: "2026-11-28T00:00:00Z", nextWakeAt: null, pauseReason: "stall", ...over });
const row = (over: Partial<AskSummary> = {}): AskSummary => ({
  askId: "ask-1", title: "Poll CI", requester: { kind: "owner" }, target: "kai", targetName: "Kai", execution: "running", hold: null, review: null, closed: null,
  queuePosition: null, attempts: 9, answerId: null, openQuestions: 0, ownerQuestions: 0, createdAt: "2026-11-28T00:00:00Z", updatedAt: "2026-11-28T00:00:00Z", revision: 4,
  attempt: { n: 9, state: "yielded", turnId: "t9", startedAt: "2026-11-28T00:00:00Z", endedAt: "2026-11-28T00:01:00Z" }, continuationWait: wait(), ...over,
} as AskSummary);

describe("status words", () => {
  it("stall: 连续 8 次没有新进展，已暂停; quota: 自动继续已因用量暂停; another reason: 自动继续已暂停 (all warn)", () => {
    expect(delegationStatus(row())).toMatchObject({ key: "continuationPausedStall", tone: "warn", n: STALL_WAKES });
    expect(zhCN["delegation.status.continuationPausedStall"].replace("{n}", String(STALL_WAKES))).toBe("连续 8 次没有新进展，已暂停");
    expect(delegationStatus(row({ continuationWait: wait({ pauseReason: "quota" }) }))).toMatchObject({ key: "continuationPausedQuota", tone: "warn" });
    expect(zhCN["delegation.status.continuationPausedQuota"]).toBe("自动继续已因用量暂停");
    expect(delegationStatus(row({ continuationWait: wait({ pauseReason: "future" }) }))).toMatchObject({ key: "continuationPaused", tone: "warn" });
    expect(pauseReasonOf(wait({ state: "waiting" }))).toBeNull();
  });
  it("an older host's limited wait is unchanged", () => {
    expect(delegationStatus(row({ continuationWait: wait({ state: "limited", pauseReason: undefined }) }))).toMatchObject({ key: "continuationLimited" });
  });
  it("接下来 shows a paused wait as plain 等待中, like an expired one", () => {
    for (const reason of ["stall", "quota", "x"]) expect(nextUpDelegationStatus(delegationStatus(row({ continuationWait: wait({ pauseReason: reason }) })))).toMatchObject({ key: "continuationWait", tone: "muted" });
  });
  it("the newest yielded attempt reads 本回合已结束，自动继续已暂停", () => {
    expect(attemptRowKey("yielded", false, true, "paused")).toBe("paused");
    expect(attemptRowKey("yielded", false, true, "limited")).toBe("limited");
    expect(attemptRowKey("yielded", false, false, "paused")).toBe("yielded");
    expect(zhCN["delegation.attempt.paused"]).toBe("本回合已结束，自动继续已暂停");
  });
  it("every new key has zh / en / Hant words", () => {
    const keys = Object.keys(zhCN).filter((k) => /Paused|paused|resume|stop|decidedBy|delegation\.result\.|emptyWakes|legacyLimited/.test(k));
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) {
      expect(en[key as keyof typeof en], key).toBeTruthy();
      expect(zhHant[key as keyof typeof zhHant], key).toBeTruthy();
    }
  });
});

describe("delegation tree block", () => {
  const node = (continuation: Record<string, unknown>, closed: string | null = null) => ({
    id: "ask-1", hostId: "h", closed, continuation: { revision: 3, roundNumber: 9, waitingFor: null, nextWakeAt: null, limitReason: null, ...continuation },
    allowedActions: { resumeContinuation: true },
  }) as unknown as UpgradeNode;
  const html = (n: UpgradeNode) => renderToStaticMarkup(h(ContinuationStatus, { node: n, busy: false, phase: "running", onAction: async () => {} }));
  it("paused: 自动继续已暂停, the reason with the host's threshold and 继续", () => {
    const out = html(node({ state: "paused", limitReason: "stall", emptyWakes: 6, stallThreshold: 6 }));
    expect(out).toContain('data-continuation-state="paused"');
    expect(out).toContain('delegation.status.continuationPaused');
    expect(out).toContain('delegation.cont.pausedStall{&quot;n&quot;:6}');
    expect(out).toContain("delegation.cont.resume");
    expect(html(node({ state: "paused", limitReason: "quota" }))).toContain("delegation.cont.pausedQuota");
  });
  it("waiting: the no-progress count once there is one", () => {
    expect(html(node({ state: "waiting", emptyWakes: 3, stallThreshold: 8 }))).toContain('delegation.cont.emptyWakes{&quot;n&quot;:3,&quot;max&quot;:8}');
    expect(html(node({ state: "waiting", emptyWakes: 0, stallThreshold: 8 }))).not.toContain("emptyWakes");
  });
  it("contract v2: a closed delegation still marked limited / paused shows no continuation block or action", () => {
    expect(html(node({ state: "limited", maxRounds: 32, maxElapsedSeconds: 86_400 }, "completed"))).toBe("");
    expect(html(node({ state: "paused", limitReason: "stall" }, "stopped"))).toBe("");
    // An open limited node on an older host keeps its block and 允许继续.
    expect(html(node({ state: "limited", maxRounds: 32, maxElapsedSeconds: 86_400 }))).toContain("delegations.upgrade.tree.approveMore");
  });
});

describe("需要你: the host's continuationPaused item", () => {
  it("is its own reason and carries the delegation (opening it shows 继续 / 停止)", () => {
    expect(reasonOfKind("continuationPaused")).toBe("continuationPaused");
    const need = needsYouOf([{ kind: "continuationPaused", id: "ask-1", title: "Poll CI", at: "2026-11-28T00:00:00Z", itemKey: "k1" }]);
    expect(need).toMatchObject({ count: 1, reasons: ["continuationPaused"], askIds: ["ask-1"] });
  });
});

describe("requester notices", () => {
  const msg = (items: unknown[]): ExternalMessage => ({ schema: "cutex.delegation-results.v1", data: { items }, text: "" } as unknown as ExternalMessage);
  const state = (s: string, extra: Record<string, unknown> = {}) => ({ kind: "state", askId: "ask-1", title: "Poll CI", target: { id: "kai", name: "Kai" }, state: s, ...extra });
  it("paused / resumed (with who decided) / old limit removed on upgrade are continuation notices", () => {
    const items = delegationResultItems(msg([state("continuationPaused"), state("continuationApproved", { decidedBy: { kind: "agent", sessionId: "cutex.lead" } }),
      state("continuationApproved", { decidedBy: { kind: "owner" } }), state("continuationMigrated"), state("busy")]));
    expect(items.map(continuationResultState)).toEqual(["continuationPaused", "continuationApproved", "continuationApproved", "continuationMigrated", null]);
    expect(items[1]!.decidedBy).toEqual({ kind: "agent", sessionId: "cutex.lead" });
    expect(items[2]!.decidedBy).toEqual({ kind: "owner" });
    expect(items[0]!.decidedBy).toBeNull();
    expect(zhCN["delegation.result.continuationMigrated"]).toBe("升级后已取消旧的自动继续上限，会照常继续");
  });
  it("a malformed actor is dropped", () => {
    expect(continuationActor({ kind: "agent" })).toBeNull();
    expect(continuationActor("owner")).toBeNull();
  });
});
