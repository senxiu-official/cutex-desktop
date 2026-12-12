// An agent's browser open never fails for an everyday count (owner 2026-12-10 「又在莫名其妙的限制我」, delegation-a3bd5c):
// past `sideKeepMounted` the window lets go of an idle agent lease instead (lib/sideKeep trimPlan, modules/browser/leaseTrim),
// a burst of opens is no refusal (MAX_PENDING_AGENT_OPENS), and one-time identities roll over (browserIdentitiesR308).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SideInstance } from "../src/renderer/src/lib/sideLayout";
import type { BrowserTabView } from "../src/shared/browser";
import { MAX_PENDING_AGENT_OPENS } from "../src/shared/browser";

const app = vi.hoisted(() => ({ hosts: { active: "local", hosts: [{ id: "local", conn: { epoch: "e1" } }] } }));
const prefs = vi.hoisted(() => ({ sideKeepHidden: 4, sideKeepMounted: 2 as unknown }));
const turns = vi.hoisted(() => new Map<string, string | null>());
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => app } }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ getUiPrefs: () => prefs }));
vi.mock("../src/renderer/src/lib/quickChatPromote", () => ({ sessionOn: (_host: string, id: string) => ({ runtime: { activeTurnId: turns.get(id) ?? null } }) }));

const keep = await import("../src/renderer/src/lib/sideKeep");
const { trimPlan, holdKey, registerHoldTrim, resetSideHolds, setSideHold, takeTicketHold, useSideKeep, applyHold } = keep;
const { leaseTrimInfo, noteLeaseUse } = await import("../src/renderer/src/modules/browser/leaseTrim");
const { createBrowserAgentOpens } = await import("../src/renderer/src/modules/browser/agentOpen");

const S = "host:local";
const agentInst = (sessionId: string): SideInstance =>
  ({ kind: "browser.tab", binding: { kind: "agent", hostId: "local", sessionId }, key: null, state: null, v: 1, pinned: true, lastActiveAt: 1 }) as unknown as SideInstance;
const ownerInst = (): SideInstance => ({ kind: "browser.tab", binding: { kind: "host", hostId: "local" }, key: null, state: null, v: 1, pinned: true, lastActiveAt: 1 }) as unknown as SideInstance;
const owner = (sessionId: string) => `local\u0000${sessionId}`;

describe("trimPlan (pure)", () => {
  const held = (ids: string[], uncapped: string[] = []) => {
    let holds = {};
    for (const id of ids) holds = applyHold(holds, { scope: S, id, inst: agentInst("a"), keepAlive: "hidden", epoch: "e1", uncapped: uncapped.includes(id) }, true).holds;
    return holds;
  };
  const info = (map: Record<string, { owner: string; inUse?: boolean; lastUsed: number } | null>) => (h: { id: string }) => {
    const v = map[h.id];
    return v ? { owner: v.owner, inUse: !!v.inUse, lastUsed: v.lastUsed } : null;
  };
  it("at the limit nothing goes", () => {
    expect(trimPlan(held(["a", "b"]), 2, holdKey(S, "b"), () => ({ owner: "x", inUse: false, lastUsed: 0 }), null, new Set())).toEqual([]);
  });
  it("the opener's own oldest idle lease goes first, then other agents', oldest first", () => {
    const holds = held(["mine-old", "mine-new", "other-old", "new"]);
    const marks = info({ "mine-old": { owner: owner("me"), lastUsed: 20 }, "mine-new": { owner: owner("me"), lastUsed: 30 }, "other-old": { owner: owner("you"), lastUsed: 1 }, new: { owner: owner("me"), lastUsed: 99 } });
    expect(trimPlan(holds, 3, holdKey(S, "new"), marks, owner("me"), new Set())).toEqual([holdKey(S, "mine-old")]);
    expect(trimPlan(holds, 1, holdKey(S, "new"), marks, owner("me"), new Set())).toEqual([holdKey(S, "mine-old"), holdKey(S, "mine-new"), holdKey(S, "other-old")]);
    expect(trimPlan(holds, 3, holdKey(S, "new"), marks, owner("nobody"), new Set())).toEqual([holdKey(S, "other-old")]);
  });
  it("never: a lease in use, an unmarked hold (the owner's pages, other modules), a 常用 page, an uncapped hold, the new hold itself", () => {
    const holds = held(["busy", "ownerTab", "fav", "media", "new"], ["media"]);
    const marks = info({ busy: { owner: owner("me"), inUse: true, lastUsed: 1 }, ownerTab: null, fav: { owner: owner("me"), lastUsed: 1 }, media: { owner: owner("me"), lastUsed: 1 }, new: { owner: owner("me"), lastUsed: 1 } });
    // Five holds, one uncapped: four count against a limit of 1, and nothing may go.
    expect(trimPlan(holds, 1, holdKey(S, "new"), marks, owner("me"), new Set(["fav"]))).toEqual([]);
  });
});

describe("the window past its limit (store)", () => {
  beforeEach(() => {
    resetSideHolds();
    prefs.sideKeepMounted = 2;
  });
  it("an agent open at a full cap is held and the opener's idle lease is let go", () => {
    expect(setSideHold(S, "old", agentInst("me"), "hidden", true)).toBe(true);
    expect(setSideHold(S, "busy", agentInst("me"), "hidden", true)).toBe(true);
    registerHoldTrim("old", () => ({ owner: owner("me"), inUse: false, lastUsed: 5 }));
    registerHoldTrim("busy", () => ({ owner: owner("me"), inUse: true, lastUsed: 1 }));
    const loc = takeTicketHold(S, "new", agentInst("me"), true);
    expect(loc?.token).toBeTruthy();
    expect(Object.keys(useSideKeep.getState().holds).sort()).toEqual([holdKey(S, "busy"), holdKey(S, "new")].sort());
  });
  it("owner pages and leases in use are never let go: the window goes past its limit instead", () => {
    expect(setSideHold(S, "ownerTab", ownerInst(), "hidden", true)).toBe(true);
    expect(setSideHold(S, "busy", agentInst("me"), "hidden", true)).toBe(true);
    registerHoldTrim("busy", () => ({ owner: owner("me"), inUse: true, lastUsed: 1 }));
    expect(takeTicketHold(S, "new", agentInst("me"), true)).not.toBeNull();
    expect(Object.keys(useSideKeep.getState().holds)).toHaveLength(3);
  });
  it("a mark that throws counts as no mark", () => {
    setSideHold(S, "a", agentInst("x"), "hidden", true);
    setSideHold(S, "b", agentInst("x"), "hidden", true);
    registerHoldTrim("a", () => { throw new Error("gone"); });
    expect(setSideHold(S, "c", agentInst("x"), "hidden", true)).toBe(true);
    expect(Object.keys(useSideKeep.getState().holds)).toHaveLength(3);
  });
  it("unregistering removes the mark", () => {
    setSideHold(S, "a", agentInst("x"), "hidden", true);
    setSideHold(S, "b", agentInst("x"), "hidden", true);
    const off = registerHoldTrim("a", () => ({ owner: owner("x"), inUse: false, lastUsed: 1 }));
    off();
    setSideHold(S, "c", agentInst("x"), "hidden", true);
    expect(Object.keys(useSideKeep.getState().holds)).toHaveLength(3);
  });
});

describe("an agent tab's trim mark (modules/browser/leaseTrim)", () => {
  const view = (over: Partial<BrowserTabView> = {}): Pick<BrowserTabView, "pool" | "lease" | "control"> => ({
    pool: "agent", lease: { leaseId: "L1", sessionId: "s1", agentName: "Eva", state: "active", origin: "agent" }, control: { grantee: "Eva", state: "granted", operating: false }, ...over,
  });
  it("a lease used in the agent's running turn is in use; from an earlier turn it is idle", () => {
    let use = noteLeaseUse({ lease: null, at: 0, turn: null }, "L1", false, "turn-1", 100);
    expect(leaseTrimInfo(view(), false, use, "local", "turn-1")).toEqual({ owner: owner("s1"), inUse: true, lastUsed: 100 });
    expect(leaseTrimInfo(view(), false, use, "local", "turn-2")?.inUse).toBe(false);
    expect(leaseTrimInfo(view(), false, use, "local", null)?.inUse).toBe(false);
    // Operated in turn 2: in use again, last use moves.
    use = noteLeaseUse(use, "L1", true, "turn-2", 200);
    expect(leaseTrimInfo(view(), false, use, "local", "turn-2")).toEqual({ owner: owner("s1"), inUse: true, lastUsed: 200 });
  });
  it("on screen, being operated, or still pending: in use", () => {
    const use = noteLeaseUse({ lease: null, at: 0, turn: null }, "L1", false, null, 1);
    expect(leaseTrimInfo(view(), true, use, "local", null)?.inUse).toBe(true);
    expect(leaseTrimInfo(view({ control: { grantee: "Eva", state: "granted", operating: true } }), false, use, "local", null)?.inUse).toBe(true);
    expect(leaseTrimInfo(view({ lease: { leaseId: "L1", sessionId: "s1", agentName: "Eva", state: "pending", origin: "agent" } }), false, use, "local", null)?.inUse).toBe(true);
  });
  it("owner tabs and tabs without a lease have no mark", () => {
    const use = noteLeaseUse({ lease: null, at: 0, turn: null }, "L1", false, null, 1);
    expect(leaseTrimInfo(view({ pool: "owner" }), false, use, "local", null)).toBeNull();
    expect(leaseTrimInfo(view({ lease: undefined }), false, use, "local", null)).toBeNull();
    expect(leaseTrimInfo(undefined, false, use, "local", null)).toBeNull();
  });
});

describe("a burst of agent opens", () => {
  it(`is no refusal: ${MAX_PENDING_AGENT_OPENS} in flight are accepted, only the protocol bound refuses`, () => {
    let n = 0;
    const side = { openHeld: vi.fn(() => ({ status: "opened" as const, instanceId: `side-${++n}`, pageId: "p", reused: false, hold: { scope: S, instanceId: `side-${n}`, token: `t${n}` } })), releaseHold: vi.fn(() => true), reveal: vi.fn(() => ({ status: "stale" as const })) };
    const refused = vi.fn(async () => {});
    const opens = createBrowserAgentOpens({ side, isSelected: () => false, refused });
    const intent = (i: number) => ({ requestId: `call-${i}`, hostId: "local", epoch: "e1", tabKey: `12345678-1234-4234-8234-${String(i).padStart(12, "0")}`, cutexSessionId: "agent-1", url: "https://example.com/", remainingMs: 1000 });
    for (let i = 0; i < MAX_PENDING_AGENT_OPENS; i++) opens.open(intent(i));
    expect(refused).not.toHaveBeenCalled();
    expect(side.openHeld).toHaveBeenCalledTimes(MAX_PENDING_AGENT_OPENS);
    opens.open(intent(MAX_PENDING_AGENT_OPENS));
    expect(refused).toHaveBeenCalledWith(expect.objectContaining({ requestId: `call-${MAX_PENDING_AGENT_OPENS}` }), "lease_limit");
    opens.dispose();
  });
});
