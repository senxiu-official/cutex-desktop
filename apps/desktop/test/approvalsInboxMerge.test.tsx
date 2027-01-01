// @vitest-environment jsdom
// Owner 2026-12-20: after deciding one delegation review on 审批 the whole list emptied, showed 正在读取审批… and came
// back at the top. Now a decision removes its own card, a refresh merges by card (the cards stay, no loading line), a
// read that started before a removal does not bring the card back, the focus moves to the next card, and a delegation
// already closed (an older host leaves its review pending) is not listed.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { HostData } from "../src/renderer/src/lib/hostScope";

const fx = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const events = new Set<(e: { hostId: string; envelope: { cutex?: { method?: string; params?: unknown } } }) => void>();
  const scopes = new Set<(e: { kind: "reset" | "hold" | "confirmed"; host: string }) => void>();
  return { list: vi.fn(), ask: vi.fn(), revision: 0, listeners, events, scopes };
});
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ delegationRoutingApprovals: fx.list, ask: fx.ask }) }));
vi.mock("../src/renderer/src/lib/hostSwitch", async (original) => ({ ...(await original<object>()), captureHostAction: () => () => true }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: (_: string, f: never) => { fx.events.add(f); return () => fx.events.delete(f); } } }));
vi.mock("../src/renderer/src/lib/routingReviews", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (l: () => void) => { fx.listeners.add(l); return () => { fx.listeners.delete(l); }; };
  return {
    ROUTING_REVIEW_FEATURE: "delegation-review-refs",
    useRoutingRevision: () => useSyncExternalStore(subscribe, () => fx.revision),
    onRoutingScope: (f: never) => { fx.scopes.add(f); return () => fx.scopes.delete(f); },
    useRoutingBoundary: () => 0, // what 7dc3e66ea imported: lets the same tests run on it
    refreshRoutingReviews: () => { fx.revision++; for (const l of fx.listeners) l(); },
    retryRoutingReads: () => { fx.revision++; for (const l of fx.listeners) l(); },
  };
});
vi.mock("../src/renderer/src/components/RoutingReview", () => ({
  RoutingDecision: ({ record, blockReason, onDecision }: { record: { id: string }; blockReason: string | null; onDecision(d: string): void }) =>
    h("button", { "data-decide": record.id, "data-block": blockReason ?? "", onClick: () => { if (!blockReason) onDecision("approve"); } }, "approve"),
}));
vi.mock("../src/renderer/src/components/Parties", () => ({ ProjectRef: () => h("span"), Who: () => h("span") }));
vi.mock("../src/renderer/src/modules/approvals/CardHead", () => ({ CardHead: () => h("div"), When: () => h("span") }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: object) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));

let RoutingInbox: typeof import("../src/renderer/src/modules/approvals/RoutingInbox").RoutingInbox;
beforeAll(async () => { ({ RoutingInbox } = await import("../src/renderer/src/modules/approvals/RoutingInbox")); }, 60_000);

const record = (id: string, projectId = "desk") => ({
  id, projectId, state: "pending", revision: 1, requestDigest: "d".repeat(64), createdAt: "2026-12-20T00:00:00Z",
  delegationRef: { hostId: "local", id: `ask-${id}` }, allowedActions: { approve: true, deny: true },
  kind: "routing", requester: null, target: null, requestedTargetCutexSessionId: "t", reason: null,
});
vi.mock("../src/renderer/src/lib/delegationApprovalRead", () => ({ isUpgradeApprovalRead: () => true }));
const host = (projects: { id: string; director?: string }[]): HostData => ({
  hostId: "local", focus: true, daemon: "connected" as never, features: new Set(["delegation-review-refs"]), featuresKnown: true, approvals: [], services: null,
  sidebar: { active: [], retired: [], projects: { projects: projects.map((p) => ({ project_id: p.id, director_cutex_session_id: p.director ?? null, presentation: { display_name: p.id } })) } } as never,
});

let root: Root; let el: HTMLDivElement; let count = -1;
const flush = async () => { for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); }); };
const render = async (hosts: HostData[]) => { await act(async () => root.render(h(RoutingInbox, { hosts, onCount: (n: number) => { count = n; } }))); await flush(); };
const cards = () => [...el.querySelectorAll<HTMLElement>("[data-inbox-row]")].map((c) => c.getAttribute("data-inbox-row"));
const refresh = async () => { await act(async () => { fx.revision++; for (const l of fx.listeners) l(); }); await flush(); };

beforeEach(() => {
  fx.revision = 0; count = -1;
  fx.list.mockReset().mockResolvedValue(["r1", "r2", "r3"].map((id) => record(id)));
  fx.ask.mockReset().mockImplementation(async (id: string) => ({ askId: id, title: id, targetCutexSessionId: "t", closed: null }));
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

it("a refresh keeps the cards on screen (no loading line, no empty list) and merges by card", async () => {
  await render([host([{ id: "desk" }])]);
  expect(cards()).toEqual(["r:local:desk:r1", "r:local:desk:r2", "r:local:desk:r3"]);
  const kept = el.querySelector('[data-inbox-row="r:local:desk:r3"]');
  let release!: (v: unknown) => void;
  fx.list.mockReturnValueOnce(new Promise((r) => { release = r; }));
  await refresh();
  expect(cards()).toHaveLength(3); // still there while the read runs
  expect(el.textContent).not.toContain("delegation.routing.loading");
  await act(async () => release(["r1", "r3"].map((id) => record(id)))); await flush();
  expect(cards()).toEqual(["r:local:desk:r1", "r:local:desk:r3"]);
  expect(el.querySelector('[data-inbox-row="r:local:desk:r3"]')).toBe(kept); // the same card, not a remount
});

it("a decision removes its own card, a read started before it does not bring it back, and the focus goes to the next card", async () => {
  await render([host([{ id: "desk" }])]);
  let release!: (v: unknown) => void;
  fx.list.mockReturnValueOnce(new Promise((r) => { release = r; }));
  await refresh(); // a read in flight, started before the decision
  const button = el.querySelector<HTMLButtonElement>('[data-decide="r2"]')!;
  button.focus();
  await act(async () => button.click()); await flush();
  expect(cards()).toEqual(["r:local:desk:r1", "r:local:desk:r3"]);
  expect(document.activeElement?.getAttribute("data-inbox-row")).toBe("r:local:desk:r3");
  await act(async () => release(["r1", "r2", "r3"].map((id) => record(id)))); await flush();
  expect(cards()).toEqual(["r:local:desk:r1", "r:local:desk:r3"]);
});

it("a closed delegation's review is not listed; the Director's group is counted apart and says so", async () => {
  fx.list.mockImplementation(async (project: string) => (project === "desk" ? [record("r1"), record("r2")] : [record("d1", "led")]));
  fx.ask.mockImplementation(async (id: string) => ({ askId: id, title: id, targetCutexSessionId: "t", closed: id === "ask-r2" ? { outcome: "completed" } : null }));
  await render([host([{ id: "desk" }, { id: "led", director: "eva" }])]);
  expect(cards()).toEqual(["r:local:desk:r1", "r:local:led:d1"]);
  expect(count).toBe(1); // 待处理: the owner's only
  expect(el.querySelector("[data-routing-director-count]")?.textContent).toContain('delegation.routing.forDirectorNote{"n":1}');
});

it("cutex/ask/closed drops that delegation's card at once", async () => {
  await render([host([{ id: "desk" }])]);
  await act(async () => { for (const f of fx.events) f({ hostId: "local", envelope: { cutex: { method: "cutex/ask/closed", params: { askId: "ask-r1" } } } }); });
  expect(cards()).toEqual(["r:local:desk:r2", "r:local:desk:r3"]);
  expect(count).toBe(2);
});

// ---- Review 7dc3e66ea ----
const closeEvent = (askId: string, revision?: number) => act(async () => {
  for (const f of fx.events) f({ hostId: "local", envelope: { cutex: { method: "cutex/ask/closed", params: { askId, ...(revision !== undefined ? { revision } : {}) } } } });
});
const scopeEvent = (kind: "reset" | "hold" | "confirmed", host = "local") => act(async () => { for (const f of fx.scopes) f({ kind, host }); });
const block = (id: string) => el.querySelector(`[data-decide="${id}"]`)?.getAttribute("data-block");

it("P2: a project whose re-read fails keeps its cards marked out of date and not decidable until a read succeeds", async () => {
  await render([host([{ id: "desk" }])]);
  fx.list.mockRejectedValueOnce(new Error("offline"));
  await refresh();
  expect(cards()).toHaveLength(3);
  expect(el.querySelectorAll("[data-inbox-stale]")).toHaveLength(3);
  expect(block("r1")).toBe("approvals.listStaleReason"); // said on hover; the click sends nothing
  await refresh();
  expect(el.querySelectorAll("[data-inbox-stale]")).toHaveLength(0);
  expect(block("r1")).toBe("");
});

it("P2: rights being re-read hold the host's cards; a read before the rights are confirmed does not enable them", async () => {
  await render([host([{ id: "desk" }])]);
  await scopeEvent("hold");
  expect(block("r2")).toBe("approvals.listStaleReason");
  await refresh(); // the list reads fine, the rights are not read yet
  expect(block("r2")).toBe("approvals.listStaleReason");
  await scopeEvent("confirmed");
  await refresh();
  expect(block("r2")).toBe("");
});

it("P2: cards of a project that left the scope are dropped, not kept to come back when its read fails", async () => {
  await render([host([{ id: "desk" }])]);
  fx.list.mockImplementation((project: string) => (project === "desk" ? Promise.reject(new Error("offline")) : new Promise(() => {})));
  await render([host([{ id: "other" }])]); // its read still waiting
  await render([host([{ id: "desk" }])]); // back; this read fails
  expect(cards()).toEqual([]);
  expect(el.textContent).toContain("delegation.routing.unavailable");
});

it("P3: a close announced before a read finishes keeps that card out; a failed record read does not bring it back", async () => {
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  fx.ask.mockImplementation(async (id: string) => { await held; return { askId: id, title: id, targetCutexSessionId: "t", closed: null, revision: 3 }; });
  await act(async () => root.render(h(RoutingInbox, { hosts: [host([{ id: "desk" }])], onCount: (n: number) => { count = n; } })));
  await closeEvent("ask-r1", 5);
  await act(async () => release()); await flush();
  expect(cards()).toEqual(["r:local:desk:r2", "r:local:desk:r3"]);
  fx.ask.mockRejectedValue(new Error("offline"));
  await refresh();
  expect(cards()).toEqual(["r:local:desk:r2", "r:local:desk:r3"]);
});

it("P3: an older close event does not hide a delegation read open at a newer revision", async () => {
  fx.ask.mockImplementation(async (id: string) => ({ askId: id, title: id, targetCutexSessionId: "t", closed: null, revision: 8 }));
  await render([host([{ id: "desk" }])]);
  await closeEvent("ask-r1", 2);
  expect(cards()).toEqual(["r:local:desk:r1", "r:local:desk:r2", "r:local:desk:r3"]);
  await closeEvent("ask-r1", 9);
  expect(cards()).toEqual(["r:local:desk:r2", "r:local:desk:r3"]);
});
