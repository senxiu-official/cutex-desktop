// @vitest-environment jsdom
// 恢复原来的互联设置 against the hosts' own records (cutex r338 revert-own-host, contract
// .claude/reports/owner-pair-host-undo-contract-20261217.md): the real OwnerPairAction, useOwnerPair and lib/ownerPair
// with two stand-in hosts that keep the record, compare and write, consume it, keep their last restore of the round
// (`ownHostLastRevert`) and replay by action id. A click is bound to the records the page showed: it sends only while
// the hosts still show them (else nothing, and says so); a retry reuses the action id; 已恢复 only when both hosts
// report a complete restore of this round; once a restore starts the preset is not offered again; a conflicting id, a
// missing permission or a lost capability ends it. Nothing is kept on this computer. The "review 45c918d03" cases are
// the eight failing assertions of .claude/reports/owner-pair-host-undo-desktop-review-45c918d03.md.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OWNER_PAIR_FEATURE, PEER_OWN_HOST_FEATURE, PEER_OWN_HOST_REVERT_FEATURE, PEER_POLICY_DEFAULT, PEERS_CHANGED_EVENT, type OwnHostRevertBody, type PeerPolicy, type PeerView } from "../src/shared/peers";

const IA = "ci-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const IB = "ci-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const E1 = "5f0c2a7e-3b1d-4c8e-9a6f-2d4b7e1c0a93";
const E2 = "6a1d3b8f-4c2e-4d9f-8b7a-3e5c8f2d1b04";
const U_A = "11111111-1111-4111-8111-111111111111";
const U_B = "22222222-2222-4222-8222-222222222222";
const U_NEW = "33333333-3333-4333-8333-333333333333";
const U_E2 = "55555555-5555-4555-8555-555555555555";

type Host = {
  epoch: string;
  confirmed: boolean;
  /** The policy is the own-host preset (else the default, or a hand change). */
  own: boolean;
  undo: { undoId: string; epoch: string; fields: string[] } | null;
  last: { epoch: string; undoId: string; complete: boolean } | null;
  /** What the host answers per field (the stand-in does not model the values; lib tests and the contract cover them). */
  outcome: Record<string, "restored" | "kept" | "already">;
  receipts: Map<string, { digest: string; value: unknown }>;
  /** Throw after applying, this many times: the answer is lost. */
  loseAnswer: number;
  /** Refuse the restore with this code before looking at anything (nothing applied). */
  revertRefusal: string | null;
  presetRefusal: string | null;
  /** The next reads of this host's peers throw (a timeout), this many times. */
  failReads: number;
  /** Called after the host answered a restore (to time a failure on the page's reread). */
  afterRevert: (() => void) | null;
  /** Called as the host receives a restore, before it answers. */
  onRevert: (() => Promise<void>) | null;
  /** An older cutex without R6: its record has no effectiveReview. */
  old?: boolean;
};
const fx = vi.hoisted(() => ({ st: {} as Record<string, Host>, revertFeature: true, calls: [] as string[], bodies: [] as unknown[], listeners: [] as ((e: unknown) => void)[], undoSeq: 0, gate: null as Promise<void> | null }));

const ownPolicy = (): PeerPolicy => {
  const p = structuredClone(PEER_POLICY_DEFAULT);
  return { inbound: { ...p.inbound, exports: [{ all: true }], accept: true, review: "ifTargetWider", assumedCaps: { ...p.inbound.assumedCaps, sandbox: "workspace-write" }, tellWake: true }, outbound: { ...p.outbound, visibility: "all" } } as PeerPolicy;
};
const peerOf = (host: string): PeerView => {
  const s = fx.st[host]!;
  const id = host === "a" ? IB : IA;
  return { id, instanceId: id, label: "x", hostId: "X", platform: "linux", urls: [], enabled: true, state: "online", policy: s.own ? ownPolicy() : structuredClone(PEER_POLICY_DEFAULT), ownerPairEpoch: s.epoch, ownerPairConfirmed: s.confirmed, ownHostUndo: s.undo, ownHostLastRevert: s.last, ...(s.old ? {} : { effectiveReview: { review: s.own ? "ifTargetWider" : "always", source: "explicit" } }) };
};
const api = (host: string) => ({
  peers: async () => {
    if (host === "a" && fx.gate) await fx.gate;
    if (fx.st[host]!.failReads > 0) {
      fx.st[host]!.failReads--;
      throw new Error("read timeout");
    }
    return { peers: [peerOf(host)] };
  },
  getSettings: async () => ({ peers: { enabled: true } }),
  patchPeersSettings: async () => ({ ok: true, value: {} }),
  confirmOwnerPair: async (_id: string, epoch: string) => {
    fx.calls.push(`${host}.confirm`);
    fx.st[host]!.confirmed = true;
    return { ok: true, value: { confirmed: true, epoch } };
  },
  applyPeerOwnHost: async () => {
    fx.calls.push(`${host}.preset`);
    const s = fx.st[host]!;
    if (s.presetRefusal) return { ok: false, error: { code: s.presetRefusal, message: "x" } };
    if (!s.undo || s.undo.epoch !== s.epoch) s.undo = { undoId: `4444444${fx.undoSeq++ % 10}-4444-4444-8444-444444444444`, epoch: s.epoch, fields: ["exports"] };
    s.own = true;
    return { ok: true, value: { peer: peerOf(host), ownHost: { applied: true, verified: true, source: "ownerPair" } } };
  },
  revertPeerOwnHost: async (_id: string, body: OwnHostRevertBody) => {
    fx.calls.push(`${host}.revert`);
    fx.bodies.push({ host, ...body });
    const s = fx.st[host]!;
    await s.onRevert?.();
    if (s.revertRefusal) {
      s.afterRevert?.();
      return { ok: false, error: { code: s.revertRefusal, message: "x" } };
    }
    const digest = `${body.epoch}|${body.undoId}`;
    const seen = s.receipts.get(body.actionId);
    if (seen) return seen.digest === digest ? { ok: true, value: seen.value } : { ok: false, error: { code: "idempotency_conflict", message: "x" } };
    if (body.epoch !== s.epoch) return { ok: false, error: { code: "owner_pair_epoch_changed", message: "x" } };
    if (!s.undo) return { ok: false, error: { code: "own_host_undo_missing", message: "x" } };
    if (s.undo.undoId !== body.undoId) return { ok: false, error: { code: "own_host_undo_changed", message: "x" } };
    const complete = !Object.values(s.outcome).includes("kept");
    s.last = { epoch: s.epoch, undoId: s.undo.undoId, complete };
    s.undo = null;
    s.own = false;
    const value = { peer: peerOf(host), revert: { epoch: s.epoch, fields: { ...s.outcome }, complete } };
    s.receipts.set(body.actionId, { digest, value });
    if (s.loseAnswer-- > 0) throw new Error("connection reset");
    return { ok: true, value };
  },
});

vi.mock("../src/renderer/src/bridge", () => ({
  bridge: {
    on: (_name: string, fn: (e: unknown) => void) => {
      fx.listeners.push(fn);
      return () => {
        fx.listeners = fx.listeners.filter((x) => x !== fn);
      };
    },
  },
}));
vi.mock("../src/renderer/src/lib/hostOwnership", () => ({ useHostOwnership: () => ({ role: "owner" }) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ daemonApiOf: (host: string) => api(host), useFocusHostId: () => "a" }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({
  useHostData: (host: string) => ({
    daemon: { kind: "connected", instanceId: host === "a" ? IA : IB },
    features: new Set([OWNER_PAIR_FEATURE, PEER_OWN_HOST_FEATURE, ...(fx.revertFeature || host === "a" ? [PEER_OWN_HOST_REVERT_FEATURE] : [])]),
  }),
  useHostLook: (host: string) => ({ label: host.toUpperCase() }),
}));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${Object.values(v).join("|")}` : key), locale: "en" }),
}));

const { OwnerPairAction } = await import("../src/renderer/src/components/OwnerPairAction");

const ALL = { exports: "restored", review: "restored", assumedCaps: "restored", tellWake: "restored", visibility: "restored" } as const;
const roots: { root: Root; el: HTMLDivElement }[] = [];
const host = (undoId: string | null, epoch = E1): Host => ({
  epoch,
  confirmed: true,
  own: !!undoId,
  undo: undoId ? { undoId, epoch, fields: Object.keys(ALL) } : null,
  last: null,
  outcome: { ...ALL },
  receipts: new Map(),
  loseAnswer: 0,
  revertRefusal: null,
  presetRefusal: null,
  failReads: 0,
  afterRevert: null,
  onRevert: null,
});
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  fx.st = { a: host(U_A), b: host(U_B) };
  fx.revertFeature = true;
  fx.calls = [];
  fx.bodies = [];
  fx.listeners = [];
  fx.gate = null;
});
afterEach(() => {
  for (const r of roots.splice(0)) {
    act(() => r.root.unmount());
    r.el.remove();
  }
});
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
/** A new entry (协作 › 我的主机 by default, `inline`: the 联络 line); returns its element. */
const mount = async (inline = false) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  roots.push({ root, el });
  act(() => root.render(h(OwnerPairAction, { a: "a", b: "b", inline })));
  await settle();
  return el;
};
/** A host reports `cutex/peers/changed`: every entry rereads both hosts (after its 400 ms debounce). */
const peersChanged = async () => {
  for (const fn of [...fx.listeners]) fn({ hostId: "a", envelope: { cutex: { method: PEERS_CHANGED_EVENT } } });
  await act(async () => new Promise((r) => setTimeout(r, 450)));
  await settle();
};
const q = (el: HTMLElement, sel: string) => el.querySelector<HTMLElement>(sel);
const click = async (el: HTMLElement, sel: string) => {
  const b = q(el, sel);
  if (!b) throw new Error(`no ${sel} in: ${el.innerHTML}`);
  act(() => b.click());
  await settle();
};
const UNDO = "[data-owner-pair-undo]";
const UNDONE = "[data-owner-pair-undone]";
const STALE = '[data-owner-pair-revert-notice="stale"]';
const sentTo = (hostName: string) => (fx.bodies as { host: string; epoch: string; undoId: string; actionId: string }[]).filter((x) => x.host === hostName);

describe("OwnerPairAction: restoring from the hosts' records", () => {
  it("both hosts complete: one call each with the record's epoch and undoId, then 已恢复 (also when reopened)", async () => {
    const el = await mount();
    expect(q(el, UNDO)).not.toBeNull();
    await click(el, UNDO);
    expect(fx.calls).toEqual(["b.revert", "a.revert"]);
    expect(fx.bodies).toMatchObject([{ host: "b", epoch: E1, undoId: U_B }, { host: "a", epoch: E1, undoId: U_A }]);
    expect(q(el, UNDONE)?.textContent).toBe("ownerPair.undone");
    expect(q(el, UNDO)).toBeNull();
    // Nothing kept on this computer.
    expect(localStorage.length).toBe(0);
    // Reopened: the hosts' summaries still say so.
    expect(q(await mount(), UNDONE)).not.toBeNull();
  });

  it("a host kept a hand change: each host's fields as answered, no 已恢复; reopened, each host's summary", async () => {
    fx.st.b!.outcome = { ...ALL, assumedCaps: "kept", visibility: "already" };
    const el = await mount();
    await click(el, UNDO);
    const b = q(el, '[data-owner-pair-revert-host="b"]')!;
    expect(b.hasAttribute("data-complete")).toBe(false);
    expect(b.textContent).toContain("ownerPair.revert.restored:peers.policy.exports");
    expect(b.textContent).toContain("ownerPair.revert.kept:peers.policy.assumedCaps");
    expect(b.textContent).toContain("ownerPair.revert.already:peers.policy.visibility");
    expect(q(el, '[data-owner-pair-revert-host="a"]')?.hasAttribute("data-complete")).toBe(true);
    expect(q(el, UNDONE)).toBeNull();
    // Nothing left to restore: where to adjust by hand.
    expect(q(el, "[data-owner-pair-adjust]")).not.toBeNull();
    const again = await mount();
    expect(q(again, '[data-owner-pair-revert-last="b"]')?.hasAttribute("data-complete")).toBe(false);
    expect(q(again, '[data-owner-pair-revert-last="a"]')?.hasAttribute("data-complete")).toBe(true);
    expect(q(again, UNDONE)).toBeNull();
  });

  it("a passing refusal: the retry sends the same request with the same action id", async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    const el = await mount();
    await click(el, UNDO);
    expect(q(el, '[data-owner-pair-revert-failed="a"]')).not.toBeNull();
    fx.st.a!.revertRefusal = null;
    await click(el, UNDO);
    const sent = sentTo("a");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sentTo("b")).toHaveLength(1);
    expect(q(el, UNDONE)).not.toBeNull();
  });

  it("an answer lost: the host's own summary of the record that was sent proves it", async () => {
    fx.st.a!.loseAnswer = 1;
    const el = await mount();
    await click(el, UNDO);
    expect(sentTo("a")).toHaveLength(1);
    expect(fx.st.a!.last).toMatchObject({ undoId: U_A, complete: true });
    expect(q(el, UNDONE)).not.toBeNull();
  });

  it("a record that changed between showing and the click: nothing is sent, it says so, then offers the new record", async () => {
    const el = await mount();
    fx.st.a!.undo = { undoId: U_NEW, epoch: E1, fields: ["exports"] };
    await click(el, UNDO);
    expect(fx.bodies).toEqual([]);
    expect(q(el, STALE)).not.toBeNull();
    expect(q(el, UNDONE)).toBeNull();
    // The page now shows the hosts' current records; a new click is the owner's decision about those.
    await click(el, UNDO);
    expect(fx.bodies).toMatchObject([{ host: "b", undoId: U_B }, { host: "a", undoId: U_NEW }]);
  });

  it("a record of another epoch, or a host without the capability: no restore, the hint instead", async () => {
    fx.st.a!.undo = { undoId: U_A, epoch: E2, fields: ["exports"] };
    fx.st.b!.undo = null;
    expect(q(await mount(), UNDO)).toBeNull();
    fx.st.b!.undo = { undoId: U_B, epoch: E1, fields: ["exports"] };
    fx.revertFeature = false;
    expect(q(await mount(), UNDO)).toBeNull();
    expect(fx.calls).toEqual([]);
  });

  it("the 联络 line (inline) does not offer the restore on its own", async () => {
    expect(q(await mount(true), UNDO)).toBeNull();
  });
});

describe("review 45c918d03: a restore stays the one that was clicked", () => {
  it("1a: A lost its answer and applied the preset again (U2) on the same epoch: the old restore does not take U2", async () => {
    fx.st.a!.loseAnswer = 1;
    const el = await mount();
    await click(el, UNDO);
    fx.st.a!.undo = { undoId: U_NEW, epoch: E1, fields: ["exports"] };
    fx.st.a!.own = true;
    await peersChanged();
    // The summary no longer proves A (a newer preset sits beside it): the old restore is offered again, for U_A only.
    expect(q(el, UNDONE)).toBeNull();
    await click(el, UNDO);
    expect(sentTo("a").map((x) => x.undoId)).toEqual([U_A]);
    expect(q(el, UNDONE)).toBeNull();
    expect(q(el, STALE)).not.toBeNull();
  });

  it("1b: A's answer unknown, then the hosts paired again (E2) with new records: nothing of E2 is restored", async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    const el = await mount();
    await click(el, UNDO);
    fx.st = { a: host(U_NEW, E2), b: host(U_E2, E2) };
    // The page has not reread yet: its restore is still the E1 one.
    await click(el, UNDO);
    expect(sentTo("a")).toHaveLength(1);
    expect(fx.bodies.filter((x) => (x as { epoch: string }).epoch === E2)).toEqual([]);
    expect(q(el, UNDONE)).toBeNull();
    expect(q(el, STALE)).not.toBeNull();
  });

  it("1c: the page showed E1, the hosts moved to E2 before the click: nothing is sent", async () => {
    const el = await mount();
    fx.st = { a: host(U_NEW, E2), b: host(U_E2, E2) };
    await click(el, UNDO);
    expect(fx.bodies).toEqual([]);
    expect(q(el, STALE)).not.toBeNull();
  });
});

describe("review 45c918d03: a restore ends the preset", () => {
  const presetRefusedOnA = async () => {
    // Not yet confirmed on A: 完成 runs confirm and the preset (B, then A, which refuses).
    fx.st = { a: { ...host(null), confirmed: false, presetRefusal: "owner_local_only" }, b: host(null) };
    const el = await mount();
    await click(el, "[data-owner-pair-button]");
    expect(q(el, '[data-owner-pair="presetFailed"]')).not.toBeNull();
    expect(q(el, "[data-owner-pair-retry]")).not.toBeNull();
    expect(fx.st.b!.own).toBe(true);
    return el;
  };

  it("R6 P3-4: an older host gets nothing and the message keeps 重试; once updated, 重试 runs the link", async () => {
    fx.st = { a: { ...host(null), confirmed: false, old: true }, b: host(null) };
    const el = await mount();
    await click(el, "[data-owner-pair-button]");
    expect(q(el, "[data-owner-pair-old-host]")?.getAttribute("data-owner-pair-old-host")).toBe("a");
    expect(fx.calls.filter((c) => c.endsWith(".preset"))).toEqual([]);
    fx.st.a!.old = false;
    await click(el, "[data-owner-pair-retry]");
    expect(fx.calls.filter((c) => c.endsWith(".preset")).sort()).toEqual(["a.preset", "b.preset"]);
    expect(q(el, "[data-owner-pair-old-host]")).toBeNull();
    expect(fx.st.a!.own && fx.st.b!.own).toBe(true);
  });

  it("2a: once a restore started, 重试 (the preset) is gone and B stays restored", async () => {
    const el = await presetRefusedOnA();
    await click(el, UNDO);
    expect(fx.calls.filter((c) => c === "b.revert")).toHaveLength(1);
    expect(q(el, "[data-owner-pair-retry]")).toBeNull();
    expect(fx.calls.filter((c) => c.endsWith(".preset"))).toEqual(["b.preset", "a.preset"]);
    expect(fx.st.b!.own).toBe(false);
  });

  it("2b: B tightened by hand after the preset: 重试 applies the preset only on A", async () => {
    const el = await presetRefusedOnA();
    fx.st.b!.own = false;
    fx.st.a!.presetRefusal = null;
    const before = fx.calls.length;
    await click(el, "[data-owner-pair-retry]");
    expect(fx.calls.slice(before).filter((c) => c.endsWith(".preset"))).toEqual(["a.preset"]);
    expect(fx.st.b!.own).toBe(false);
  });
});

describe("review 45c918d03: 已恢复 needs both hosts' proof", () => {
  it("3a: B kept a hand change, A finished from a second entry: neither entry says 已恢复", async () => {
    fx.st.b!.outcome = { ...ALL, visibility: "kept" };
    fx.st.a!.revertRefusal = "peer_unavailable";
    const first = await mount();
    await click(first, UNDO);
    fx.st.a!.revertRefusal = null;
    const second = await mount();
    await click(second, UNDO);
    expect(sentTo("a").at(-1)).toMatchObject({ undoId: U_A });
    expect(fx.st.a!.last).toMatchObject({ complete: true });
    await peersChanged();
    expect(q(first, UNDONE)).toBeNull();
    expect(q(second, UNDONE)).toBeNull();
    expect(q(second, '[data-owner-pair-revert-last="b"]')?.hasAttribute("data-complete")).toBe(false);
  });

  it("3b: E1 fully restored, then the hosts moved to E2 without records: the E1 success is not shown", async () => {
    const el = await mount();
    await click(el, UNDO);
    expect(q(el, UNDONE)).not.toBeNull();
    fx.st = { a: host(null, E2), b: host(null, E2) };
    await peersChanged();
    expect(q(el, UNDONE)).toBeNull();
    expect(q(el, "[data-owner-pair-revert-notice]")).toBeNull();
  });
});

describe("review 45c918d03: refusals that end a restore", () => {
  it("4a: idempotency_conflict, a missing permission or capability: not sent again", async () => {
    for (const code of ["idempotency_conflict", "device_scope_denied", "peer_feature_unsupported"]) {
      fx.st = { a: host(U_A), b: host(U_B) };
      fx.st.a!.revertRefusal = code;
      fx.bodies = [];
      const el = await mount();
      await click(el, UNDO);
      expect(sentTo("a")).toHaveLength(1);
      expect(q(el, '[data-owner-pair-revert-failed="a"]')).not.toBeNull();
      // The record is still there, but this restore ended: no button sends it again.
      expect(q(el, UNDO)).toBeNull();
    }
  });

  it("4b: A refused for a passing reason, then B no longer offers the restore: nothing more is sent", async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    const el = await mount();
    await click(el, UNDO);
    expect(q(el, UNDO)).not.toBeNull();
    fx.st.a!.revertRefusal = null;
    fx.revertFeature = false;
    await peersChanged();
    expect(q(el, UNDO)).toBeNull();
    expect(sentTo("a")).toHaveLength(1);
  });
});

describe("review cc9226e18: an old preset retry and a restore checked on both hosts", () => {
  it.each(["restored", "new epoch"])("an old preset retry after %s sends nothing", async (mode) => {
    fx.st = { a: { ...host(null), confirmed: false, presetRefusal: "owner_local_only" }, b: host(null) };
    const old = await mount();
    await click(old, "[data-owner-pair-button]");
    expect(q(old, "[data-owner-pair-retry]")).not.toBeNull();
    fx.st.a!.presetRefusal = null;
    if (mode === "restored") {
      await click(await mount(), UNDO);
      expect(fx.st.b!.last?.complete).toBe(true);
    } else {
      fx.st = { a: host(null, E2), b: host(null, E2) };
      await peersChanged();
    }
    fx.calls = [];
    if (q(old, "[data-owner-pair-retry]")) await click(old, "[data-owner-pair-retry]");
    expect(fx.calls).toEqual([]);
    // Withdrawn, and said so.
    expect(q(old, "[data-owner-pair-retry]")).toBeNull();
    expect(q(old, "[data-owner-pair-preset-ended]")).not.toBeNull();
  });

  it("an old preset retry before the page heard of the other round: the click rereads and sends nothing", async () => {
    fx.st = { a: { ...host(null), confirmed: false, presetRefusal: "owner_local_only" }, b: host(null) };
    const old = await mount();
    await click(old, "[data-owner-pair-button]");
    fx.st = { a: host(null, E2), b: host(null, E2) };
    fx.calls = [];
    await click(old, "[data-owner-pair-retry]");
    expect(fx.calls).toEqual([]);
    expect(q(old, "[data-owner-pair-retry]")).toBeNull();
  });

  it("B changed epoch while only A had a record", async () => {
    fx.st.b = host(null);
    const el = await mount();
    fx.st.b = host(null, E2);
    await click(el, UNDO);
    expect(fx.bodies).toEqual([]);
  });

  it("B withdraws the capability while the click's reread of A is still pending: nothing is sent", async () => {
    const el = await mount();
    let open = () => {};
    fx.gate = new Promise<void>((r) => (open = r));
    const b = q(el, UNDO)!;
    act(() => b.click());
    await settle();
    fx.revertFeature = false;
    act(() => roots.at(-1)!.root.render(h(OwnerPairAction, { a: "a", b: "b" })));
    fx.gate = null;
    open();
    await settle();
    expect(fx.bodies).toEqual([]);
    expect(q(el, '[data-owner-pair-revert-notice="unsupported"]')).not.toBeNull();
  });
});

describe("review 273f3fa57: an older read never stands in for a newer state", () => {
  it.each([true, false])("B restored elsewhere while the preset retry reads A (restored: %s)", async (restored) => {
    fx.st = { a: { ...host(null), confirmed: false, presetRefusal: "owner_local_only" }, b: host(null) };
    const old = await mount();
    await click(old, "[data-owner-pair-button]");
    fx.st.a!.presetRefusal = null;
    const second = await mount();
    let release = () => {};
    fx.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await click(old, "[data-owner-pair-retry]");
    fx.gate = null;
    if (restored) await click(second, UNDO);
    await peersChanged();
    expect(!!fx.st.b!.last).toBe(restored);
    fx.calls = [];
    release();
    await settle();
    expect(fx.calls).toEqual(restored ? [] : ["a.preset"]);
  });

  it.each([true, false])("B changes round while the restore reads A (changed: %s)", async (changed) => {
    fx.st.b = host(null);
    const el = await mount();
    let release = () => {};
    fx.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await click(el, UNDO);
    fx.gate = null;
    if (changed) fx.st.b = host(null, E2);
    await peersChanged();
    if (changed) expect(q(el, '[data-owner-pair-block="epochConflict"]')).not.toBeNull();
    expect(fx.calls).toEqual([]);
    release();
    await settle();
    expect(fx.calls).toEqual(changed ? [] : ["a.revert"]);
  });
});

describe("review d22c3a4de: a click overtaken by changes keeps what was pending", () => {
  const RETRY_D = "[data-owner-pair-retry]";
  const BEGIN_D = "[data-owner-pair-button]";
  const UNSETTLED = "[data-owner-pair-unsettled]";
  /** The click's read of A waits while a host reports a change and the page rereads, `times` times over. */
  const overtake = async (el: HTMLElement, sel: string, times = 3) => {
    const hold = () => {
      let release = () => {};
      fx.gate = new Promise<void>((r) => {
        release = r;
      });
      return release;
    };
    let open = hold();
    await click(el, sel);
    for (let i = 0; i < times; i++) {
      fx.gate = null;
      await peersChanged();
      const next = i + 1 < times ? hold() : null;
      open();
      await settle();
      if (next) open = next;
    }
    expect(q(el, "[data-owner-pair-step]")).toBeNull();
  };

  it.each(["a", "b"])("three overtaken reads of a preset retry after a refusal on %s: kept, said, then sent", async (side) => {
    fx.st = { a: { ...host(null), confirmed: false }, b: host(null) };
    fx.st[side]!.presetRefusal = "owner_local_only";
    const el = await mount();
    await click(el, BEGIN_D);
    fx.st[side]!.presetRefusal = null;
    fx.calls = [];
    await overtake(el, RETRY_D);
    expect(fx.calls).toEqual([]);
    expect(q(el, RETRY_D)).not.toBeNull();
    expect(q(el, UNSETTLED)).not.toBeNull();
    await click(el, RETRY_D);
    expect(fx.calls).toEqual(side === "a" ? ["a.preset"] : ["b.preset", "a.preset"]);
    expect(q(el, UNSETTLED)).toBeNull();
  });

  it("three overtaken reads of a restore retry: the same action id afterwards", async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    const el = await mount();
    await click(el, UNDO);
    fx.st.a!.revertRefusal = null;
    await overtake(el, UNDO);
    expect(sentTo("a")).toHaveLength(1);
    expect(q(el, UNDO)).not.toBeNull();
    expect(q(el, UNSETTLED)).not.toBeNull();
    expect(q(el, STALE)).toBeNull();
    await click(el, UNDO);
    expect(sentTo("a")[1]).toEqual(sentTo("a")[0]);
    expect(q(el, UNDONE)).not.toBeNull();
  });

  it("three overtaken reads of 完成确认: said, and the next click completes", async () => {
    fx.st = { a: { ...host(null), confirmed: false }, b: host(null) };
    const el = await mount();
    fx.calls = [];
    await overtake(el, BEGIN_D);
    expect(fx.calls).toEqual([]);
    expect(q(el, UNSETTLED)).not.toBeNull();
    await click(el, BEGIN_D);
    expect(fx.calls).toEqual(["a.confirm", "b.preset", "a.preset"]);
  });

  it("overtaken, then a real change (another entry restored B): the old retry still sends nothing", async () => {
    fx.st = { a: { ...host(null), confirmed: false, presetRefusal: "owner_local_only" }, b: host(null) };
    const el = await mount();
    await click(el, BEGIN_D);
    fx.st.a!.presetRefusal = null;
    await overtake(el, RETRY_D);
    await click(await mount(), UNDO);
    await peersChanged();
    // Ended, and only that is said (no 稍后重试 beside it).
    expect(q(el, "[data-owner-pair-preset-ended]")).not.toBeNull();
    expect(q(el, UNSETTLED)).toBeNull();
    fx.calls = [];
    if (q(el, RETRY_D)) await click(el, RETRY_D);
    expect(fx.calls).toEqual([]);
  });
});

describe("review 770ed5fed: a failed read never ends a restore that is still pending", () => {
  const UNSETTLED = "[data-owner-pair-unsettled]";
  /** A refused for a passing reason; B restored. The same request for A must go out again, whatever failed between. */
  const pendingOnA = async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    const el = await mount();
    await click(el, UNDO);
    fx.st.a!.revertRefusal = null;
    fx.st.a!.afterRevert = null;
    return el;
  };
  const sameRequestAfter = async (el: HTMLElement) => {
    expect(sentTo("a")).toHaveLength(1);
    expect(q(el, UNDO)).not.toBeNull();
    expect(q(el, STALE)).toBeNull();
    await click(el, UNDO);
    expect(sentTo("b")).toHaveLength(1);
    expect(sentTo("a")[1]).toEqual(sentTo("a")[0]);
    expect(q(el, UNDONE)).not.toBeNull();
  };

  it("a single failed read while retrying keeps the original request (review case)", async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    const el = await mount();
    await click(el, UNDO);
    fx.st.a!.revertRefusal = null;
    let fail!: () => void;
    fx.gate = new Promise<void>((_, reject) => {
      fail = () => reject(new Error("read timeout"));
    });
    await click(el, UNDO);
    fx.gate = null;
    fail();
    await settle();
    expect(sentTo("a")).toHaveLength(1);
    expect(q(el, UNDO)).not.toBeNull();
    await click(el, UNDO);
    expect(sentTo("b")).toHaveLength(1);
    expect(sentTo("a")[1]).toEqual(sentTo("a")[0]);
    expect(q(el, UNDONE)).not.toBeNull();
  });

  it("the read before the retry's send fails: nothing sent, said, then the same request", async () => {
    const el = await pendingOnA();
    fx.st.a!.failReads = 1;
    await click(el, UNDO);
    expect(q(el, UNSETTLED)).not.toBeNull();
    await sameRequestAfter(el);
  });

  it("a refresh from another entry fails while the retry waits: the restore stays", async () => {
    const el = await pendingOnA();
    fx.st.a!.failReads = 1;
    await peersChanged();
    await sameRequestAfter(el);
  });

  it("the page's reread right after A's first refusal fails: the restore stays", async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    fx.st.a!.afterRevert = () => {
      fx.st.a!.failReads = 1;
    };
    const el = await mount();
    await click(el, UNDO);
    fx.st.a!.revertRefusal = null;
    fx.st.a!.afterRevert = null;
    await sameRequestAfter(el);
  });

  it("three overtaken reads, then the last reread fails: the restore stays, one word only", async () => {
    const el = await pendingOnA();
    const hold = () => {
      let release = () => {};
      fx.gate = new Promise<void>((r) => {
        release = r;
      });
      return release;
    };
    let open = hold();
    await click(el, UNDO);
    for (let i = 0; i < 3; i++) {
      fx.gate = null;
      await peersChanged();
      // The next read of B is the 7th of this retry: the page's last reread (A's 6th is still held).
      if (i === 2) fx.st.b!.failReads = 1;
      const next = i < 2 ? hold() : null;
      open();
      await settle();
      if (next) open = next;
    }
    await peersChanged();
    expect(q(el, STALE)).toBeNull();
    await sameRequestAfter(el);
  });

  it("readable again and the record really changed: the old request is not sent", async () => {
    const el = await pendingOnA();
    fx.st.a!.failReads = 1;
    await click(el, UNDO);
    fx.st.a!.undo = { undoId: U_NEW, epoch: E1, fields: ["exports"] };
    await click(el, UNDO);
    expect(sentTo("a")).toHaveLength(1);
    expect(q(el, STALE)).not.toBeNull();
    expect(q(el, UNSETTLED)).toBeNull();
  });
});

describe("review 97871ede4: nothing is concluded unless both hosts were read in one refresh", () => {
  const UNREADABLE = "[data-owner-pair-unreadable]";
  const REREAD = "[data-owner-pair-reread]";

  it("a cached A and a newer B cannot prove both restored (review case)", async () => {
    await api("a").revertPeerOwnHost(IB, { epoch: E1, undoId: U_A, actionId: "prior-a" });
    const el = await mount();
    expect(q(el, UNDONE)).toBeNull();

    await api("a").applyPeerOwnHost();
    await api("b").revertPeerOwnHost(IA, { epoch: E1, undoId: U_B, actionId: "later-b" });
    fx.st.a!.failReads = 1;
    await peersChanged();
    expect(fx.st.a!.failReads).toBe(0);
    expect(fx.st.a!.own).toBe(true);
    expect(fx.st.a!.undo).not.toBeNull();
    expect(q(el, UNDONE)).toBeNull();

    await peersChanged();
    expect(q(el, UNDO)).not.toBeNull();
  });

  it("the same while said: which host could not be read, and 重新读取 brings the restore back", async () => {
    await api("a").revertPeerOwnHost(IB, { epoch: E1, undoId: U_A, actionId: "prior-a" });
    const el = await mount();
    await api("a").applyPeerOwnHost();
    await api("b").revertPeerOwnHost(IA, { epoch: E1, undoId: U_B, actionId: "later-b" });
    fx.st.a!.failReads = 1;
    await peersChanged();
    expect(q(el, UNREADABLE)?.getAttribute("data-owner-pair-unreadable")).toBe("a");
    expect(q(el, UNDONE)).toBeNull();
    expect(q(el, "[data-owner-pair-revert-last]")).toBeNull();
    await click(el, REREAD);
    expect(q(el, UNREADABLE)).toBeNull();
    expect(q(el, UNDO)).not.toBeNull();
    expect(fx.bodies.filter((x) => (x as { actionId: string }).actionId !== "prior-a" && (x as { actionId: string }).actionId !== "later-b")).toEqual([]);
  });

  it("a click's restore of B while another entry reapplies A, then A's reread fails: no 已恢复", async () => {
    await api("a").revertPeerOwnHost(IB, { epoch: E1, undoId: U_A, actionId: "prior-a" });
    const el = await mount();
    fx.st.b!.onRevert = async () => {
      fx.st.b!.onRevert = null;
      await api("a").applyPeerOwnHost();
      fx.st.a!.failReads = 1;
    };
    await click(el, UNDO);
    expect(sentTo("b")).toHaveLength(1);
    expect(fx.st.a!.own).toBe(true);
    expect(q(el, UNDONE)).toBeNull();
    expect(q(el, UNREADABLE)).not.toBeNull();
    await click(el, REREAD);
    expect(q(el, UNDONE)).toBeNull();
    expect(q(el, UNDO)).not.toBeNull();
  });

  it("the first read fails: said, with 重新读取, never a blank area", async () => {
    fx.st.a!.failReads = 1;
    const el = await mount();
    expect(q(el, UNREADABLE)).not.toBeNull();
    expect(q(el, REREAD)).not.toBeNull();
    await click(el, REREAD);
    expect(q(el, UNREADABLE)).toBeNull();
    expect(q(el, UNDO)).not.toBeNull();
  });

  it("a restore pending when a read fails: its button stays beside the word, and sends the same request", async () => {
    fx.st.a!.revertRefusal = "peer_unavailable";
    const el = await mount();
    await click(el, UNDO);
    fx.st.a!.revertRefusal = null;
    fx.st.a!.failReads = 1;
    await peersChanged();
    expect(q(el, UNREADABLE)).not.toBeNull();
    expect(q(el, UNDO)).not.toBeNull();
    await click(el, UNDO);
    expect(sentTo("a")[1]).toEqual(sentTo("a")[0]);
    expect(q(el, UNDONE)).not.toBeNull();
  });
});

describe("review 676559194: a new restore needs both hosts read", () => {
  it.each(["a", "b"])("an incomplete initial read of %s cannot define a new restore", async (side) => {
    fx.st[side]!.failReads = 1;
    const el = await mount();
    expect(q(el, "[data-owner-pair-unreadable]")).not.toBeNull();
    if (q(el, UNDO)) await click(el, UNDO);
    expect(fx.calls).toEqual([]);

    await click(el, "[data-owner-pair-reread]");
    expect(fx.calls).toEqual([]);
    await click(el, UNDO);
    expect(fx.calls).toEqual(["b.revert", "a.revert"]);
    expect(q(el, UNDONE)).not.toBeNull();
  });
});

describe("owner-pair P3 (reviews 676559194, backend 2de1e0af)", () => {
  it("the component given another pair of hosts starts afresh: the old pair's restore is not carried over", async () => {
    fx.st.b!.outcome = { ...ALL, visibility: "kept" };
    const el = await mount();
    await click(el, UNDO);
    expect(q(el, '[data-owner-pair-revert-host="b"]')).not.toBeNull();
    // The same element, now for the pair the other way round (another page of the same component).
    act(() => roots.at(-1)!.root.render(h(OwnerPairAction, { a: "b", b: "a" })));
    await settle();
    // Only what the hosts report now: their summaries, not the old page's answers.
    expect(q(el, "[data-owner-pair-revert-host]")).toBeNull();
    expect(q(el, '[data-owner-pair-revert-last="b"]')).not.toBeNull();
  });

  it("a 409 after a lost answer, while the host's summary shows this very record restored: shown as restored", async () => {
    fx.st.b!.outcome = { ...ALL, visibility: "kept" };
    fx.st.a!.loseAnswer = 1;
    const el = await mount();
    await click(el, UNDO);
    expect(q(el, '[data-owner-pair-revert-failed="a"]')).not.toBeNull();
    // A's replay receipt is gone (replaced); the same request now meets the consumed record.
    fx.st.a!.receipts.clear();
    await click(el, UNDO);
    expect(sentTo("a")).toHaveLength(2);
    expect(sentTo("a")[1]).toEqual(sentTo("a")[0]);
    expect(q(el, '[data-owner-pair-revert-failed="a"]')).toBeNull();
    const line = q(el, '[data-owner-pair-revert-host="a"]');
    expect(line?.hasAttribute("data-summary")).toBe(true);
    expect(line?.hasAttribute("data-complete")).toBe(true);
  });

  it("a 409 whose host's summary is of another record: the refusal stands", async () => {
    fx.st.b!.outcome = { ...ALL, visibility: "kept" };
    fx.st.a!.loseAnswer = 1;
    const el = await mount();
    await click(el, UNDO);
    // A later restore of another record on A replaced both the receipt and the summary.
    fx.st.a!.receipts.clear();
    fx.st.a!.last = { epoch: E1, undoId: U_NEW, complete: true };
    await click(el, UNDO);
    expect(q(el, '[data-owner-pair-revert-failed="a"]')).not.toBeNull();
  });
});
