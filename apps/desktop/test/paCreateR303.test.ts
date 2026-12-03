// r303 personal-assistant creation (frozen 7d421f24): create-options `defaultProjectRole`; the 201 reply's
// `approvalRules: {revision, rules}` seeds the host's rules snapshot (so its 权限 shows them at once), null (202, not
// bound) reads them again; 409 approval_rules_full keeps the action id for the same retry.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApprovalRule, ApprovalRulesView } from "../src/shared/ipc";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});

import { readPaCreateOptions, readPaView } from "../src/shared/personalAssistants";
import { cachedApprovalRules, rememberApprovalRules, seedApprovalRules, watchApprovalRules } from "../src/renderer/src/lib/rulesSnapshot";
import { keepsActionId } from "../src/renderer/src/lib/personalAssistants";

const rule = (ruleId: string, kind = "browser_open"): ApprovalRule => ({ ruleId, revision: 1, enabled: true, subject: { type: "agent", cutexSessionId: "pa-s" }, projectId: null, kinds: [kind as never], constraints: {}, expiry: { mode: "revoked" }, highRiskKindsExplicit: [], createdAt: "", updatedAt: "", createdBy: "paCreationDefault", lastMatchedAt: null, expired: false });
const snapshot = (revision: number, rules: ApprovalRule[]): ApprovalRulesView => ({ contractVersion: 1, hostId: "h", revision, catalog: [], rules });
const assistant = { id: "pa-1", revision: 1, enabled: true, sessionId: "pa-s", coordinationProjectId: null, grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "a", profile: "p", homeInstanceId: "i", projectIds: [] } };

describe("reading r303 fields", () => {
  it("create-options defaultProjectRole; absent on older hosts", () => {
    const base = { homeInstanceId: "i", profiles: [], capabilities: {}, observedAt: "x", hostTimezone: null };
    expect(readPaCreateOptions({ ...base, defaultProjectRole: "confirmForYou" }).defaultProjectRole).toBe("confirmForYou");
    expect(readPaCreateOptions(base)).not.toHaveProperty("defaultProjectRole");
  });

  it("the create reply's approvalRules: kept when well formed, null when null or malformed, absent when absent", () => {
    expect(readPaView({ assistant, approvalRules: { revision: 7, rules: [rule("r1")] } }).approvalRules).toEqual({ revision: 7, rules: [rule("r1")] });
    expect(readPaView({ assistant, approvalRules: null }).approvalRules).toBeNull();
    expect(readPaView({ assistant, approvalRules: { revision: "7", rules: [] } }).approvalRules).toBeNull();
    expect(readPaView({ assistant })).not.toHaveProperty("approvalRules");
  });
});

describe("seeding the rules snapshot", () => {
  beforeEach(() => seedApprovalRules("h", null));

  it("merges the created rules into a snapshot at the reply's revision and tells its views", () => {
    rememberApprovalRules("h", snapshot(5, [rule("old")]));
    const seen = vi.fn();
    const stop = watchApprovalRules("h", seen);
    seedApprovalRules("h", { revision: 6, rules: [rule("r1"), rule("r2", "ask_delivery")] });
    expect(cachedApprovalRules("h")).toMatchObject({ revision: 6, rules: [{ ruleId: "old" }, { ruleId: "r1" }, { ruleId: "r2" }] });
    expect(seen).toHaveBeenCalledWith("rules");
    stop();
  });

  it("no snapshot, a newer snapshot, or null (202): the snapshot is dropped so its views read again", () => {
    seedApprovalRules("h", { revision: 6, rules: [rule("r1")] });
    expect(cachedApprovalRules("h")).toBeNull();
    rememberApprovalRules("h", snapshot(9, []));
    seedApprovalRules("h", { revision: 6, rules: [rule("r1")] });
    expect(cachedApprovalRules("h")).toBeNull();
    rememberApprovalRules("h", snapshot(5, []));
    seedApprovalRules("h", null);
    expect(cachedApprovalRules("h")).toBeNull();
  });
});

describe("action ids", () => {
  it("409 approval_rules_full keeps the action id", () => {
    expect(keepsActionId(new Error("approval_rules_full: the rule store is full"))).toBe(true);
    expect(keepsActionId(new Error("forbidden: no"))).toBe(false);
  });
});
