// @vitest-environment jsdom
// Owner 2026-12-05: a routing review a project's Director decides is information for the owner, not a to-do —
// grey 「等 Director 处理」, not in the bell / 需要你; a decided review says the decision and who made it; the
// requester's brief reads as theirs. Decided from the records' fields (lib/approvalTier), never their text.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSummary } from "../src/shared/ipc";
import type { UpgradeApprovalRead } from "../src/shared/delegationUpgradePreview";

const env = vi.hoisted(() => ({ record: null as unknown, directorOf: "eva" as string | null, enabled: [] as boolean[] }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "h" }));
vi.mock("../src/renderer/src/lib/userLayoutToggle", () => ({ useUserLayoutToggle: () => (f: () => void) => f() }));
vi.mock("../src/renderer/src/lib/delegationOpen", () => ({ openDelegationDetail: () => {} }));
vi.mock("../src/renderer/src/components/RoutingReview", () => ({ RoutingDecision: () => h("div", { "data-decision": "" }) }));
vi.mock("../src/renderer/src/lib/viewHost", () => ({ viewRow: (_s: unknown, _h: string, id: string) => ({ eva: { displayName: "Eva" }, lead: { displayName: "Lead" }, mika: { displayName: "Mika" } } as Record<string, { displayName: string }>)[id] }));
vi.mock("../src/renderer/src/lib/routingReviews", () => ({
  ROUTING_REVIEW_FEATURE: "delegation-review-refs",
  useRoutingReview: (_h: string, _r: unknown, enabled: boolean) => (env.enabled.push(enabled), { record: env.record, error: false }),
}));
vi.mock("../src/renderer/src/store", () => {
  const state = { openPage: () => {} };
  return {
    useApp: (sel: (s: unknown) => unknown) => sel(state),
    featuresOf: () => new Set(["delegation-review-refs"]),
    sidebarOf: () => ({ projects: { projects: [{ project_id: "desktop", director_cutex_session_id: env.directorOf }] } }),
  };
});

const { directorHandlesReview, directorProjects, routingForDirector } = await import("../src/renderer/src/lib/approvalTier");
const { needsYouByAgent } = await import("../src/renderer/src/lib/agentAttention");
const { needItems } = await import("../src/renderer/src/lib/needItems");
const { RoutingApprovalAlarm, routingAlarmLook } = await import("../src/renderer/src/components/RoutingApprovalAlarm");

const DIRECTORS = directorProjects({ projects: { projects: [{ project_id: "desktop", director_cutex_session_id: "eva" }, { project_id: "solo", director_cutex_session_id: null }] } as never });
const routing = (projectId: string | null = "desktop") => ({ kind: "routing" as const, approvalId: "ra-1", projectId });
const ask = (over: Partial<AskSummary> = {}): AskSummary =>
  ({ askId: "ask-1", title: "t", requester: { kind: "agent", cutexSessionId: "lead" }, target: "mika", execution: "pendingReview", attempts: 1, createdAt: "2026-12-05T00:00:00Z", updatedAt: "2026-12-05T00:00:00Z", revision: 1, projectId: "desktop", reviewRef: routing(), reviewRefs: [routing()], ...over }) as AskSummary;

describe("who a review waits for (lib/approvalTier)", () => {
  it("a project's Director seat comes from the sidebar's projects", () => {
    expect([...DIRECTORS]).toEqual(["desktop"]);
    expect(routingForDirector("desktop", DIRECTORS)).toBe(true);
    expect(routingForDirector("solo", DIRECTORS)).toBe(false);
    expect(routingForDirector("desktop", undefined)).toBe(false);
  });

  it("routing reviews of a project with a Director are the Director's; anything else stays the owner's", () => {
    expect(directorHandlesReview(ask(), DIRECTORS)).toBe(true);
    expect(directorHandlesReview(ask({ reviewRef: routing(null), reviewRefs: [routing(null)] }), DIRECTORS)).toBe(true); // the delegation's project
    expect(directorHandlesReview(ask({ projectId: "solo", reviewRef: routing("solo"), reviewRefs: [] }), DIRECTORS)).toBe(false); // no Director seated
    expect(directorHandlesReview(ask({ reviewRefs: [routing(), { kind: "capability", approvalId: "cap-1", projectId: "desktop" }] }), DIRECTORS)).toBe(false);
    expect(directorHandlesReview(ask({ reviewRef: null, reviewRefs: [] }), DIRECTORS)).toBe(false); // an untyped owner gate
    expect(directorHandlesReview(ask({ execution: "running" }), DIRECTORS)).toBe(false);
    expect(directorHandlesReview(ask(), undefined)).toBe(false); // the seat unknown: the owner's
  });
});

describe("the owner's 需要你 and bell", () => {
  it("leave out a review the Director handles; keep the owner's", () => {
    const delegations = [ask(), ask({ askId: "ask-2", target: "kai", reviewRef: { kind: "capability", approvalId: "cap", projectId: "desktop" }, reviewRefs: [] })];
    const needs = needsYouByAgent({ delegations, directorProjects: DIRECTORS });
    expect(needs.has("mika")).toBe(false);
    expect(needs.get("kai")).toMatchObject({ reasons: ["review"], askIds: ["ask-2"] });
    // Without the seat known, both count.
    expect(needsYouByAgent({ delegations }).has("mika")).toBe(true);
  });

  it("a host's own needs drop the Director's reviews through ownerNeed", () => {
    const row = (id: string) => ({ id, name: id, subtitle: "", status: "idle", isDirector: false, pinned: false, lastActivity: 0, profile: null, color: null, session: { cutexSessionId: id, runtime: { status: "running", activeTurnId: null, activeTurnObservedAt: null } } }) as never;
    const need = (id: string, k: string) => ({ kind: "review", id, title: "", at: null, itemKey: k.repeat(64) });
    const state = { instanceId: "i", personKey: "p", needsYouCount: 2, agents: new Map([
      ["mika", { agentId: "mika", unreadTurns: 0, latest: null, running: null, lastTurnStartedAt: null, needs: [need("ask-1", "1")] }],
      ["kai", { agentId: "kai", unreadTurns: 0, latest: null, running: null, lastTurnStartedAt: null, needs: [need("ask-2", "2")] }],
    ]) } as never;
    const base = { rows: [row("mika"), row("kai")], signals: new Map(), needs: new Map(), markOf: () => undefined, focus: "local", dismissals: {}, stateOf: () => state };
    expect(needItems(base).map((i) => i.chip.id)).toEqual(["mika", "kai"]);
    expect(needItems({ ...base, ownerNeed: (_h, n) => n.id !== "ask-1" }).map((i) => i.chip.id)).toEqual(["kai"]);
  });
});

const record = (over: Partial<UpgradeApprovalRead> = {}) => ({ state: "pending", decidedBy: null, decisionAuthority: null, ...over }) as UpgradeApprovalRead;
const director = { kind: "agent", hostId: "local", sessionId: "eva", name: "sample-lead", redacted: false } as const;
const owner = { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false } as const;

describe("what the routing alarm row says", () => {
  it("decided: the decision and who made it — the Director by name, or you", () => {
    expect(routingAlarmLook(record({ state: "approved", decidedBy: director, decisionAuthority: "director" }), true, "Eva")).toEqual({ key: "alarm.routing.approvedBy", vars: { name: "Eva" }, tone: "approved" });
    expect(routingAlarmLook(record({ state: "denied", decidedBy: director, decisionAuthority: "director" }), true, null)).toEqual({ key: "alarm.routing.deniedBy", vars: { name: "sample-lead" }, tone: "denied" });
    expect(routingAlarmLook(record({ state: "approved", decidedBy: owner, decisionAuthority: "owner" }), true, null).key).toBe("alarm.routing.approvedByYou");
    expect(routingAlarmLook(record({ state: "denied", decidedBy: owner, decisionAuthority: "owner" }), false, null).key).toBe("alarm.routing.deniedByYou");
    // A redacted decider: the decision without a name.
    expect(routingAlarmLook(record({ state: "approved", decidedBy: { kind: "agent", hostId: null, sessionId: null, name: null, redacted: true }, decisionAuthority: "director" }), true, null).key).toBe("delegation.routing.approved");
  });

  it("pending: grey for the Director where one is seated, the owner's otherwise; closed reviews say so", () => {
    expect(routingAlarmLook(record(), true, null)).toEqual({ key: "alarm.routing.forDirector", tone: "director" });
    expect(routingAlarmLook(null, true, null).tone).toBe("director");
    expect(routingAlarmLook(record(), false, null)).toEqual({ key: "alarm.routing.title", tone: "owner" });
    expect(routingAlarmLook(record({ state: "stale" }), true, null).key).toBe("alarm.routing.stale");
    expect(routingAlarmLook(record({ state: "cancelled" }), false, null).key).toBe("alarm.routing.cancelled");
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const alarm = { approvalId: "ra-1", delegationId: "ask-1", projectId: "desktop", revision: 1, briefPreview: "Mirror the wiki. Director assigned it and the owner approved.", requester: { hostId: null, id: "lead" }, target: { hostId: null, id: "mika" }, note: "" };
const render = async () => act(async () => root.render(h(RoutingApprovalAlarm, { alarm })));
const state = () => div.querySelector("[data-routing-alarm-state]")!;
beforeEach(() => { div = document.createElement("div"); document.body.append(div); root = createRoot(div); env.record = null; env.directorOf = "eva"; env.enabled = []; });
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("the routing alarm row", () => {
  it("reads the record while shown, and says who approved it", async () => {
    env.record = record({ state: "approved", decidedBy: director, decisionAuthority: "director" });
    await render();
    expect(env.enabled.every(Boolean)).toBe(true);
    expect(state().textContent).toBe(`alarm.routing.approvedBy${JSON.stringify({ name: "Eva" })}`);
    expect(state().getAttribute("data-routing-alarm-tone")).toBe("approved");
  });

  it("quotes the requester's brief apart from the state: 「…」 on the row, 「X 写道」 and a quote block opened", async () => {
    await render();
    expect(state().getAttribute("data-routing-alarm-tone")).toBe("director");
    const summary = div.querySelector("[data-testid=routing-alarm-summary]")!;
    expect(summary.textContent).toBe(`alarm.routing.quote${JSON.stringify({ text: "Mirror the wiki." })}`);
    expect(summary.getAttribute("title")).toBe(`alarm.routing.wrote${JSON.stringify({ name: "Lead" })}`);
    await act(async () => (div.querySelector("button") as HTMLButtonElement).click());
    const brief = div.querySelector("[data-testid=routing-alarm-brief]")!;
    expect(brief.querySelector("figcaption")!.textContent).toBe(`alarm.routing.wrote${JSON.stringify({ name: "Lead" })}`);
    expect(brief.querySelector("blockquote")!.textContent).toBe(alarm.briefPreview);
    expect(div.querySelector("[data-testid=routing-alarm-detail]")!.textContent).toContain("alarm.routing.explainDirector");
  });

  it("a project without a Director: the owner's, in the strong style", async () => {
    env.directorOf = null;
    await render();
    expect(state().getAttribute("data-routing-alarm-tone")).toBe("owner");
    expect(state().className).toContain("font-medium");
  });
});
