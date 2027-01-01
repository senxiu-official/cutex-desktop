// @vitest-environment jsdom
// Review 04e10a217 B1 / F1: a real host announces changed rights only as main's `accessChanged` bridge event (the stream's
// last frame cutex/access/changed becomes a resync, never a hostEvent). Its cards must stay shown but not decidable until
// its rights are read again; 重试 reads the rights again too, so a failed rights read does not hold the cards for good.
// Real lib/routingReviews and lib/hostAccess; only the bridge, the host API and the app store are stand-ins.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { ContinuationApprovalRead } from "../src/shared/delegationUpgradePreview";
import type { HostData } from "../src/renderer/src/lib/hostScope";
import { en } from "../src/renderer/src/i18n/en";

const fx = vi.hoisted(() => ({
  handlers: new Map<string, Set<(e: unknown) => void>>(),
  list: vi.fn(), ask: vi.fn(), capabilities: vi.fn(),
}));
vi.mock("../src/renderer/src/bridge", () => ({
  bridge: { on: (name: string, f: (e: unknown) => void) => { const set = fx.handlers.get(name) ?? new Set(); set.add(f); fx.handlers.set(name, set); return () => set.delete(f); } },
  api: {}, apiFor: () => ({}),
}));
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({ delegationContinuationApprovals: fx.list, ask: fx.ask, capabilities: fx.capabilities, delegationContinuationDecision: vi.fn(), delegationUpgradeOperation: vi.fn() }),
}));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ delegationApi: () => ({}), refreshDelegation: async () => {} }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign(() => null, { getState: () => ({ hosts: { active: "local" } }) }), featuresOf: () => new Set() }));
vi.mock("../src/renderer/src/components/Parties", () => ({ ProjectRef: () => h("span"), Who: () => h("span") }));
vi.mock("../src/renderer/src/modules/approvals/CardHead", () => ({ CardHead: () => h("div"), When: () => h("span") }));
vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: keyof typeof en, params: Record<string, string | number> = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, n: string) => String(params[n] ?? ""));
  return { useI18n: () => ({ t, locale: "en" }), translate: t };
});

let ContinuationInbox: typeof import("../src/renderer/src/modules/approvals/ContinuationInbox").ContinuationInbox;
beforeAll(async () => { ({ ContinuationInbox } = await import("../src/renderer/src/modules/approvals/ContinuationInbox")); }, 60_000);

const approval: ContinuationApprovalRead = {
  id: "cap-1", delegationId: "ask-1", projectId: "proj", revision: 2, digest: "c".repeat(64), authorityEpoch: 5, reason: "rounds",
  requestedAt: "2026-12-20T00:00:00Z", briefPreview: "b", progressPreview: null, allowedActions: { approve: true, deny: true },
} as ContinuationApprovalRead;
const host: HostData = {
  hostId: "local", focus: true, daemon: "connected" as never, features: new Set(["delegation-continuation-approval-v1"]), featuresKnown: true, approvals: [], services: null,
  sidebar: { active: [], retired: [], projects: { projects: [{ project_id: "proj", presentation: { display_name: "Desktop" } }] } } as never,
};
const emit = (name: string, e: unknown) => act(async () => { for (const f of fx.handlers.get(name) ?? []) f(e); });
const flush = async () => { for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); }); };
let root: Root; let el: HTMLDivElement;
const approve = () => el.querySelector<HTMLButtonElement>("[data-continuation-decision=approve]")!;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fx.list.mockReset().mockImplementation(async (p: string | null) => (p === "proj" ? [approval] : []));
  fx.ask.mockReset().mockImplementation(async (id: string) => ({ askId: id, title: id, targetCutexSessionId: "kai", closed: null, revision: 1 }));
  fx.capabilities.mockReset().mockResolvedValue({});
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

it("B1: accessChanged alone holds the host's cards (shown, not decidable, the reason on hover) until its rights are read again", async () => {
  await act(async () => root.render(h(ContinuationInbox, { hosts: [host], onCount: () => {} }))); await flush();
  expect(approve().getAttribute("aria-disabled")).not.toBe("true");
  await emit("accessChanged", { hostId: "local", epoch: 1, changedAt: null }); await flush();
  expect(el.querySelector("[data-inbox-stale]")).not.toBeNull();
  expect(approve().getAttribute("data-disabled-reason")).toBe(en["approvals.listStaleReason"]);
});

it("F1: 重试 after a failed rights read reads the rights again, and the cards come back once that and the list succeed", async () => {
  await act(async () => root.render(h(ContinuationInbox, { hosts: [host], onCount: () => {} }))); await flush();
  await emit("accessChanged", { hostId: "local", epoch: 1, changedAt: null }); await flush();
  // The store's own rights read failed (nothing noted); the list reads fine but the cards stay held.
  expect(approve().getAttribute("data-disabled-reason")).toBe(en["approvals.listStaleReason"]);
  const retry = [...el.querySelectorAll("button")].find((b) => b.textContent === en["image.retry"])!;
  await act(async () => retry.click()); await flush();
  expect(fx.capabilities).toHaveBeenCalled();
  expect(el.querySelector("[data-inbox-stale]")).toBeNull();
  expect(approve().getAttribute("data-disabled-reason")).toBeNull();
});
