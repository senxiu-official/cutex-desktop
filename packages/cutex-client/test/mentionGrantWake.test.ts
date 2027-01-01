// Rush R4: the split wake right in the client wire checks and draft rules (cutex-client mentions).
import { describe, expect, it } from "vitest";
import {
  asGrant, asGrantPreview, asMentionGrantError, chipAdds, chipBlocksSend, draftIntents, MENTION_GRANT_ERROR_CODES, newChipGrant, normalizeRights,
  paRequestRoute, quietMessageUnsupportedReason, rightsOf, wakeApplies, wakeOf, wakeUnsupportedReason, type ChipGrant, type GrantResource,
} from "../src/mentions";

const agent: GrantResource = { kind: "agent", agent: { hostId: "h", sessionId: "target" } };
const recipient = { hostId: "h", sessionId: "me" };
const grant = {
  grantId: "g", parentId: null, depth: 0, revision: 1, recipient, resource: agent, issuer: { kind: "owner", hostId: "h" },
  createdAt: "2026-12-26T00:00:00Z", expiresAt: null, revokedAt: null, originMessageId: "m", state: "active",
  sync: "confirmed", childCount: 0,
};

describe("wake right", () => {
  it("is never on by default and rides only on message or delegate", () => {
    expect(newChipGrant(agent).level).toBe("view");
    expect(newChipGrant(agent).wake).toBeUndefined();
    expect(rightsOf("message", "agent")).toEqual(["see", "message"]);
    expect(rightsOf("message", "agent", true)).toEqual(["see", "message", "wake"]);
    expect(rightsOf("delegate", "agent", true)).toEqual(["see", "message", "delegate", "wake"]);
    expect(rightsOf("view", "agent", true)).toEqual(["see"]);
    expect(rightsOf("view", "artifact", true)).toEqual(["read"]);
    expect(wakeApplies("view", "agent")).toBe(false);
    expect(wakeOf(["see", "message", "wake"])).toBe(true);
  });

  it("normalizes like the host", () => {
    expect(normalizeRights("agent", ["wake", "message", "see"])).toEqual(["see", "message", "wake"]);
    expect(normalizeRights("agent", ["see", "delegate", "wake"])).toEqual(["see", "delegate", "wake"]);
    expect(normalizeRights("agent", ["see", "wake"])).toBeNull();
    expect(normalizeRights("artifact", ["read", "wake"])).toBeNull();
  });

  it("reads R4 grant views and older ones", () => {
    const old = asGrant({ ...grant, rights: ["see", "message"] });
    expect(old?.rights).toEqual(["see", "message"]);
    expect(old?.wakeScope).toBeUndefined();
    const split = asGrant({ ...grant, rights: ["see", "message"], grantedRights: ["see", "message", "wake"],
      effectiveRights: ["see", "message", "wake"], wakeScope: "launch", legacyContact: false });
    expect(split?.rights).toEqual(["see", "message", "wake"]);
    expect(split?.wakeScope).toBe("launch");
    expect(split?.legacyContact).toBe(false);
    const legacy = asGrant({ ...grant, rights: ["see", "message"], grantedRights: ["see", "message"], wakeScope: "runningOnly", legacyContact: true });
    expect(legacy?.rights).toEqual(["see", "message"]);
    expect(legacy?.wakeScope).toBe("runningOnly");
  });

  it("folds allowedWake / existingWake back and keeps the reason an older peer cannot take wake", () => {
    const base = { recipient, resource: agent, label: "t", state: "ready", existingRights: ["see"], allowedRights: ["see", "message"] };
    expect(asGrantPreview(base)?.allowedRights).toEqual(["see", "message"]);
    const preview = asGrantPreview({ ...base, allowedWake: true, existingWake: false });
    expect(preview?.allowedRights).toEqual(["see", "message", "wake"]);
    expect(preview?.existingRights).toEqual(["see"]);
    const older = asGrantPreview({ ...base, allowedWake: false,
      unsupportedRights: [{ right: "wake", reason: "wakeUnsupported", requiredFeature: "mention-grants.wake.v1", peerHostId: "ci-peer" }] });
    expect(older?.unsupportedRights?.[0]).toEqual({ right: "wake", reason: "wakeUnsupported", requiredFeature: "mention-grants.wake.v1", peerHostId: "ci-peer" });
    expect(MENTION_GRANT_ERROR_CODES).toContain("wakeUnsupported");
  });

  it("blocks a wake chip the host does not allow and sends wake only when chosen", () => {
    const ready = (allowed: ("see" | "message" | "wake")[]): ChipGrant["check"] => ({ state: "ready", existing: ["see"], allowed });
    const chip: ChipGrant = { ...newChipGrant(agent), level: "message", wake: true, check: ready(["see", "message"]) };
    expect(chipBlocksSend(chip)).toBe(true);
    expect(wakeUnsupportedReason(chip)).toBe("wakeUnsupported");
    const allowed = { ...chip, check: ready(["see", "message", "wake"]) };
    expect(chipBlocksSend(allowed)).toBe(false);
    expect(wakeUnsupportedReason(allowed)).toBeNull();
    // Already holding wake, or an artifact: nothing to explain.
    expect(wakeUnsupportedReason({ ...chip, check: { state: "ready", existing: ["see", "wake"], allowed: ["see"] } })).toBeNull();
    const artifact: GrantResource = { kind: "artifact", hostId: "h", artifactId: `af-${"0".repeat(32)}`, version: 1 };
    expect(wakeUnsupportedReason({ resource: artifact, check: { state: "ready", existing: [], allowed: ["read"] } })).toBeNull();
    // An older resource host: 可留言 cannot be kept quiet there.
    const older = { ...chip, wake: false, check: { state: "ready" as const, existing: ["see" as const], allowed: ["see" as const], unsupportedMessage: "quietMessageUnsupported" } };
    expect(chipBlocksSend(older)).toBe(true);
    expect(quietMessageUnsupportedReason(older)).toBe("quietMessageUnsupported");
    expect(MENTION_GRANT_ERROR_CODES).toContain("quietMessageUnsupported");
    // A PA: 请求 is routed to its own authorization, never a delegate grant.
    const route = asGrantPreview({ recipient, resource: agent, label: "pa", state: "ready", existingRights: ["see"], allowedRights: ["see", "message"],
      allowedWake: true, requestRoute: { kind: "personalAssistantRequest" } })!.requestRoute!;
    expect(route.toolKind).toBe("request");
    const pa: ChipGrant = { ...newChipGrant(agent), level: "delegate", check: { state: "ready", existing: ["see"], allowed: ["see", "message", "wake"], requestRoute: route } };
    expect(paRequestRoute(pa)).toEqual(route);
    expect(chipBlocksSend(pa)).toBe(true);
    expect(paRequestRoute({ ...pa, level: "message" })).toBeNull();
    expect(route.condition).toBe("remoteDirectorAfterContact");
    // A remote PA: the recipient's host cannot tell; the PA host's refusal names the route.
    const refused = asMentionGrantError({ code: "assistantRequestRoute", retryable: false, requestRoute: { kind: "personalAssistantRequest" } })!;
    expect(MENTION_GRANT_ERROR_CODES).toContain("assistantRequestRoute");
    const remote: ChipGrant = { ...newChipGrant(agent), level: "delegate", check: { state: "ready", existing: ["see"], allowed: ["see", "message", "delegate"] },
      failure: { code: refused.code, retryable: false, requestRoute: refused.requestRoute! } };
    expect(paRequestRoute(remote)?.toolKind).toBe("request");
    expect(paRequestRoute({ ...remote, failure: null })).toBeNull();
    const cited = new Set([allowed.key]);
    expect(draftIntents({ [allowed.key]: allowed }, cited, recipient)[0]?.rights).toEqual(["see", "message", "wake"]);
    const quiet = { ...allowed, wake: false };
    expect(draftIntents({ [quiet.key]: quiet }, cited, recipient)[0]?.rights).toEqual(["see", "message"]);
    // Already reaching it with message but not wake: adding wake still adds access.
    expect(chipAdds({ ...allowed, check: { state: "ready", existing: ["see", "message"], allowed: ["see", "message", "wake"] } })).toBe(true);
  });
});
