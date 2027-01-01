// @vitest-environment jsdom
// 协作 › 跨主机 (owner 2026-12-16, multi-host study v2 + Astra review): the two lists, old links, and where a refused
// cross-host call points.
import { describe, expect, it } from "vitest";
import { toolErrorReason, toolErrorRoute } from "@cutex-desktop/cutex-client/toolRows";
import { crossHostGroups, type ConnectedHost } from "../src/renderer/src/modules/peers/crossHostModel";
import { movedSettingsRoute, settingsTab } from "../src/renderer/src/lib/settingsNav";
import { refusalTarget } from "../src/renderer/src/lib/crossHostRefusal";
import type { PeerView } from "../src/shared/peers";

const peer = (id: string, label: string): PeerView => ({ id, label, hostId: label, platform: "linux", urls: [], enabled: true, state: "online", policy: {} as PeerView["policy"] });
const host = (hostId: string, instanceId: string | null, owner = true): ConnectedHost => ({ hostId, label: hostId.toUpperCase(), instanceId, owner });

describe("跨主机: 我的主机 and 其他主机", () => {
  it("lists this desktop's other managed hosts as mine, with the target's record of each (by instance id), the rest as others", () => {
    const g = crossHostGroups("eva", "ci-eva", [host("eva", "ci-eva"), host("remote", "ci-remote"), host("secondary", "ci-secondary")], [peer("ci-remote", "remote"), peer("ci-mia", "mia-laptop")]);
    expect(g.mine.map((r) => [r.hostId, r.peer?.id ?? null])).toEqual([["remote", "ci-remote"], ["secondary", null]]);
    expect(g.others.map((p) => p.id)).toEqual(["ci-mia"]);
  });

  it("a host without full control is not mine: its record stays under 其他主机", () => {
    const g = crossHostGroups("eva", "ci-eva", [host("remote", "ci-remote", false)], [peer("ci-remote", "remote")]);
    expect(g.mine).toEqual([]);
    expect(g.others.map((p) => p.id)).toEqual(["ci-remote"]);
  });

  it("the same cutex reached twice, or the target under another entry, is not another host; a renamed record still matches", () => {
    const g = crossHostGroups("eva", "ci-eva", [host("eva-ssh", "ci-eva"), host("remote", "ci-remote"), host("remote-relay", "ci-remote")], [peer("ci-remote", "renamed")]);
    expect(g.mine.map((r) => [r.hostId, r.peer?.label])).toEqual([["remote", "renamed"]]);
    expect(g.others).toEqual([]);
  });
});

describe("old links land on 协作", () => {
  it("the host page's 跨机协作 sub-page and its anchors open 协作 › 跨主机设置", () => {
    expect(movedSettingsRoute("access", { sub: "peers" })).toEqual({ tab: "collab", focus: { sub: "peers" } });
    for (const anchor of ["peers-list", "peers-pair", "peers-settings", "users-peers", "peers.access"]) expect(movedSettingsRoute<{ anchor?: string; sub?: string }>("access", { anchor }).focus?.sub, anchor).toBe("peers");
    expect(movedSettingsRoute("peers", { anchor: "peers-list" })).toEqual({ tab: "collab", focus: { anchor: "peers-list", sub: "peers" } });
  });

  it("the 互联 page id lands on the page's 跨主机 part; the host page itself and its other sub-pages stay", () => {
    expect(movedSettingsRoute("peers", undefined)).toEqual({ tab: "collab", focus: { anchor: "peers.crossHost" } });
    expect(movedSettingsRoute("access", { anchor: "peers-mine" })).toEqual({ tab: "collab", focus: { anchor: "peers-mine", sub: undefined } });
    expect(movedSettingsRoute("access", { sub: "advanced" })).toEqual({ tab: "access", focus: { sub: "advanced" } });
    expect(movedSettingsRoute("access", undefined)).toEqual({ tab: "access", focus: undefined });
    expect(settingsTab({ tab: "access", sub: "advanced" })).toBe("access");
  });
});

describe("a refused cross-host call points where it can be looked into", () => {
  it("by cutex's own code and the wake's reason", () => {
    expect(toolErrorRoute("wake_not_allowed", "policy", true)).toBe("receiverPolicy");
    expect(toolErrorRoute("wake_not_allowed", "review", true)).toBe("wakeNeedsReview");
    // agent_disabled or no reason: nothing in the cross-host settings would change it.
    expect(toolErrorRoute("wake_not_allowed", "agent_disabled", true)).toBeNull();
    expect(toolErrorRoute("wake_not_allowed", null, true)).toBeNull();
    expect(toolErrorRoute("peer_asks_disabled", null, true)).toBe("receiverPolicy");
    expect(toolErrorRoute("recipient_outside_boundary", null, true)).toBe("receiverPolicy");
    expect(toolErrorRoute("peer_not_found", null, true)).toBe("senderPeers");
    expect(toolErrorRoute("personal_assistant_request_required", null, false)).toBe("assistantContacts");
  });

  it("not across hosts, or an unknown code: no place (the original text shows)", () => {
    expect(toolErrorRoute("recipient_outside_boundary", null, false)).toBeNull();
    expect(toolErrorRoute("wake_not_allowed", "policy", false)).toBeNull();
    expect(toolErrorRoute("peer_request_failed", null, true)).toBeNull();
    expect(toolErrorRoute("something_new", null, true)).toBeNull();
  });

  it("reads the wake reason from the tool's result", () => {
    expect(toolErrorReason('{"error":{"code":"wake_not_allowed","reason":"review"}}')).toBe("review");
    expect(toolErrorReason("wake_not_allowed: no reason given")).toBeNull();
  });

  it("opens the receiving host's record of the sender when this desktop manages it, else the sender's record of it", () => {
    const sender = { hostId: "eva", instanceId: "ci-eva" };
    expect(refusalTarget(sender, "ci-remote", { hostId: "remote", manageable: true }, true)).toMatchObject({ hostId: "remote", peerId: "ci-eva" });
    expect(refusalTarget(sender, "ci-remote", { hostId: "remote", manageable: false }, true)).toMatchObject({ hostId: "eva", peerId: "ci-remote" });
    expect(refusalTarget(sender, "ci-remote", null, true)).toMatchObject({ hostId: "eva", peerId: "ci-remote" });
    expect(refusalTarget(sender, "ci-remote", { hostId: "remote", manageable: true }, false)).toMatchObject({ hostId: "eva", peerId: "ci-remote" });
    expect(refusalTarget({ hostId: "eva", instanceId: null }, null, null, true)).toMatchObject({ hostId: "eva", peerId: null });
  });
});
