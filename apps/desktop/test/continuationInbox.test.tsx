// @vitest-environment jsdom
// delegation-81305d (r296): the approvals page lists continuation approvals (per project and project-less), decides them
// with the approval's CAS (deny needs a reason), re-reads on approval_changed and keeps an unknown outcome fenced.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContinuationApprovalRead } from "../src/shared/delegationUpgradePreview";
import type { HostData } from "../src/renderer/src/lib/hostScope";
import { en } from "../src/renderer/src/i18n/en";

const fx = vi.hoisted(() => ({ list: vi.fn(), decide: vi.fn(), operation: vi.fn(), ask: vi.fn(), refresh: vi.fn() }));
const api = () => ({ delegationContinuationApprovals: fx.list, delegationContinuationDecision: fx.decide, delegationUpgradeOperation: fx.operation, ask: fx.ask });
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: api }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ delegationApi: api, refreshDelegation: fx.refresh }));
vi.mock("../src/renderer/src/lib/hostSwitch", async (original) => ({ ...(await original<object>()), captureHostAction: () => () => true }));
// The real per-host scope events (review 7dc3e66ea P4: one host's reset must not clear another host's cards).
vi.mock("../src/renderer/src/lib/routingReviews", async (original) => ({ ...(await original<object>()), useRoutingRevision: () => 0 }));
vi.mock("../src/renderer/src/components/Parties", () => ({
  ProjectRef: ({ name }: { name: string | null }) => h("span", { "data-project": "" }, name),
  Who: ({ name }: { name: string | null }) => h("span", null, name),
}));
vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: keyof typeof en, params: Record<string, string | number> = {}) =>
    (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ""));
  return { useI18n: () => ({ t, locale: "en" }), translate: t };
});

let ContinuationInbox: typeof import("../src/renderer/src/modules/approvals/ContinuationInbox").ContinuationInbox;
let unresolved: typeof import("../src/renderer/src/lib/delegationOperations").unresolvedUpgradeActions;
beforeAll(async () => {
  ({ ContinuationInbox } = await import("../src/renderer/src/modules/approvals/ContinuationInbox"));
  ({ unresolvedUpgradeActions: unresolved } = await import("../src/renderer/src/lib/delegationOperations"));
}, 60_000);

const approval = (over: Partial<ContinuationApprovalRead> = {}): ContinuationApprovalRead => ({
  id: "cap-1", delegationId: "ask-1", projectId: "proj", revision: 2, digest: "c".repeat(64), authorityEpoch: 5, reason: "rounds",
  requestedAt: "2026-11-25T00:00:00Z", briefPreview: "Poll CI until green", progressPreview: "round 32: two jobs queued",
  allowedActions: { approve: true, deny: true }, ...over,
});
const host = (features: string[] = ["delegation-continuation-approval-v1"]): HostData => ({
  hostId: "local", focus: true, daemon: "connected" as unknown as HostData["daemon"], features: new Set(features), featuresKnown: true, approvals: [], services: null,
  sidebar: { active: [], retired: [], projects: { projects: [{ project_id: "proj", presentation: { display_name: "Desktop" } }] } } as unknown as HostData["sidebar"],
});
const receipt = (actionId: string) => ({ schema: "cutex.delegation-operation.v1", actionId, operation: "continuation.resume", operationId: "op-1", status: "completed",
  effectState: "committed", outcomeUnknown: false, requestDigest: "a".repeat(64), revision: 3 });

let root: Root; let el: HTMLDivElement; let count = -1;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); }); };
const render = async (hosts = [host()]) => { await act(async () => root.render(h(ContinuationInbox, { hosts, onCount: (n: number) => { count = n; } }))); await flush(); };
const btn = (name: string) => el.querySelector<HTMLButtonElement>(`[data-continuation-decision=${name}]`);
const click = async (b: HTMLButtonElement) => { await act(async () => b.click()); await flush(); };
const type = async (text: string) => {
  const area = el.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, text);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear(); unresolved.restore(); count = -1;
  fx.list.mockReset().mockImplementation(async (projectId: string | null) => projectId === "proj" ? [approval()] : [approval({ id: "cap-9", delegationId: "ask-9", projectId: null })]);
  fx.ask.mockReset().mockImplementation(async (id: string) => ({ askId: id, title: id === "ask-1" ? "Poll upstream CI" : "Weekly notes", targetCutexSessionId: "kai", targetName: "Kai" }));
  fx.decide.mockReset().mockImplementation(async (_p: string | null, request: { actionId: string }) => ({ effectState: "committed", receipt: receipt(request.actionId) }));
  fx.operation.mockReset();
  fx.refresh.mockReset().mockResolvedValue(undefined);
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

describe("ContinuationInbox", () => {
  it("lists each project's approvals and the project-less ones with brief, progress and the limit reason", async () => {
    await render();
    expect(fx.list.mock.calls.map((c) => c[0])).toEqual(["proj", null]);
    expect(count).toBe(2);
    const cards = el.querySelectorAll("[data-continuation-approval]");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.textContent).toContain("Poll upstream CI");
    expect(cards[0]!.textContent).toContain("Poll CI until green");
    expect(cards[0]!.textContent).toContain("round 32: two jobs queued");
    expect(cards[0]!.textContent).toContain(en["delegation.cont.reasonRounds"]);
    expect(cards[1]!.textContent).toContain(en["delegation.cont.noProject"]);
  });

  it("renders nothing for hosts without delegation-continuation-approval-v1", async () => {
    await render([host([])]);
    expect(fx.list).not.toHaveBeenCalled();
    expect(el.querySelector("[data-testid=continuation-approvals-inbox]")).toBeNull();
  });

  it("approve sends the approval's revision / digest / epoch and removes only that card (owner 2026-12-20: no full re-read)", async () => {
    await render();
    const reads = fx.list.mock.calls.length;
    await click(btn("approve")!);
    expect(fx.decide).toHaveBeenCalledTimes(1);
    const [projectId, request] = fx.decide.mock.calls[0]!;
    expect(projectId).toBe("proj");
    expect(request).toMatchObject({ delegationId: "ask-1", approvalId: "cap-1", expectedRevision: 2, expectedDigest: "c".repeat(64), expectedEpoch: 5, decision: "approve", decisionNote: null });
    expect(fx.list.mock.calls.length).toBe(reads);
    expect(document.querySelector('[data-continuation-approval="cap-1"]')).toBeNull();
    expect(document.querySelector("[data-continuation-notice]")).not.toBeNull();
    expect(fx.refresh).toHaveBeenCalledWith("local", "ask-1");
  });

  it("deny needs a reason (trimmed) and closes with it", async () => {
    await render();
    await click(btn("deny")!);
    expect(btn("denyConfirm")!.getAttribute("data-disabled-reason")).toBe(en["delegation.cont.reasonNeeded"]);
    await type("   ");
    await click(btn("denyConfirm")!);
    expect(fx.decide).not.toHaveBeenCalled();
    expect(btn("denyConfirm")!.getAttribute("aria-disabled")).toBe("true");
    await type("  superseded by #48  ");
    await click(btn("denyConfirm")!);
    expect(fx.decide.mock.calls[0]![1]).toMatchObject({ decision: "deny", decisionNote: "superseded by #48" });
  });

  it("approval_changed re-reads the list and asks to decide again", async () => {
    fx.decide.mockRejectedValue(new Error("approval_changed"));
    await render();
    const reads = fx.list.mock.calls.length;
    fx.list.mockImplementation(async (projectId: string | null) => projectId === "proj" ? [approval({ revision: 3 })] : []);
    await click(btn("approve")!);
    expect(fx.list.mock.calls.length).toBeGreaterThan(reads);
    expect(unresolved.size).toBe(0);
    // The re-read record (revision 3) replaces the card; the next decision uses it.
    fx.decide.mockReset().mockImplementation(async (_p: string | null, request: { actionId: string }) => ({ effectState: "committed", receipt: receipt(request.actionId) }));
    await click(btn("approve")!);
    expect(fx.decide.mock.calls[0]![1]).toMatchObject({ expectedRevision: 3 });
  });

  it("an unknown outcome keeps the fence (buttons off) until 核对结果 finds the receipt; no second submit", async () => {
    fx.decide.mockRejectedValue(new Error("socket hang up"));
    await render();
    await click(btn("approve")!);
    expect(el.textContent).toContain(en["delegation.cont.allowUnknown"]);
    expect(btn("approve")!.getAttribute("data-disabled-reason")).toBe(en["delegation.cont.checkFirst"]);
    await click(btn("approve")!);
    expect(fx.decide).toHaveBeenCalledTimes(1);
    const actionId = fx.decide.mock.calls[0]![1].actionId as string;
    fx.operation.mockResolvedValue({ schema: "cutex.delegation-operation.v1", actionId, status: "found", outcomeUnknown: false, result: { receipt: receipt(actionId) } });
    await click(btn("check")!);
    expect(fx.operation).toHaveBeenCalledWith(actionId);
    expect(unresolved.size).toBe(0);
    expect(fx.decide).toHaveBeenCalledTimes(1);
  });

  it("shows only the actions the record allows", async () => {
    fx.list.mockImplementation(async (projectId: string | null) => projectId === "proj" ? [approval({ allowedActions: { approve: false, deny: true } })] : []);
    await render();
    expect(btn("approve")).toBeNull();
    expect(btn("deny")).not.toBeNull();
  });
});

// delegation-continuation-stall-v1 (owner 2026-11-28): the cards are paused continuations and read 继续 / 停止.
describe("ContinuationInbox on a stall host", () => {
  const stallHost = () => host(["delegation-continuation-approval-v1", "delegation-continuation-stall-v1"]);
  it("titles the section 自动继续已暂停 and each card with its pause reason; 继续 / 停止 decide with the card's CAS", async () => {
    fx.list.mockImplementation(async (projectId: string | null) => projectId === "proj" ? [approval({ reason: "stall" })] : [approval({ id: "cap-9", delegationId: "ask-9", projectId: null, reason: "quota" })]);
    await render([stallHost()]);
    expect(el.querySelector("h2")!.textContent).toBe(en["delegation.cont.inboxPaused"]);
    expect(el.textContent).toContain(en["delegation.cont.inboxPausedHint"]);
    const cards = el.querySelectorAll("[data-continuation-approval]");
    expect(cards[0]!.querySelector("[data-continuation-kind]")!.textContent).toBe(en["delegation.status.continuationPaused"]);
    expect(cards[0]!.querySelector("[data-continuation-reason]")!.textContent).toBe(en["delegation.cont.pausedStall"].replace("{n}", "8"));
    expect(cards[1]!.querySelector("[data-continuation-reason]")!.textContent).toBe(en["delegation.cont.pausedQuota"]);
    expect(btn("approve")!.textContent).toBe(en["delegation.cont.resume"]);
    expect(btn("deny")!.textContent).toBe(en["delegation.cont.stop"]);
    await click(btn("approve")!);
    expect(fx.decide.mock.calls[0]![1]).toMatchObject({ approvalId: "cap-1", decision: "approve", expectedRevision: 2, expectedDigest: "c".repeat(64), expectedEpoch: 5 });
  });
  it("停止 asks for a reason in place before anything is sent", async () => {
    fx.list.mockImplementation(async (projectId: string | null) => projectId === "proj" ? [approval({ reason: "stall" })] : []);
    await render([stallHost()]);
    await click(btn("deny")!);
    expect(fx.decide).not.toHaveBeenCalled();
    expect(el.textContent).toContain(en["delegation.cont.stopReason"]);
    expect(btn("denyConfirm")!.textContent).toBe(en["delegation.cont.stopConfirm"]);
    await type("不再需要");
    await click(btn("denyConfirm")!);
    expect(fx.decide.mock.calls[0]![1]).toMatchObject({ decision: "deny", decisionNote: "不再需要" });
  });
  it("an older host keeps the r296 title and words", async () => {
    await render([host()]);
    expect(el.querySelector("h2")!.textContent).toBe(en["delegation.cont.inbox"]);
    expect(btn("approve")!.textContent).toBe(en["delegation.cont.allow"]);
  });
});

// UI audit P1-8 (docs/ui/item-with-actions.md): one card structure on 审批 — the host as a HostMark (never its raw id),
// the type as a Tag in the head, actions at the right with the recommended one last, 取消 back to the first step.
describe("ContinuationInbox card structure (audit P1-8)", () => {
  const look = { id: "local", label: "EVA", color: "#4a90d9", indicator: { status: "online" } } as never;

  it("names the host with its mark when the scope shows marks, never the raw host id", async () => {
    await act(async () => root.render(h(ContinuationInbox, { hosts: [host()], cardHost: () => ({ look, mark: true, stale: false }), onCount: () => {} })));
    await flush();
    const card = el.querySelector("[data-continuation-approval]")!;
    expect(card.querySelector("[data-card-head]")!.textContent).toContain("EVA");
    expect(card.textContent).not.toMatch(/·\s*local\b/);
  });

  it("puts the recommended action last and gives the focus back to 拒绝 on 取消", async () => {
    await render();
    const row = btn("approve")!.parentElement!;
    const buttons = [...row.querySelectorAll("button")];
    expect(buttons.at(-1)).toBe(btn("approve"));
    expect(btn("approve")!.className).toContain("bg-accent");
    await click(btn("deny")!);
    const cancel = [...el.querySelectorAll("[data-continuation-deny] button")].find((b) => b.textContent === en["delegation.cont.cancel"]) as HTMLButtonElement;
    await click(cancel);
    expect(document.activeElement).toBe(btn("deny"));
  });
});

// Review P1-8 r1 (ui-p1-8-review-ee2d27fb3): an unknown denial is checked without closing the form (P2-1); a
// disconnected host's card decides nothing (P2-2); the head wraps and shows the request time (P2-3, P3).
describe("ContinuationInbox review P1-8 r1", () => {
  it("P2-1: a stop whose outcome is unknown keeps 核对结果 in view with the form open; no second submit", async () => {
    fx.list.mockImplementation(async (projectId: string | null) => projectId === "proj" ? [approval({ reason: "stall" })] : []);
    fx.decide.mockRejectedValue(new Error("socket hang up"));
    await render([host(["delegation-continuation-approval-v1", "delegation-continuation-stall-v1"])]);
    await click(btn("deny")!);
    await type("superseded");
    await click(btn("denyConfirm")!);
    expect(el.querySelector("[data-continuation-deny]")).not.toBeNull();
    expect(btn("check")).not.toBeNull();
    expect(el.textContent).toContain(en["delegation.cont.allowUnknown"]);
    expect(btn("denyConfirm")!.getAttribute("data-disabled-reason")).toBe(en["delegation.cont.checkFirst"]);
    await click(btn("denyConfirm")!);
    expect(fx.decide).toHaveBeenCalledTimes(1);
  });

  it("P2-2: a disconnected host's card says why and sends nothing", async () => {
    await act(async () => root.render(h(ContinuationInbox, { hosts: [host()], cardHost: () => ({ look: null, mark: false, stale: true }), onCount: () => {} })));
    await flush();
    for (const name of ["approve", "deny"]) {
      expect(btn(name)!.getAttribute("data-disabled-reason")).toBe(en["approvals.staleReason" as keyof typeof en] ?? "approvals.staleReason");
      await click(btn(name)!);
    }
    expect(el.querySelector("[data-continuation-deny]")).toBeNull();
    expect(fx.decide).not.toHaveBeenCalled();
  });

  it("P2-3 / P3: the head wraps rather than overlapping and carries the request time", async () => {
    await render();
    const head = el.querySelector("[data-continuation-approval] [data-card-head]")!;
    expect(head.className).toContain("flex-wrap");
    expect(head.textContent).toMatch(/\d|ago|now|刚刚/);
  });
});

describe("ContinuationInbox review 7dc3e66ea", () => {
  it("P1: 核对结果 finds the earlier round's receipt: the next round's card on the same delegation stays and the list is read again", async () => {
    fx.decide.mockRejectedValue(new Error("socket hang up"));
    await render();
    await click(btn("approve")!); // c1: outcome unknown, the delegation fenced
    const actionId = fx.decide.mock.calls[0]![1].actionId as string;
    // The host ran it; the next round asks again with a new approval on the same delegation.
    fx.list.mockImplementation(async (projectId: string | null) => projectId === "proj" ? [approval({ id: "cap-7", revision: 1 })] : []);
    act(() => root.unmount()); root = createRoot(el);
    await render();
    expect(el.querySelector('[data-continuation-approval="cap-7"]')).not.toBeNull();
    const reads = fx.list.mock.calls.length;
    fx.operation.mockResolvedValue({ schema: "cutex.delegation-operation.v1", actionId, status: "found", outcomeUnknown: false, result: { receipt: receipt(actionId) } });
    await click(btn("check")!);
    expect(el.querySelector('[data-continuation-approval="cap-7"]')).not.toBeNull();
    expect(fx.list.mock.calls.length).toBeGreaterThan(reads);
    expect(fx.decide).toHaveBeenCalledTimes(1);
    expect(btn("approve")!.getAttribute("aria-disabled")).not.toBe("true");
    // Review 04e10a217 F3: the receipt is the earlier action's; this card says it is a new request, not 「已确认生效」.
    const note = el.querySelector('[data-continuation-approval="cap-7"] [role=status]')!.textContent;
    expect(note).toBe(en["delegation.cont.confirmedEarlier"]);
    expect(note).not.toBe(en["delegation.cont.confirmed"]);
  });

  it("P4: another host's reset keeps this host's cards and the stop reason being typed", async () => {
    const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
    const other: HostData = { ...host(), hostId: "other", focus: false };
    await render([host(), other]);
    const local = el.querySelector<HTMLElement>('[data-inbox-row="c:local:cap-1"]')!;
    expect(local).not.toBeNull();
    await click(local.querySelector<HTMLButtonElement>("[data-continuation-decision=deny]")!);
    await type("hold on, still checking");
    await act(async () => fireHostReset("other")); await flush();
    expect(el.querySelector('[data-inbox-row="c:local:cap-1"]')).toBe(local);
    expect(el.querySelector("textarea")!.value).toBe("hold on, still checking");
  });
});
