// @vitest-environment jsdom
// cutex R6 on the desktop (contract R6-contract-257639547; owner 2026-12-26 「这个UI也得改，我翻了几十层」): the review mode in
// force and its source (effectiveReview, the stored value on an older host); a choice is saved even when it equals the
// mode in force (it becomes the owner's own), other switches never carry review; 协作 › 跨主机 sums up review / wake /
// trust ceiling per host, each part opening its row; a refused wake or a receipt blocker leads to the setting, and an
// older receiver's bare reason=review is not worded as 「每次都审批」.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SidebarSnapshot } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({
  usage: vi.fn(),
  patch: vi.fn(),
  remove: vi.fn(),
  openLinks: vi.fn(),
  picture: vi.fn(),
  sidebar: null as SidebarSnapshot | null,
  t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: (host: string) => ({ agentAvatarPicture: (id: string, version: string) => fx.picture(host, id, version) }), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: fx.t, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/peerLinksNav", async (original) => ({ ...(await original<object>()), openPeerLinks: fx.openLinks }));
vi.mock("../src/renderer/src/lib/targetHost", () => {
  const api = { peerTellUsage: fx.usage, patchPeer: fx.patch, deletePeer: fx.remove, peerAgents: async () => ({ fetchedAt: null, agents: [] }), peerAudit: async () => [] };
  return { useTargetApi: () => api,
  useTargetFeatures: () => new Set(["cross-host-tell-wake"]),
  useTargetHostId: () => "eva",
  useTargetSidebar: () => fx.sidebar ?? { active: [], retired: [], projects: null, hostRows: {} },
  };
});
vi.mock("../src/renderer/src/components/settings/OwnerDevices", () => ({ useOwnerLocalLock: () => ({ locked: false, hint: null }) }));
vi.mock("../src/renderer/src/modules/peers/hooks", () => ({
  usePeerResource: () => ({ value: null, error: null, loading: false, load: () => {} }),
  usePeerWrite: () => async (run: () => Promise<{ ok: boolean; value?: unknown }>) => {
    const r = await run();
    return r.ok ? r.value : null;
  },
  usePeerWrites: () => ({ readOnly: false }),
}));

const { effectiveReviewOf, hasEffectiveReview, PEER_POLICY_DEFAULT } = await import("../src/shared/peers");
const { asCrossHost } = await import("../src/shared/crossHost");
const { blockerRow, refusalBlocker } = await import("../src/renderer/src/lib/crossHostRefusal");
const { pendingPeerFocus } = await import("../src/renderer/src/lib/peerLinksNav");
const { PolicySummary } = await import("../src/renderer/src/modules/peers/PolicySummary");
const { PeerDetail } = await import("../src/renderer/src/modules/peers/PeerDetail");
const { useApp } = await import("../src/renderer/src/store");
const { resetRemotePictures } = await import("../src/renderer/src/lib/agentPictureRemote");
const { CrossHostRefusal } = await import("../src/renderer/src/components/CrossHostRefusal");
const peersZh = (await import("../src/renderer/src/modules/peers/i18n")).zhCN;
const peersEn = (await import("../src/renderer/src/modules/peers/i18n.en")).en;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import type { PeerView } from "../src/shared/peers";
const B = "ci-" + "b".repeat(32);
const peer = (over: Partial<PeerView> = {}): PeerView => ({ id: B, label: "bob", hostId: "BOB", platform: "linux", urls: ["http://100.64.0.2:24270"], enabled: true, state: "online", policy: structuredClone(PEER_POLICY_DEFAULT), policyRevision: 1, ...over });
const initialApp = useApp.getState();

let root: Root;
let node: HTMLDivElement;
beforeEach(() => {
  fx.usage.mockReset().mockResolvedValue(null);
  fx.patch.mockReset();
  fx.remove.mockReset();
  fx.openLinks.mockClear();
  fx.picture.mockReset();
  fx.sidebar = null;
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(() => {
  act(() => root.unmount());
  node.remove();
  useApp.setState({ hosts: initialApp.hosts, sidebar: initialApp.sidebar, byHost: initialApp.byHost });
  resetRemotePictures();
});

it("uses the settings target's avatar and provider in the selected export checklist", async () => {
  const id = "cutex.00000000-0000-4000-8000-000000000701";
  const kept = "cutex.00000000-0000-4000-8000-000000000702";
  const version = "b".repeat(64);
  const dataUrl = "data:image/png;base64,ZXZh";
  const sidebar = (displayName: string, model: string, avatar: object) => ({
    active: [{ cutexSessionId: id, displayName, runtimeDefaults: { model }, avatarMode: "fixed", avatar }],
    retired: [], projects: null, hostRows: {},
  }) as unknown as SidebarSnapshot;
  const local = sidebar("Focus Member", "gpt-5.5", { kind: "emoji", value: "🦊" });
  const target = sidebar("Settings Target Member", "claude-opus-4-6", { kind: "picture", version });
  fx.sidebar = target;
  useApp.setState({
    hosts: { active: "local", hosts: [{ id: "local", label: "Focus" }, { id: "eva", label: "Settings Target" }] },
    sidebar: local,
    byHost: { eva: { sidebar: target } },
  } as never);
  fx.picture.mockImplementation(async (host: string) => host === "eva" ? { dataUrl } : null);
  const p = peer();
  p.policy.inbound.exports = [{ agent: kept }];
  fx.patch.mockResolvedValue({ ok: true, value: p });
  const render = () => act(async () => root.render(h(PeerDetail, { peer: p, onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
  await render();
  const row = () => [...node.querySelectorAll("[data-testid=peer-exports] label")].find(item => item.querySelector("span.truncate")?.textContent === "Settings Target Member");
  expect(row()?.querySelector('[data-avatar-frame="claude"] img')?.getAttribute("src")).toBe(dataUrl);
  expect(fx.picture.mock.calls).toEqual([["eva", id, version]]);
  await act(async () => row()!.querySelector<HTMLButtonElement>('button[role="checkbox"]')!.click());
  expect(fx.patch).toHaveBeenCalledWith(B, { policy: { inbound: { exports: [{ agent: kept }, { agent: id }] } } });

  fx.sidebar = { ...target, active: [] };
  await render();
  expect(row()).toBeUndefined();
  expect(node.querySelector('[data-testid="peer-exports"]')?.textContent).not.toContain("Focus Member");
  expect(fx.picture).toHaveBeenCalledTimes(1);
});

describe("effectiveReview", () => {
  it("R6's mode and source; an older host: the stored mode, no source; an unknown mode is not trusted", () => {
    expect(effectiveReviewOf(peer({ effectiveReview: { review: "never", source: "sameOwnerDefault" } }))).toEqual({ review: "never", source: "sameOwnerDefault" });
    expect(effectiveReviewOf(peer())).toEqual({ review: "always", source: null });
    expect(effectiveReviewOf(peer({ effectiveReview: { review: "sometimes" as never, source: "explicit" } }))).toEqual({ review: "always", source: null });
    expect(hasEffectiveReview(peer())).toBe(false);
    expect(hasEffectiveReview(peer({ effectiveReview: { review: "always", source: "pairingDefault" } }))).toBe(true);
  });
});

describe("peer quotas", () => {
  const choose = async (preset: string) => {
    const control = [...node.querySelectorAll<HTMLButtonElement>('#peer-row-limits [role="radio"]')]
      .find(button => button.textContent === "peers.limits." + preset);
    expect(control).toBeDefined();
    await act(async () => control!.click());
  };
  const selected = () => node.querySelector('#peer-row-limits [role="radio"][aria-checked="true"]')?.textContent;
  const renderLimits = async (messages: number, wakes: number, id = B) => {
    const p = peer({ id });
    Object.assign(p.policy.inbound, { asksPerHour: messages, tellWakesPerHour: wakes, tellWake: true });
    fx.patch.mockResolvedValue({ ok: true, value: p });
    await act(async () => root.render(h(PeerDetail, { peer: p, onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
  };
  it.each([["default", 60], ["relaxed", 600], ["unlimited", 100000]] as const)(
    "writes only the two limits for %s and keeps both fields editable", async (name, n) => {
      await renderLimits(60, 600);
      expect(selected()).toBe("peers.limits.custom");
      await choose(name);
      expect(fx.patch).toHaveBeenCalledTimes(1);
      expect(fx.patch).toHaveBeenCalledWith(B, { policy: { inbound: { asksPerHour: n, tellWakesPerHour: n } } });
      await renderLimits(n, n);
      expect(selected()).toBe("peers.limits." + name);
      expect(node.querySelectorAll('#peer-row-limits input[type="text"]:enabled')).toHaveLength(2);
    });
  it.each([500, 37])("recalls 500 messages and %i wakes after Unlimited, even after reopening the receiver", async wakes => {
    await renderLimits(500, wakes);
    expect(selected()).toBe("peers.limits.custom");
    await choose("unlimited");
    expect(fx.patch).toHaveBeenCalledWith(B, { policy: { inbound: { asksPerHour: 100000, tellWakesPerHour: 100000 } } });
    await act(async () => root.render(null));
    await renderLimits(100000, 100000, "ci-" + "c".repeat(32));
    expect(node.querySelector("#peer-row-limits")?.textContent).not.toContain("peers.limits.custom");
    await renderLimits(100000, 100000);
    expect(selected()).toBe("peers.limits.unlimited");
    await choose("custom");
    expect(fx.patch).toHaveBeenCalledTimes(2);
    expect(fx.patch).toHaveBeenLastCalledWith(B, { policy: { inbound: { asksPerHour: 500, tellWakesPerHour: wakes } } });
    await renderLimits(500, wakes);
    expect(selected()).toBe("peers.limits.custom");
  });
  it("forgets both wake variants only after successful deletion of this pairing", async () => {
    const { customLimitsKey } = await import("../src/renderer/src/modules/peers/limitPresets");
    const same = [true, false].map(wake => customLimitsKey("eva", B, wake));
    const others = [customLimitsKey("other", B, true), customLimitsKey("eva", "ci-" + "c".repeat(32), false)];
    const value = JSON.stringify({ asksPerHour: 500, tellWakesPerHour: 37 });
    for (const key of [...same, ...others]) localStorage.setItem(key, value);
    try {
      await renderLimits(60, 60);
      const remove = async () => {
        await act(async () => [...node.querySelectorAll("button")].find(button => button.textContent === "peers.delete")!.click());
        await act(async () => node.querySelector<HTMLButtonElement>('[data-testid="peer-delete-armed"]')!.click());
      };
      fx.remove.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true, value: { removed: false } })
        .mockResolvedValueOnce({ ok: true, value: { removed: true } });
      for (let i = 0; i < 2; i++) {
        await remove();
        for (const key of same) expect(localStorage.getItem(key)).toBe(value);
      }
      await remove();
      expect(fx.remove).toHaveBeenLastCalledWith(B);
      for (const key of same) expect(localStorage.getItem(key)).toBeNull();
      for (const key of others) expect(localStorage.getItem(key)).toBe(value);
    } finally {
      for (const key of [...same, ...others]) localStorage.removeItem(key);
    }
  });
  it("loads a linked sender outside page one, pages by cursor and patches both limits at once", async () => {
    const row = (senderSessionId: string, count: number) => {
      const limit = { kind: "asksPerHour", scope: "peerSender", peerId: B, senderSessionId, count, limit: 60 };
      return { senderSessionId, rateLimit: limit, wakeRateLimit: { ...limit, kind: "tellWakesPerHour", count: count - 2 } };
    };
    fx.usage.mockImplementation(async (_: string, q?: { senderSessionId?: string; cursor?: string }) =>
      q?.senderSessionId ? row(q.senderSessionId, 15) : q?.cursor ? { rateLimits: [row("z", 10)] } :
        { rateLimits: [row("first", 30)], truncated: true, nextCursor: "opaque" });
    fx.patch.mockResolvedValue({ ok: true, value: peer() });
    await act(async () => root.render(h(PeerDetail, { peer: peer(), focusRow: "limits", focusNonce: 1, senderSessionId: "s", onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
    expect(fx.usage).toHaveBeenCalledWith(B, { senderSessionId: "s" });
    const group = document.getElementById("peer-row-limits")!;
    expect(group.textContent).toContain('"n":15');
    expect(group.textContent).toContain('"n":13');
    await act(async () => [...group.querySelectorAll("button")].find(b => b.textContent === "peers.limits.next")!.click());
    expect(fx.usage).toHaveBeenLastCalledWith(B, { cursor: "opaque" });
    expect(group.textContent).toContain('"n":10');
    await act(async () => root.render(h(PeerDetail, { peer: peer(), focusRow: "limits", focusNonce: 2, senderSessionId: "s", onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
    expect(document.getElementById("peer-row-limits")!.textContent).toContain('"n":15');
    await choose("unlimited");
    expect(fx.patch).toHaveBeenCalledTimes(1);
    expect(fx.patch).toHaveBeenCalledWith(B, { policy: { inbound: { asksPerHour: 100000, tellWakesPerHour: 100000 } } });
  });
  it.each([0, 1])("repairs a legacy million without sending an invalid sibling when editing input %i", async index => {
    const p = peer();
    p.policy.inbound.asksPerHour = 1_000_000;
    p.policy.inbound.tellWakesPerHour = 1_000_000;
    fx.patch.mockResolvedValue({ ok: true, value: peer() });
    await act(async () => root.render(h(PeerDetail, { peer: p, onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
    expect(document.getElementById("peer-row-maxOpenAsks")).toBeTruthy();
    const fields = [...node.querySelectorAll<HTMLInputElement>('#peer-row-limits input[type="text"]')];
    expect(fields.map(f => f.value)).toEqual(["100000", "100000"]);
    const input = fields[index]!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "80");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
    expect(fx.patch).toHaveBeenCalledWith(B, { policy: { inbound: {
      asksPerHour: index === 0 ? 80 : 100000, tellWakesPerHour: index === 1 ? 80 : 100000,
    } } });
  });
  it("leaves missing usage blank on an older host", async () => {
    await act(async () => root.render(h(PeerDetail, { peer: peer(), onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
    expect(node.textContent).not.toContain("peers.limits.used");
    expect(node.textContent).toContain("peers.policy.asksPerHour");
  });
});

describe("the review row", () => {
  const open = (p: PeerView) => act(() => root.render(h(PeerDetail, { peer: p, onBack: () => {}, onChanged: () => {}, onDeleted: () => {} })));
  const option = (label: string) => [...node.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;

  it("shows the mode in force with its source; clicking that same mode saves it as the owner's", async () => {
    fx.patch.mockResolvedValue({ ok: true, value: peer({ effectiveReview: { review: "never", source: "explicit" } }) });
    await open(peer({ effectiveReview: { review: "never", source: "sameOwnerDefault" } }));
    const row = node.querySelector("[data-peer-review-source]")!;
    expect(row.getAttribute("data-peer-review-source")).toBe("sameOwnerDefault");
    expect(row.textContent).toContain("peers.policy.reviewDefaultTag");
    // The mode in force is the selected choice (the stored value is always: an R6 default differs from it).
    expect(option("peers.policy.review.never").getAttribute("aria-checked")).toBe("true");
    expect(option("peers.policy.review.always").getAttribute("aria-checked")).toBe("false");
    expect(document.getElementById("peer-row-review")).not.toBeNull();
    await act(async () => option("peers.policy.review.never").click());
    expect(fx.patch).toHaveBeenCalledWith(B, { policy: { inbound: { review: "never" } } });
  });

  it("another switch sends only itself, never review (also when the stored and the effective review differ)", async () => {
    fx.patch.mockResolvedValue({ ok: true, value: peer() });
    await open(peer({ effectiveReview: { review: "never", source: "sameOwnerDefault" } }));
    const accept = node.querySelector('[role="switch"][aria-label="peers.policy.accept"]') as HTMLButtonElement;
    await act(async () => accept.click());
    expect(fx.patch).toHaveBeenCalledTimes(1);
    expect(fx.patch.mock.calls[0]![1]).toEqual({ policy: { inbound: { accept: false } } });
  });

  it("an older host: no source, no tag, the stored mode", async () => {
    await open(peer());
    expect(node.querySelector("[data-peer-review-source]")!.getAttribute("data-peer-review-source")).toBe("");
    expect(node.textContent).not.toContain("peers.policy.reviewDefaultTag");
  });

  it("every new key has zh-CN and en", () => {
    for (const k of Object.keys(peersZh).filter((k) => k.startsWith("peers.summary.") || k.startsWith("peers.policy.reviewSource.") || k === "peers.policy.reviewDefaultTag")) expect(peersEn[k as keyof typeof peersEn], k).toBeTruthy();
  });
});

describe("协作 › 跨主机 summary", () => {
  it("review with its default source, wake, trust ceiling; each part opens its row", () => {
    const onOpen = vi.fn();
    const p = peer({ effectiveReview: { review: "never", source: "sameOwnerDefault" }, policy: { ...structuredClone(PEER_POLICY_DEFAULT), inbound: { ...structuredClone(PEER_POLICY_DEFAULT.inbound), tellWake: true, assumedCaps: { sandbox: "workspace-write", networkAccess: true, unrestrictedServices: false } } } });
    act(() => root.render(h(PolicySummary, { peer: p, onOpen })));
    const text = node.textContent ?? "";
    expect(text).toContain("peers.summary.source.sameOwnerDefault");
    expect(text).toContain("peers.policy.review.never");
    expect(text).toContain("peers.summary.wakeOn");
    expect(text).toContain("peers.policy.sandbox.workspaceWrite");
    expect(text).toContain("peers.summary.network");
    for (const part of ["review", "wake", "caps"]) {
      act(() => (node.querySelector(`[data-peer-summary-part="${part}"]`) as HTMLButtonElement).click());
      expect(onOpen).toHaveBeenLastCalledWith(part);
    }
  });

  it("each 「·」 trails the part before it, so a wrapped line starts with a part (review P3-a)", () => {
    const p = peer({ effectiveReview: { review: "never", source: "sameOwnerDefault" }, policy: { ...structuredClone(PEER_POLICY_DEFAULT), inbound: { ...structuredClone(PEER_POLICY_DEFAULT.inbound), tellWake: true } } });
    act(() => root.render(h(PolicySummary, { peer: p, onOpen: () => {} })));
    const parts = [...node.querySelectorAll<HTMLElement>("[data-peer-summary-part]")];
    expect(parts.map((b) => b.dataset.peerSummaryPart)).toEqual(["review", "wake", "caps"]);
    for (const b of parts) expect(b.textContent!.trimStart().startsWith("·")).toBe(false);
    const seps = [...node.querySelectorAll("[data-peer-summary-sep]")];
    expect(seps).toHaveLength(2);
    for (const s of seps) expect(s.previousElementSibling?.hasAttribute("data-peer-summary-part")).toBe(true);
    expect(parts[2]!.nextElementSibling).toBeNull();
  });

  it("an explicit mode has no source words; an older host without the wake setting says nothing about it", () => {
    const p = peer({ effectiveReview: { review: "always", source: "explicit" }, policy: { ...structuredClone(PEER_POLICY_DEFAULT), inbound: { ...structuredClone(PEER_POLICY_DEFAULT.inbound), tellWake: undefined } } });
    act(() => root.render(h(PolicySummary, { peer: p, onOpen: () => {} })));
    expect(node.textContent).not.toContain("peers.summary.source");
    expect(node.querySelector('[data-peer-summary-part="wake"]')).toBeNull();
  });

  it("a link carries the row to the details; without a record, no row", () => {
    expect(pendingPeerFocus({ hostId: "eva", peerId: B, row: "review", nonce: 1, spent: 0 }, "eva", [B])).toEqual({ open: B, row: "review" });
    expect(pendingPeerFocus({ hostId: "eva", peerId: B, row: "review", nonce: 1, spent: 0 }, "eva", [])).toEqual({ open: null });
  });
});

describe("refusals lead to the setting", () => {
  const blocked = { side: "destination", host: "bob", switch: "inbound.assumedCaps" };
  const text = (receipt: Record<string, unknown>) => `wake_not_allowed: refused ${JSON.stringify({ details: { reason: "review", crossHost: { direction: "outbound", peer: { instanceId: B, label: "bob" }, receipt } } })}`;

  it("reads the R6 blocker from the call's receipt; an older receipt has none; switches map to rows", () => {
    expect(refusalBlocker(text({ state: "failed", reason: "destinationRejected", blocker: blocked }))).toEqual(blocked);
    expect(refusalBlocker(text({ state: "failed", reason: "destinationRejected" }))).toBeNull();
    expect(asCrossHost({ direction: "outbound", peer: { instanceId: B, label: "x" }, receipt: { state: "failed", reason: null, blocker: { side: "destination", switch: "not a switch!" } } })?.receipt.blocker).toBeUndefined();
    expect([blockerRow("inbound.review"), blockerRow("inbound.assumedCaps"), blockerRow("inbound.tellWake"), blockerRow("outbound.visibility")]).toEqual(["review", "caps", "wake", null]);
  });

  it("an older receiver's bare reason=review: not worded as 每次都审批, and the receiver's 审批 opens", async () => {
    act(() => root.render(h(CrossHostRefusal, { route: "wakeNeedsReview", hostId: "eva", sessionId: "s1", hostLabel: "bob", peerInstance: null })));
    // P3 (review of 4ea9dbfb4): the reason on one line, what can be done on the next.
    expect(node.querySelector("[data-cross-host-wake-why]")?.textContent).toBe("crossHostRefusal.wakeReviewedWhy");
    expect(node.querySelector("[data-cross-host-wake-next]")?.textContent).toBe("crossHostRefusal.wakeReviewedNext");
    expect(node.textContent).not.toContain("peers.policy.review.always");
    expect(peersZh["peers.policy.review.always"]).toBe("每次都审批");
    const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
    expect(zhCN["crossHostRefusal.wakeReviewedWhy"]).not.toContain("每次都审批");
    expect(node.querySelector("[data-cross-host-blocker]")).toBeNull();
    expect(node.querySelector("button")).not.toBeNull();
  });

  it("with a blocker the line names the switch and its host", () => {
    act(() => root.render(h(CrossHostRefusal, { route: "receiverPolicy", hostId: "eva", sessionId: "s1", hostLabel: "bob", peerInstance: null, blocker: blocked })));
    const line = node.querySelector("[data-cross-host-blocker]")!;
    expect(line.getAttribute("data-cross-host-blocker")).toBe("inbound.assumedCaps");
    expect(line.textContent).toContain("peers.policy.assumedCaps");
    expect(line.textContent).toContain("bob");
  });
});
