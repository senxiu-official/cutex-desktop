// 联络 (owner 2026-12-02; contract v1): main's PATCH body check, how a pair's two sides are read from the two homes, the
// Director rows shown, and the timeout choices.
import { describe, expect, it } from "vitest";
import { paCommPatchBody, paCommQuery, type PaCommGrant, type PaCommPage } from "../src/shared/paContacts";
import { directorRows, peerRows, sideOf, suspendReason, ttlChoices, pageKey } from "../src/renderer/src/modules/personal-assistants/contactsModel";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";
import type { PaAssistant } from "../src/shared/personalAssistants";
import { zhCN } from "../src/renderer/src/modules/personal-assistants/i18n";
import { en } from "../src/renderer/src/modules/personal-assistants/i18n.en";

const host = (hostId: string, instanceId: string, features: string[] = ["personal-assistants-communications-v1"], online = true): PaHost =>
  ({ hostId, look: null, label: hostId.toUpperCase(), online, instanceId, supported: true, features: {} as PaHost["features"], featureSet: new Set(features), projects: [], names: new Map([["eva", "Eva"]]) }) as PaHost;
const pa = (id: string, name: string): PaAssistant => ({ id, revision: 1, config: { name, profile: "claude", homeInstanceId: "x", projectIds: [] }, grants: { tier: "observer", operations: [], fullOwner: false }, coordinationProjectId: "c", sessionId: id, enabled: true }) as unknown as PaAssistant;
const out = (from: [string, string], to: [string, string], state: PaCommGrant["state"], ownerMode: "default" | "explicit" = "explicit"): PaCommGrant =>
  ({ id: `${from[1]}->${to[1]}`, direction: "outbound", from: { kind: "assistant", instanceId: from[0], assistantId: from[1] }, to: { kind: "assistant", instanceId: to[0], assistantId: to[1] }, source: "owner", ownerMode, operations: ["note", "request"], state, expiresAt: null, lastUsedAt: null });
const page = (items: PaCommGrant[], revision = 3): PaCommPage => ({ revision, directorReplyPolicy: { ttlDays: 7 }, items, nextCursor: null });

describe("main's checks", () => {
  it("passes exactly the contract's changes", () => {
    expect(paCommPatchBody({ actionId: "a-1", expectedRevision: 2, change: { kind: "setPeer", target: { instanceId: "i", assistantId: "p" }, operations: ["note", "request", "note"], enabled: false, extra: 1 } }))
      .toEqual({ actionId: "a-1", expectedRevision: 2, change: { kind: "setPeer", target: { instanceId: "i", assistantId: "p" }, operations: ["note", "request"], enabled: false } });
    expect(paCommPatchBody({ actionId: "a", expectedRevision: 0, change: { kind: "setDirectorReplyPolicy", ttlDays: null } }).change).toEqual({ kind: "setDirectorReplyPolicy", ttlDays: null });
    expect(paCommPatchBody({ actionId: "a", expectedRevision: 0, change: { kind: "resumeDirectorAutoGrant", grantId: "g" } }).change).toEqual({ kind: "resumeDirectorAutoGrant", grantId: "g" });
    for (const bad of [
      { actionId: "a", expectedRevision: 0, change: { kind: "setDirectorReplyPolicy", ttlDays: 0 } },
      { actionId: "a", expectedRevision: 0, change: { kind: "setDirectorReplyPolicy", ttlDays: 366 } },
      { actionId: "a", expectedRevision: 0, change: { kind: "setPeer", target: { instanceId: "i", assistantId: "../x" }, operations: ["note"], enabled: true } },
      { actionId: "a", expectedRevision: 0, change: { kind: "setPeer", target: { instanceId: "i", assistantId: "p" }, operations: ["admin"], enabled: true } },
      { actionId: "a", expectedRevision: -1, change: { kind: "revoke", grantId: "g" } },
      { actionId: "a", expectedRevision: 0, change: { kind: "grantAll" } },
      null,
    ]) expect(() => paCommPatchBody(bad)).toThrow(/invalid_request/);
    expect(paCommQuery({ cursor: "c", limit: 500, other: 1 }, 30)).toEqual({ cursor: "c", limit: 30 });
    expect(paCommQuery({ mentionWakeCursor: "m2", limit: 50 }, 100)).toEqual({ mentionWakeCursor: "m2", limit: 50 });
    expect(paCommQuery({ mentionWakeCursor: "" }, 100)).toEqual({});
  });
});

describe("pair sides", () => {
  it("reads a row's state; no row is unconfirmed, never allowed", () => {
    const at = { hostId: "a", assistantId: "x", revision: 3 };
    expect(sideOf(page([out(["ia", "x"], ["ia", "y"], "active", "default")]), { instanceId: "ia", assistantId: "y" }, at)).toEqual({ state: "on", byDefault: true, editAt: at });
    expect(sideOf(page([out(["ia", "x"], ["ia", "y"], "revoked")]), { instanceId: "ia", assistantId: "y" }, at).state).toBe("off");
    expect(sideOf(page([]), { instanceId: "ia", assistantId: "y" }, at).state).toBe("unset");
    expect(sideOf(undefined, { instanceId: "ia", assistantId: "y" }, at)).toEqual({ state: "unknown", byDefault: false, editAt: null });
  });

  it("outbound from this assistant's page, inbound from the peer's; another host is marked; a host without the capability needs an upgrade", () => {
    const hosts = [host("a", "ia"), host("b", "ib"), host("c", "ic", [])];
    const self = { hostId: "a", assistant: pa("x", "Life") };
    const others = [self, { hostId: "a", assistant: pa("y", "Research") }, { hostId: "b", assistant: pa("z", "Anbao") }, { hostId: "c", assistant: pa("w", "Old") }];
    const pages = new Map([
      [pageKey("a", "x"), page([out(["ia", "x"], ["ia", "y"], "active", "default"), out(["ia", "x"], ["ib", "z"], "disabled")], 4)],
      [pageKey("b", "z"), page([out(["ib", "z"], ["ia", "x"], "active")], 9)],
    ]);
    const rows = peerRows(self, others, hosts, pages);
    expect(rows.map((r) => [r.name, r.remote, r.outbound.state, r.inbound.state])).toEqual([
      ["Research", false, "on", "unknown"],
      ["Anbao", true, "off", "on"],
      ["Old", true, "upgrade", "upgrade"],
    ]);
    expect(rows[1]!.inbound.editAt).toEqual({ hostId: "b", assistantId: "z", revision: 9 });
    expect(rows[1]!.outbound.editAt).toEqual({ hostId: "a", assistantId: "x", revision: 4 });
  });
});

describe("Directors that may reply", () => {
  it("shows active, suspended and revoked (to restore); hides expired ones", () => {
    const now = Date.parse("2026-12-02T10:00:00Z");
    const dir = (id: string, state: PaCommGrant["state"], expiresAt: string | null, instanceId = "ia"): PaCommGrant =>
      ({ id, direction: "inbound", from: { kind: "director", instanceId, projectId: "p", sessionId: "eva", authorityEpoch: 1 }, to: { kind: "assistant", instanceId: "ia", assistantId: "x" }, source: "autoDirectorReply", operations: ["note", "reply"], state, expiresAt, lastUsedAt: null });
    const rows = directorRows(page([dir("r", "revoked", null), dir("a", "active", "2026-12-05T00:00:00Z"), dir("e", "expired", null), dir("past", "active", "2026-12-01T00:00:00Z"), dir("far", "active", null, "iz")]), "a", [host("a", "ia")], now);
    expect(rows.map((r) => [r.grant.id, r.name, r.remote, r.hostLabel])).toEqual([["a", "Eva", false, "A"], ["far", "eva", true, null], ["r", "Eva", false, "A"]]);
  });
});

describe("timeout", () => {
  it("offers the presets and keeps a saved value outside them", () => {
    expect(ttlChoices(7)).toEqual([1, 7, 30, 90, 365, null]);
    expect(ttlChoices(14)).toEqual([1, 7, 14, 30, 90, 365, null]);
  });
  it("has the words in both languages", () => {
    expect(zhCN["personal-assistants.tab.contacts"]).toBe("联络");
    expect(en["personal-assistants.contacts.ttl.days.one"]).toBe("1 day");
  });
});

// 已暂停 (owner 2026-12-16): cutex r336 shows an owner's active grant as suspended while the sender's home cannot find the
// target in its contact directory (communications.rs `page`); the page says which case this is.
describe("why a side is 已暂停", () => {
  const hosts = [host("a", "ia"), host("b", "ib")];
  const self = { hostId: "a", assistant: pa("x", "Life") };
  const off = { ...pa("y", "Xiaoai"), enabled: false };
  const others = [self, { hostId: "a", assistant: off }, { hostId: "b", assistant: pa("z", "Anbao") }];
  const pages = new Map([
    [pageKey("a", "x"), page([out(["ia", "x"], ["ia", "y"], "suspended"), out(["ia", "x"], ["ib", "z"], "suspended"), out(["ia", "x"], ["ia", "gone"], "suspended")])],
    [pageKey("b", "z"), page([out(["ib", "z"], ["ia", "x"], "suspended")])],
  ]);
  it("a target turned off; another host's assistant not seen from either home (with where to look)", () => {
    const rows = peerRows(self, others, hosts, pages);
    const xiaoai = rows.find((r) => r.assistantId === "y")!;
    expect(xiaoai.outbound.suspended).toEqual({ kind: "targetOff", name: "Xiaoai" });
    const anbao = rows.find((r) => r.assistantId === "z")!;
    // 可以发给它 lives on a (it cannot see b's Anbao); 它可以发来 lives on b (it cannot see a's Life).
    expect(anbao.outbound.suspended).toEqual({ kind: "unseen", name: "Anbao", homeHostId: "a", home: "A", peer: "B", peerInstanceId: "ib" });
    expect(anbao.inbound.suspended).toEqual({ kind: "unseen", name: "Life", homeHostId: "b", home: "B", peer: "A", peerInstanceId: "ia" });
    expect(rows.every((r) => r.outbound.state !== "suspended" || r.outbound.suspended)).toBe(true);
  });
  it("same host as the home and not known here: gone", () => {
    expect(suspendReason("a", { hostId: "a", assistantId: "gone" }, others, hosts, "Old")).toEqual({ kind: "targetGone", name: "Old", home: "A" });
  });
  it("has the words in both languages", () => {
    for (const k of ["suspendedOff", "suspendedGone", "suspendedUnseen", "suspendedUnseenInfo", "openLinks", "openLinksOffline", "openLinksUnsupported"]) {
      expect(zhCN[`personal-assistants.contacts.${k}` as keyof typeof zhCN]).toBeTruthy();
      expect(en[`personal-assistants.contacts.${k}` as keyof typeof en]).toBeTruthy();
    }
  });
});
