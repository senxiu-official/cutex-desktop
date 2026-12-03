// r303 personal-assistant default approval rules (owner 2026-11-29): create-options `approvalRules` is read strictly,
// the create body carries only known kinds with booleans, and the form sends only the kinds the owner flipped.
import { describe, expect, it } from "vitest";
import { paCreateBody, readPaCreateOptions } from "../src/shared/personalAssistants";
import { changedRules } from "../src/renderer/src/modules/personal-assistants/defaultRules";

const base = { homeInstanceId: "i", profiles: [], capabilities: {}, observedAt: "2026-11-29T00:00:00Z", hostTimezone: null };
const defaults = { browser_open: true, ask_delivery: true, managed_service: true, service_lifetime: true, workflow_run: false, browser_claim: false, static_root: false };
const options = { defaults, expiry: { mode: "revoked" }, onlyCurrentProject: false, includeHighRiskVariants: false };
const config = { name: "a", profile: "p", homeInstanceId: "i", projectIds: [] };

describe("create-options approvalRules", () => {
  it("absent on older hosts; read with unknown kinds dropped and missing ones off", () => {
    expect(readPaCreateOptions(base)).not.toHaveProperty("approvalRules");
    const read = readPaCreateOptions({ ...base, approvalRules: { ...options, defaults: { browser_open: true, future_kind: true } } });
    expect(read.approvalRules!.defaults).toEqual({ ...Object.fromEntries(Object.keys(defaults).map((k) => [k, false])), browser_open: true });
    expect(() => readPaCreateOptions({ ...base, approvalRules: { defaults } })).toThrow();
  });
});

describe("create body", () => {
  it("keeps approvalRules of the seven kinds only, booleans only", () => {
    expect(paCreateBody({ actionId: "x", config, approvalRules: { browser_open: false } })).toMatchObject({ approvalRules: { browser_open: false } });
    expect(paCreateBody({ actionId: "x", config })).not.toHaveProperty("approvalRules");
    expect(() => paCreateBody({ actionId: "x", config, approvalRules: { agent_profile: true } as never })).toThrow("invalid approval rules");
    expect(() => paCreateBody({ actionId: "x", config, approvalRules: { browser_open: "yes" } as never })).toThrow("invalid approval rules");
  });

  it("changedRules: only what differs from the host's defaults; none = undefined", () => {
    expect(changedRules(options, { ...defaults })).toBeUndefined();
    expect(changedRules(options, { ...defaults, static_root: true, ask_delivery: false })).toEqual({ ask_delivery: false, static_root: true });
    expect(changedRules(undefined, { ...defaults, static_root: true })).toBeUndefined();
  });
});
