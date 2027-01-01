// @vitest-environment jsdom
// Astra review of 2d592d802 (2026-12-16): a refused call finds the other host by its receipt's instance id, never by the
// label typed (a renamed label reused for another host must not open that host); a second link to the records always
// lands where it says; the assistant-only refusal has a button only when the sender is an assistant; 「全部 N 台」 shows
// the rest of its own group in place; the rows say why there is no record (reading / failed / not paired).
import { act, createElement as h, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  instance: {} as Record<string, string | undefined>,
  access: {} as Record<string, { isOwner: boolean } | undefined>,
  peers: {} as Record<string, string[] | Error>,
  pa: undefined as undefined | { assistantId: string; name: string },
  openPa: vi.fn(),
  openLinks: vi.fn(),
  listeners: new Set<() => void>(),
  gate: null as Promise<void> | null,
  mounts: {} as Record<string, number>,
  t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: fx.t, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/hostScope", async (original) => ({ ...(await original<object>()), hostDaemon: (_s: unknown, id: string) => (fx.instance[id] ? { kind: "connected", instanceId: fx.instance[id] } : null) }));
vi.mock("../src/renderer/src/lib/crossHost", async (original) => ({
  ...(await original<object>()),
  peerHostIn: (_s: unknown, inst: string) => {
    const hostId = Object.keys(fx.instance).find((k) => fx.instance[k] === inst);
    return hostId ? { hostId } : null;
  },
}));
vi.mock("../src/renderer/src/lib/hostAccess", async (original) => ({
  ...(await original<object>()),
  hostAccessRead: (id: string) => fx.access[id] ?? null,
  hostAccessStore: { get: () => fx.access, subscribe: (l: () => void) => (fx.listeners.add(l), () => void fx.listeners.delete(l)) },
}));
vi.mock("../src/renderer/src/lib/peerLinksNav", async (original) => ({ ...(await original<object>()), openPeerLinks: fx.openLinks }));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: (id: string) => ({
    peers: async () => {
      if (fx.gate) await fx.gate;
      const v = fx.peers[id];
      if (v instanceof Error) throw v;
      return { peers: (v ?? []).map((pid) => ({ id: pid })) };
    },
  }),
}));
vi.mock("../src/renderer/src/lib/paNames", async (original) => ({ ...(await original<object>()), paAgentOf: () => fx.pa }));
vi.mock("../src/renderer/src/lib/paOpen", () => ({ openPaSurface: fx.openPa }));
// The row's pairing action stands in as a component with its own state (a pairing run's result lives there).
vi.mock("../src/renderer/src/components/OwnerPairAction", async () => {
  const { createElement, useEffect, useState } = await import("react");
  return {
    OwnerPairAction: ({ b, inline }: { b: string; inline?: boolean }) => {
      const [n, setN] = useState(0);
      useEffect(() => void (fx.mounts[b] = (fx.mounts[b] ?? 0) + 1), [b]);
      return createElement("button", { type: "button", "data-owner-pair-probe": b, "data-n": n, "data-inline": inline ? "" : undefined, onClick: () => setN((x) => x + 1) });
    },
  };
});

const { confirmRefusalTarget, crossHostTarget, refusalPeerInstance, refusalSide } = await import("../src/renderer/src/lib/crossHostRefusal");
const { pendingPeerFocus } = await import("../src/renderer/src/lib/peerLinksNav");
const { CrossHostRefusal } = await import("../src/renderer/src/components/CrossHostRefusal");
const { CrossHostLists } = await import("../src/renderer/src/modules/peers/CrossHostSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const B = "ci-" + "b".repeat(32);
const C = "ci-" + "c".repeat(32);
const EVA = "ci-" + "e".repeat(32);
const receipt = (instanceId: string, direction = "outbound") =>
  `wake_not_allowed: refused ${JSON.stringify({ error: { code: "wake_not_allowed", reason: "policy", details: { crossHost: { direction, peer: { instanceId, label: "old" }, receipt: { state: "failed", reason: "policy" } } } } })}`;

let root: Root;
let node: HTMLDivElement;
beforeEach(() => {
  fx.instance = { eva: EVA, bob: B, carol: C };
  fx.access = { bob: { isOwner: true }, carol: { isOwner: true } };
  fx.peers = { eva: [B, C] };
  fx.pa = undefined;
  fx.openPa.mockClear();
  fx.openLinks.mockClear();
  fx.gate = null;
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(() => {
  act(() => root.unmount());
  node.remove();
});

describe("sender limits", () => {
  it("keeps the chosen receiver through a StrictMode remount, then clears the pick on exit", async () => {
    const { setSettingsHost, settingsHostChoice, useSettingsHostFollowsFocus } = await import("../src/renderer/src/lib/settingsHost");
    function Shelf() { useSettingsHostFollowsFocus(); return null; }
    setSettingsHost("bob");
    await act(async () => root.render(h(StrictMode, null, h(Shelf))));
    expect(settingsHostChoice()).toBe("bob");
    await act(async () => root.render(null));
    expect(settingsHostChoice()).toBeNull();
  });
  const call = (result: object, tool = "agent_tell") => ({ type: "mcpToolCall", server: "cutex", tool, result: { structuredContent: result } } as never);
  const usage = { kind: "asksPerHour", scope: "peerSender", peerId: EVA, senderSessionId: "s", limit: 60, count: 60 };
  const code = "peer_rate_limited";
  it("reads management and tool results, but leaves old or unrelated refusals alone", async () => {
    const { peerLimitNotice } = await import("../src/renderer/src/lib/peerLimits");
    const rateLimit = { ...usage, resetAt: new Date().toISOString() };
    const flat = { peerId: B, code, rateLimit };
    expect(peerLimitNotice(call(flat))).toMatchObject({ receiver: B, wake: false });
    expect(peerLimitNotice(call({ peerId: B, error: { code, details: { rateLimit } } }, "agent_delegate"))).toMatchObject({ receiver: B, wake: false });
    expect(peerLimitNotice(call({ code }))).toBeNull();
    expect(peerLimitNotice(call({ ...flat, code: "other" }))).toBeNull();
    expect(peerLimitNotice(call({ ...flat, rateLimit: { ...rateLimit, resetAt: null } }))).toBeNull();
    const wake = { peerId: B, ok: true, deliveryKind: "note", wakeDowngraded: true, reason: "rate_limited", wakeRateLimit: { ...rateLimit, kind: "tellWakesPerHour" } };
    expect(peerLimitNotice(call(wake))).toMatchObject({ receiver: B, wake: true });
    expect(peerLimitNotice(call({ ...wake, reason: "loop_guard" }))).toBeNull();
    expect(peerLimitNotice(call({ ...wake, wakeDowngraded: false }))).toBeNull();
    expect(peerLimitNotice(call({ ...wake, deliveryKind: "wake" }))).toBeNull();
  });
  it.each([null, undefined])("keeps the downgraded wake actionable without a reset time (%s)", async resetAt => {
    const { PeerLimitLine } = await import("../src/renderer/src/components/PeerLimitLine");
    const { peerLimitNotice } = await import("../src/renderer/src/lib/peerLimits");
    const notice = peerLimitNotice(call({ peerId: B, deliveryKind: "note", wakeDowngraded: true,
      wakeDowngradedReason: "rate_limited", wakeRateLimit: { ...usage, kind: "tellWakesPerHour", resetAt } }));
    expect(notice).toMatchObject({ receiver: B, wake: true });
    await act(async () => root.render(h(PeerLimitLine, { notice: notice!, sessionId: "s", hostId: "eva", label: "bob" })));
    expect(node.textContent).toContain("peers.limits.downgraded");
    expect(node.textContent).not.toMatch(/limits\.(minutes|elapsed)/);
    expect(node.querySelector("[title]")).toBeNull();
    act(() => node.querySelector("button")!.click());
    expect(fx.openLinks).toHaveBeenCalledWith("bob", EVA, "limits", "s");
  });
  it("uses the later delegation receipt and separates concurrency, per-sender limits and backlogs", async () => {
    const { DelegationLimitLine } = await import("../src/renderer/src/components/PeerLimitLine");
    const show = (rateLimit: object, lastError = "peer_rate_limited") => act(() => root.render(h(DelegationLimitLine, {
      hostId: "eva", d: {
        requester: { kind: "agent", cutexSessionId: "s" },
        remote: { peerId: B, label: "old", rateLimit, lastError },
        crossHost: { direction: "outbound", peer: { instanceId: B, label: "bob" }, receipt: { state: "queuedAtSource", reason: "peerRejectedRequest", confirmedAt: null } },
      } as never,
    })));
    const open = { kind: "maxOpenAsks", scope: "peer", peerId: EVA, count: 21, limit: 20 };
    await show(open);
    expect(node.textContent).toContain('peers.limits.open{"host":"bob","count":21,"limit":20}');
    expect(node.textContent).not.toContain("peers.limits.elapsed");
    act(() => node.querySelector("button")!.click());
    expect(fx.openLinks).toHaveBeenCalledWith("bob", EVA, "maxOpenAsks", undefined);
    await show({ ...usage, resetAt: new Date(Date.now() + 80_000).toISOString() });
    expect(node.textContent).toContain("peers.limits.minutes");
    act(() => node.querySelector("button")!.click());
    expect(fx.openLinks).toHaveBeenCalledWith("bob", EVA, "limits", "s");
    await show({ ...open, scope: "peerSender" });
    expect(node.textContent).toBe("");
    for (const [code, key] of [["local_outbound_backlog", "limits.outbound"], ["peer_cancellation_backlog", "limits.cancellations"], ["peer_sender_capacity", "limits.senderCapacity"]] as const) {
      await show(open, code);
      expect(node.querySelector("button")).toBeNull();
      expect(node.textContent).toContain(key);
      const { peerLimitNotice } = await import("../src/renderer/src/lib/peerLimits");
      expect(peerLimitNotice(call({ code, rateLimit: open }, "agent_delegate"))).toBeNull();
    }
  });
  it("counts down from the UTC reset, opens the receiver, and never substitutes the local policy", async () => {
    const { PeerLimitLine } = await import("../src/renderer/src/components/PeerLimitLine");
    vi.useFakeTimers();
    try {
      const notice = { host: "carol", receiver: B, wake: false, usage: { ...usage, resetAt: new Date(Date.now() + 61_000).toISOString() } } as const;
      const show = (receiver: string | null, peerId = EVA) => act(() => root.render(h(PeerLimitLine, {
        notice: { ...notice, receiver, usage: { ...notice.usage, peerId } } as never, hostId: "eva", sessionId: "s", label: "carol" })));
      const click = () => act(() => node.querySelector("button")!.click());
      await show(B);
      expect(node.textContent).toContain('"n":2');
      act(() => { vi.advanceTimersByTime(1000); });
      expect(node.textContent).toContain('"n":1');
      await click();
      expect(fx.openLinks).toHaveBeenCalledWith("bob", EVA, "limits", "s");
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(node.textContent).toContain("peers.limits.elapsed");
      await show(B, C);
      await click();
      await show(null);
      await click();
      delete fx.instance.bob;
      await show(B);
      await click();
      expect(fx.openLinks).toHaveBeenCalledTimes(1);
      expect(node.textContent).toContain("peers.limits.onHost");
      expect(node.textContent).toContain("peers.policy.asksPerHour");
    } finally { vi.useRealTimers(); }
  });
});

describe("the other host comes from the receipt, not the label", () => {
  it("reads the outbound receipt's instance id at any depth; inbound, malformed or missing: none", () => {
    expect(refusalPeerInstance(receipt(B))).toBe(B);
    expect(refusalPeerInstance(receipt(B, "inbound"))).toBeNull();
    expect(refusalPeerInstance(receipt("ci-short"))).toBeNull();
    expect(refusalPeerInstance("wake_not_allowed: refused")).toBeNull();
    expect(refusalPeerInstance("{not json")).toBeNull();
  });

  it("the label `old` now names carol, but the receipt says bob: bob's record of the sender opens", async () => {
    expect(await crossHostTarget("eva", refusalPeerInstance(receipt(B)), true)).toEqual({ hostId: "bob", peerId: EVA, side: "receiver" });
  });

  it("access on the receiver not read yet is not proof of control: the sender's record of it", async () => {
    fx.access = {};
    expect(refusalSide("eva", B, true).side).toBe("sender");
    expect(await crossHostTarget("eva", B, true)).toEqual({ hostId: "eva", peerId: B, side: "sender" });
  });

  it("no receipt id, the record gone, the read failing or the sender replaced while reading: the sender's list", async () => {
    expect(await crossHostTarget("eva", null, true)).toEqual({ hostId: "eva", peerId: null, side: "senderList" });
    fx.access = {};
    fx.peers = { eva: [C] };
    expect(await crossHostTarget("eva", B, false)).toEqual({ hostId: "eva", peerId: null, side: "senderList" });
    fx.peers = { eva: new Error("offline") };
    expect(await crossHostTarget("eva", B, false)).toEqual({ hostId: "eva", peerId: null, side: "senderList" });
    fx.peers = { eva: [B] };
    const pending = crossHostTarget("eva", B, false);
    fx.instance.eva = "ci-" + "f".repeat(32);
    expect(await pending).toEqual({ hostId: "eva", peerId: null, side: "senderList" });
  });

  it("the button says which side opens", () => {
    act(() => root.render(h(CrossHostRefusal, { route: "receiverPolicy", hostId: "eva", sessionId: "s1", hostLabel: "old", peerInstance: B })));
    expect(node.querySelector("[data-cross-host-refusal]")?.getAttribute("data-cross-host-refusal-side")).toBe("receiver");
    expect(node.textContent).toContain("crossHostRefusal.openReceiver");
    act(() => root.render(h(CrossHostRefusal, { route: "receiverPolicy", hostId: "eva", sessionId: "s1", hostLabel: "old", peerInstance: null })));
    expect(node.textContent).toContain("crossHostRefusal.openSenderList");
    expect(node.textContent).toContain("crossHostRefusal.unknownHost");
  });
});

describe("a link to the records always lands where it says", () => {
  const focus = (peerId: string | null, hostId = "eva", nonce = 2, spent = 1) => ({ hostId, peerId, nonce, spent });
  it("the list request closes an open record; an unknown record opens the list; each request once, on its host", () => {
    expect(pendingPeerFocus(focus(null), "eva", [B])).toEqual({ open: null });
    expect(pendingPeerFocus(focus(C), "eva", [B])).toEqual({ open: null });
    expect(pendingPeerFocus(focus(B), "eva", [B])).toEqual({ open: B });
    expect(pendingPeerFocus(focus(B, "eva", 2, 2), "eva", [B])).toBeNull();
    expect(pendingPeerFocus(focus(B, "bob"), "eva", [B])).toBeNull();
    expect(pendingPeerFocus(focus(B), "eva", null)).toBeNull();
  });
});

describe("assistant-only refusals", () => {
  it("a sender that is not an assistant: the sentence only, no button into a card that is not there", () => {
    act(() => root.render(h(CrossHostRefusal, { route: "assistantContacts", hostId: "eva", sessionId: "s1", hostLabel: null, peerInstance: null })));
    expect(node.textContent).toContain("crossHostRefusal.assistantOnly");
    expect(node.querySelector("button")).toBeNull();
  });
  it("an assistant sender: its own 联络", () => {
    fx.pa = { assistantId: "pa-1", name: "Anbao" };
    act(() => root.render(h(CrossHostRefusal, { route: "assistantContacts", hostId: "eva", sessionId: "s1", hostLabel: null, peerInstance: null })));
    act(() => node.querySelector<HTMLButtonElement>("[data-cross-host-refusal-open]")!.click());
    expect(fx.openPa).toHaveBeenCalledWith("main", { host: "eva", id: "pa-1", tab: "contacts" });
  });
});

describe("跨主机 lists: 全部 N 台 and why a row has no record", () => {
  const mine = (n: number, paired: number[] = []) => Array.from({ length: n }, (_, i) => ({ hostId: `h${i}`, label: `H${i}`, instanceId: `i${i}`, peer: paired.includes(i) ? ({ id: `i${i}`, label: `H${i}`, hostId: `h${i}`, platform: "linux", urls: [], enabled: true, state: "online", policy: {} } as never) : null }));
  const render = (groups: { mine: ReturnType<typeof mine>; others: never[] }, read = { loading: false, error: null as string | null, unsupported: false }) =>
    act(() => root.render(h(CrossHostLists, { hostId: "eva", groups: groups as never, read })));
  const rows = () => [...node.querySelectorAll("[data-cross-host-mine]")].filter((e) => !e.closest(".hidden")).length;

  it("opens a paired row from its label without doubling up on clicks inside its actions", () => {
    render({ mine: mine(2, [0]), others: [] });
    const [paired, unpaired] = node.querySelectorAll<HTMLElement>("[data-cross-host-mine]");
    expect(paired!.closest(".cursor-pointer")).toBeTruthy();
    act(() => paired!.click());
    expect(fx.openLinks).toHaveBeenCalledWith("eva", "i0");
    act(() => unpaired!.click());
    expect(fx.openLinks).toHaveBeenCalledTimes(1);
    act(() => node.querySelector<HTMLButtonElement>("[data-cross-host-open]")!.click());
    expect(fx.openLinks).toHaveBeenCalledTimes(2);
  });

  it.each([["all six unpaired", []], ["only the sixth unpaired", [0, 1, 2, 3, 4]], ["mixed", [1, 5]]] as const)("%s: 全部 6 台 shows all six in place", (_, paired) => {
    render({ mine: mine(6, [...paired]), others: [] });
    expect(rows()).toBe(5);
    act(() => node.querySelector<HTMLButtonElement>('[data-cross-host-all="mine"]')!.click());
    expect(rows()).toBe(6);
    expect(node.querySelector('[data-cross-host-all="others"]')).toBeNull();
  });

  it("收起 keeps the sixth row's pairing run: its action stays mounted (hidden), with its state, until expanded again", () => {
    fx.mounts = {};
    render({ mine: mine(6), others: [] });
    const all = () => node.querySelector<HTMLButtonElement>('[data-cross-host-all="mine"]')!;
    act(() => all().click());
    const probe = () => node.querySelector<HTMLButtonElement>('[data-owner-pair-probe="h5"]');
    act(() => probe()!.click());
    expect(probe()!.getAttribute("data-n")).toBe("1");
    act(() => all().click());
    expect(rows()).toBe(5);
    expect(probe()!.closest(".hidden")).not.toBeNull();
    act(() => all().click());
    expect(rows()).toBe(6);
    expect(probe()!.getAttribute("data-n")).toBe("1");
    expect(fx.mounts.h5).toBe(1);
  });

  it("a row's pairing action is the full one (a confirmed pair keeps its 同一主人 tag), not the 联络 inline mode", () => {
    render({ mine: mine(2, [0]), others: [] });
    const probes = [...node.querySelectorAll("[data-owner-pair-probe]")];
    expect(probes.length).toBe(2);
    for (const p of probes) expect(p.hasAttribute("data-inline")).toBe(false);
  });

  it("the pairing's hints name the current place, 协作 › 跨主机设置, not 主机互联 / Host links", async () => {
    const { zhCN, en } = await import("../src/renderer/src/lib/ownerPairMessages");
    for (const cat of [zhCN, en] as Record<string, string>[]) for (const [k, v] of Object.entries(cat)) expect(v, k).not.toMatch(/主机互联|Host links/);
    expect(zhCN["ownerPair.block.peerDisabled"]).toContain("协作 › 跨主机设置");
    expect(en["ownerPair.block.oneSided"]).toContain("Collaboration › Cross-host settings");
  });

  it("reading / read failed / not paired each say so on the row and its button", () => {
    render({ mine: mine(1), others: [] }, { loading: true, error: null, unsupported: false });
    expect(node.querySelector("[data-cross-host-open]")?.getAttribute("data-disabled-reason")).toBe("collab.crossHost.reading");
    render({ mine: mine(1), others: [] }, { loading: false, error: "peers_read_failed", unsupported: false });
    expect(node.querySelector("[data-cross-host-open]")?.getAttribute("data-disabled-reason")).toBe("collab.crossHost.readFailed");
    expect(node.querySelector("[data-cross-host-invite]")).toBeNull();
    render({ mine: mine(1), others: [] });
    expect(node.querySelector("[data-cross-host-open]")?.getAttribute("data-disabled-reason")).toContain("collab.crossHost.notPairedReason");
  });
});

// Astra review of 1cf90b351 §1: the button opens only the side it names. Access changing between render and click, or
// while the click reads the records, never opens the opposite side's settings.
describe("access changes around a click", () => {
  const setAccess = (next: typeof fx.access) => act(() => {
    fx.access = next;
    for (const l of fx.listeners) l();
  });
  const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
  const side = () => node.querySelector("[data-cross-host-refusal]")?.getAttribute("data-cross-host-refusal-side");
  const show = () => act(() => root.render(h(CrossHostRefusal, { route: "receiverPolicy", hostId: "eva", sessionId: "s1", hostLabel: "bob", peerInstance: B })));

  it("the label follows access read after render (unread → the owner's): it names the receiver before any click", () => {
    fx.access = {};
    show();
    expect(side()).toBe("sender");
    expect(node.textContent).toContain("crossHostRefusal.openSender");
    setAccess({ bob: { isOwner: true } });
    expect(side()).toBe("receiver");
    expect(node.textContent).toContain("crossHostRefusal.openReceiver");
  });

  it("receiver named, access lost while the click reads: nothing opens (not the sender's side), the change is said", async () => {
    show();
    expect(side()).toBe("receiver");
    let release!: () => void;
    fx.gate = new Promise<void>((r) => (release = r));
    act(() => node.querySelector<HTMLButtonElement>("[data-cross-host-refusal] button")!.click());
    fx.access = {};
    release();
    await settle();
    expect(fx.openLinks).not.toHaveBeenCalled();
    expect(node.querySelector("[data-cross-host-refusal-changed]")).not.toBeNull();
    expect(side()).toBe("sender");
    // The new button names the sender's record; clicking it opens exactly that.
    fx.gate = null;
    act(() => node.querySelector<HTMLButtonElement>("[data-cross-host-refusal] button")!.click());
    await settle();
    expect(fx.openLinks).toHaveBeenCalledWith("eva", B);
  });

  it("sender promised, the receiver became manageable before the click: not the receiver's settings", async () => {
    fx.access = {};
    const promised = refusalSide("eva", B, true);
    expect(promised.side).toBe("sender");
    fx.access = { bob: { isOwner: true } };
    expect(await confirmRefusalTarget("eva", B, true, promised)).toEqual({ ok: false, target: { hostId: "bob", peerId: EVA, side: "receiver" } });
    // Unchanged: the promised side.
    expect(await confirmRefusalTarget("eva", B, true, refusalSide("eva", B, true))).toEqual({ ok: true, target: { hostId: "bob", peerId: EVA, side: "receiver" } });
  });
});

// Astra review of 80a4a7280: access to the receiver read while the click reads the sender's records. The click keeps to
// the side its label named; a side changed during the read opens nothing and the button names the new side. A blocked
// click does not pin the old side: access coming back shows the live side at once.
describe("access read during a click's read", () => {
  const notify = (next: typeof fx.access) => act(() => {
    fx.access = next;
    for (const l of fx.listeners) l();
  });
  const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
  const side = () => node.querySelector("[data-cross-host-refusal]")?.getAttribute("data-cross-host-refusal-side");
  const click = () => act(() => node.querySelector<HTMLButtonElement>("[data-cross-host-refusal] button")!.click());
  const show = () => act(() => root.render(h(CrossHostRefusal, { route: "receiverPolicy", hostId: "eva", sessionId: "s1", hostLabel: "bob", peerInstance: B })));

  it("unread → click (sender named) → access read as the owner's → read ends: nothing opens, the button names the receiver", async () => {
    fx.access = {};
    show();
    expect(side()).toBe("sender");
    let release!: () => void;
    fx.gate = new Promise<void>((r) => (release = r));
    click();
    notify({ bob: { isOwner: true } });
    release();
    await settle();
    expect(fx.openLinks).not.toHaveBeenCalled();
    expect(side()).toBe("receiver");
    expect(node.querySelector("[data-cross-host-refusal-changed]")).not.toBeNull();
    fx.gate = null;
    click();
    await settle();
    expect(fx.openLinks).toHaveBeenCalledWith("bob", EVA);
  });

  it("access lost during a click (blocked), then back: the receiver is named again at once and one click opens it", async () => {
    show();
    let release!: () => void;
    fx.gate = new Promise<void>((r) => (release = r));
    click();
    fx.access = {};
    release();
    await settle();
    expect(fx.openLinks).not.toHaveBeenCalled();
    expect(side()).toBe("sender");
    fx.gate = null;
    notify({ bob: { isOwner: true } });
    expect(side()).toBe("receiver");
    click();
    await settle();
    expect(fx.openLinks).toHaveBeenCalledTimes(1);
    expect(fx.openLinks).toHaveBeenCalledWith("bob", EVA);
  });
});
