import { describe, expect, it } from "vitest";
import { agentNotifySwitch, individuallySetAgents, isAgentBusy, retryWhileAgentBusy, sanitizeOwnerNotifyAgentPatch, validAgentId, type OwnerNotifyAgentView } from "../src/shared/ownerNotifyAgent";

const view = (over: Partial<OwnerNotifyAgentView> = {}): OwnerNotifyAgentView => ({
  cutexSessionId: "mika", revision: 3, active: true, allowed: false, deliveryOverride: null,
  toolAudience: "ownerFacing", includedByAudience: false, toolAllowed: false, toolListRequiresRestart: true, ...over,
});

describe("可以通知你 switch", () => {
  it("global 不开放 wins over everything", () => {
    expect(agentNotifySwitch(view({ toolAudience: "none", includedByAudience: true, allowed: true }))).toEqual({ kind: "audienceNone" });
  });
  it("archived agents can only be removed", () => {
    expect(agentNotifySwitch(view({ active: false, allowed: true }))).toEqual({ kind: "inactive", allowed: true });
  });
  it("an agent the audience admits shows on and locked", () => {
    expect(agentNotifySwitch(view({ includedByAudience: true, toolAudience: "directors" }))).toEqual({ kind: "byAudience", audience: "directors" });
  });
  it("otherwise the owner's grant", () => {
    expect(agentNotifySwitch(view())).toEqual({ kind: "grant", allowed: false });
    expect(agentNotifySwitch(view({ allowed: true }))).toEqual({ kind: "grant", allowed: true });
  });
});

describe("per-agent patch check (main)", () => {
  it("keeps the revision and the two fields", () => {
    expect(sanitizeOwnerNotifyAgentPatch({ expectedRevision: 4, allowed: true })).toEqual({ expectedRevision: 4, allowed: true });
    expect(sanitizeOwnerNotifyAgentPatch({ expectedRevision: 0, deliveryOverride: null })).toEqual({ expectedRevision: 0, deliveryOverride: null });
  });
  it("refuses unknown fields, bad values and empty patches", () => {
    expect(() => sanitizeOwnerNotifyAgentPatch({ expectedRevision: 1, allowed: true, toolAudience: "everyone" })).toThrow();
    expect(() => sanitizeOwnerNotifyAgentPatch({ allowed: true })).toThrow();
    expect(() => sanitizeOwnerNotifyAgentPatch({ expectedRevision: -1, allowed: true })).toThrow();
    expect(() => sanitizeOwnerNotifyAgentPatch({ expectedRevision: 1, allowed: "yes" })).toThrow();
    expect(() => sanitizeOwnerNotifyAgentPatch({ expectedRevision: 1, deliveryOverride: "loud" })).toThrow();
    expect(() => sanitizeOwnerNotifyAgentPatch({ expectedRevision: 1 })).toThrow();
  });
  it("agent ids", () => {
    expect(validAgentId("cutex.abc-1:2_x")).toBe(true);
    expect(validAgentId("../x")).toBe(false);
    expect(validAgentId("")).toBe(false);
  });
});

it("individually set agents: grants and overrides, once each", () => {
  expect(individuallySetAgents({ allowedAgents: ["mika", "kai"], agentOverrides: { mika: "force", scratch: "mute" } })).toEqual(["mika", "kai", "scratch"]);
  expect(individuallySetAgents({})).toEqual([]);
});

describe("agent_busy retry", () => {
  const busy = () => new Error("409 agent_busy: the agent is changing state; retry shortly");
  it("retries while busy, then returns", async () => {
    let calls = 0;
    const waits: number[] = [];
    const out = await retryWhileAgentBusy(async () => { if (++calls < 3) throw busy(); return "ok"; }, [1, 2, 3], async (ms) => { waits.push(ms); });
    expect(out).toBe("ok");
    expect(waits).toEqual([1, 2]);
  });
  it("throws the busy error after the last wait", async () => {
    let calls = 0;
    await expect(retryWhileAgentBusy(async () => { calls++; throw busy(); }, [1, 2], async () => {})).rejects.toThrow(/agent_busy/);
    expect(calls).toBe(3);
  });
  it("does not retry other errors (stale_revision)", async () => {
    let calls = 0;
    await expect(retryWhileAgentBusy(async () => { calls++; throw new Error("409 stale_revision"); }, [1], async () => {})).rejects.toThrow(/stale_revision/);
    expect(calls).toBe(1);
    expect(isAgentBusy(busy())).toBe(true);
    expect(isAgentBusy("agent_busyness")).toBe(false);
  });
});
