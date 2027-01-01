// @vitest-environment jsdom
// Profile card quota from another host (owner 2026-11-06, display only; per window since the 2026-12-16
// claude-peer-quota contract): a same-account peer window stands in where this host's is not current, only when
// fresh (≤ 15 min, not in the future, not stale or failed, before its reset) and in the same cycle; labelled with host
// + age beside this host's own reason; the store's `quotas` stay this host's. Covers the contract's acceptance list:
// first local request failing, 5h fine but 7d missing, same account in another cycle, out-of-order windows, an old
// snapshot expiring while shown, mixed versions, offline + reconnect, access revoked, and the login diagnostic.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileItem, QuotaGauge } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({
  peerGauges: [] as unknown[],
  /** This host's `profileQuotaDetail` answer (or an Error to throw). */
  detail: null as unknown,
  /** The peer's cache-only answer. */
  peerDetail: null as unknown,
  quotaCalls: [] as { host: string; profile: string }[],
  detailCalls: [] as { host: string; profile: string; cacheOnly: boolean }[],
  peers: [] as { hostId: string; hostName: string; profile: { name: string }; connected: boolean }[],
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {},
  apiFor: (host: string) => ({
    profileQuota: async (profile: string) => (fx.quotaCalls.push({ host, profile }), fx.peerGauges),
    profileQuotaDetail: async (profile: string, options?: { cacheOnly?: boolean }) => {
      fx.detailCalls.push({ host, profile, cacheOnly: options?.cacheOnly === true });
      const answer = host === "eva" ? fx.detail : fx.peerDetail;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  }),
  bridge: { on: () => () => {} },
  onEvent: () => () => {},
  cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/lib/profileAccountLinks", () => ({ useProfileAccountLinks: () => ({ self: null, peers: fx.peers, targets: [], refresh: async () => {} }) }));

const { cardQuota, claudeLoginProblem, localQuotaReason, peerWindowValidUntil, quotaAge, quotaDetailReason, useCardQuota } = await import("../src/renderer/src/lib/quotaPeer");
const { resetQuotaReads } = await import("../src/renderer/src/lib/quotaReads");
const { nextQuotaReset, quotaGaugeNow, quotaPastReset, quotaUsable } = await import("../src/renderer/src/lib/quota");
const { useApp } = await import("../src/renderer/src/store");

const NOW = Date.UTC(2026, 10, 6, 5, 0, 0);
const S = NOW / 1000;
const win = (id: string, label: string, remaining: number | null, resetAt: number | null, extra: Partial<QuotaGauge> = {}): QuotaGauge =>
  ({ id, label: "Claude", kind: "window", remainingPercent: remaining, balance: null, resetAt, windowLabel: label, observedAt: S - 180, stale: false, ...extra });
const claude = (gauges: QuotaGauge[] | undefined, failed = false) => ({ gauges, failed, claude: true });

describe("quota past reset (one helper)", () => {
  it("turns a window past its reset unknown and leaves balances and future windows alone", () => {
    const past = win("claude-0", "5h", 22, S - 1);
    expect(quotaPastReset(past, NOW)).toBe(true);
    expect(quotaGaugeNow(past, NOW)).toMatchObject({ remainingPercent: null, resetAt: null });
    const future = win("claude-1", "7d", 5, S + 4920);
    expect(quotaGaugeNow(future, NOW)).toBe(future);
    const balance: QuotaGauge = { id: "b", label: "¥", kind: "balance", remainingPercent: null, balance: "12", resetAt: S - 10, windowLabel: null, observedAt: S, stale: false };
    expect(quotaGaugeNow(balance, NOW)).toBe(balance);
    expect(nextQuotaReset([past, future], NOW)).toBe((S + 4920) * 1000);
  });

  it("a reading is usable only with a current, error-free, unexpired gauge", () => {
    expect(quotaUsable(undefined, NOW)).toBe(false);
    expect(quotaUsable([], NOW)).toBe(false);
    expect(quotaUsable([win("a", "5h", 50, S - 1)], NOW)).toBe(false);
    expect(quotaUsable([win("a", "5h", 50, S + 60, { stale: true })], NOW)).toBe(false);
    expect(quotaUsable([win("a", "5h", 50, S + 60, { error: "HTTP 401" })], NOW)).toBe(false);
    expect(quotaUsable([win("a", "5h", 50, S - 1), win("b", "7d", 5, S + 60)], NOW)).toBe(true);
  });
});

describe("peer window freshness", () => {
  it("counts a window for 15 minutes after it was observed, never past its reset", () => {
    expect(peerWindowValidUntil(win("a", "5h", 50, S + 15720), S)).toBe(S - 180 + 900);
    expect(peerWindowValidUntil(win("a", "5h", 50, S + 100, { observedAt: S - 10 }), S)).toBe(S + 100);
  });

  it("refuses old, future, missing, stale, failed and empty readings", () => {
    expect(peerWindowValidUntil(win("a", "5h", 50, S + 15720, { observedAt: S - 901 }), S)).toBeNull();
    expect(peerWindowValidUntil(win("a", "5h", 50, S + 15720, { observedAt: S + 600 }), S)).toBeNull();
    expect(peerWindowValidUntil(win("a", "5h", 50, S + 15720, { observedAt: null }), S)).toBeNull();
    expect(peerWindowValidUntil(win("a", "5h", 50, S + 15720, { stale: true }), S)).toBeNull();
    expect(peerWindowValidUntil(win("a", "5h", 50, S + 15720, { error: "HTTP 401" }), S)).toBeNull();
    expect(peerWindowValidUntil(win("a", "5h", null, S + 15720), S)).toBeNull();
    expect(peerWindowValidUntil(win("a", "5h", 50, null), S)).toBeNull();
    expect(peerWindowValidUntil(win("a", "5h", 50, S - 1), S)).toBeNull();
  });
});

describe("card quota choice (Claude, per window)", () => {
  const peerOk = { hostId: "remote", hostName: "Remote", gauges: [win("claude-0", "5h", 93, S + 15720), win("claude-1", "7d", 16, S + 4320)] };

  it("this host's windows win whenever current, even when a peer's is newer", () => {
    const local = [win("claude-0", "5h", 40, S + 15720, { observedAt: S - 600 }), win("claude-1", "7d", 16, S + 4320)];
    const view = cardQuota(claude(local), [{ ...peerOk, gauges: peerOk.gauges.map((g) => ({ ...g, observedAt: S })) }], NOW);
    expect(view.peers).toEqual([]);
    expect(view.borrowed).toEqual({});
    expect(view.gauges?.[0]?.remainingPercent).toBe(40);
  });

  it("this host's first request failed: the peer's windows fill in, with the failure beside them", () => {
    const view = cardQuota(claude(undefined, true), [peerOk], NOW, { kind: "error", text: "connect ECONNREFUSED" });
    expect(view.gauges?.map((g) => [g.windowLabel, g.remainingPercent])).toEqual([["5h", 93], ["7d", 16]]);
    expect(view.peers).toEqual([{ hostId: "remote", hostName: "Remote", observedAt: S - 180, windows: null }]);
    expect(view.localReason).toEqual({ kind: "error", text: "connect ECONNREFUSED" });
    // Still loading (no answer yet, no failure): nothing is borrowed.
    expect(cardQuota(claude(undefined), [peerOk], NOW)).toMatchObject({ gauges: undefined, peers: [] });
  });

  it("5h read fine but 7d missing: only 7d is borrowed and named", () => {
    const view = cardQuota(claude([win("claude-0", "5h", 40, S + 15720)]), [peerOk], NOW);
    expect(view.gauges?.map((g) => [g.id, g.remainingPercent])).toEqual([["claude-0", 40], ["peer-7d", 16]]);
    expect(Object.keys(view.borrowed)).toEqual(["peer-7d"]);
    expect(view.peers[0]?.windows).toEqual(["7d"]);
    expect(view.localReason).toEqual({ kind: "missing", windows: ["7d"] });
  });

  it("the same account in another cycle is not borrowed", () => {
    // This host's 7d cycle still runs (stale reading): the peer's 7d resets a day later.
    const local = [win("claude-0", "5h", 40, S + 15720), win("claude-1", "7d", 50, S + 4320, { stale: true })];
    const later = { ...peerOk, gauges: [win("claude-1", "7d", 90, S + 4320 + 86_400)] };
    expect(cardQuota(claude(local), [later], NOW).borrowed).toEqual({});
    // This host's 5h is past its reset: a peer reading observed before that reset belongs to the old cycle.
    const past = [win("claude-0", "5h", 40, S - 60, { observedAt: S - 4000 }), win("claude-1", "7d", 16, S + 4320)];
    const before = { ...peerOk, gauges: [win("claude-0", "5h", 93, S + 17_940, { observedAt: S - 180 })] };
    expect(cardQuota(claude(past), [before], NOW).borrowed).toEqual({});
    const after = { ...peerOk, gauges: [win("claude-0", "5h", 93, S + 17_940, { observedAt: S - 30 })] };
    expect(Object.keys(cardQuota(claude(past), [after], NOW).borrowed)).toEqual(["claude-0"]);
    // Nothing read here: the observation must lie inside the window ending at its reset.
    const outside = { ...peerOk, gauges: [win("claude-0", "5h", 93, S + 18_000 + 600, { observedAt: S - 180 })] };
    expect(cardQuota(claude([]), [outside], NOW).borrowed).toEqual({});
  });

  it("windows match by label, not by position", () => {
    const local = [win("claude-0", "5h", 70, S + 15720, { stale: true }), win("claude-1", "7d", 70, S + 4320, { stale: true })];
    const swapped = { ...peerOk, gauges: [win("claude-0", "7d", 16, S + 4320), win("claude-1", "5h", 93, S + 15720)] };
    const view = cardQuota(claude(local), [swapped], NOW);
    expect(view.gauges?.map((g) => [g.id, g.windowLabel, g.remainingPercent])).toEqual([["claude-0", "5h", 93], ["claude-1", "7d", 16]]);
  });

  it("duplicate windows and peers that disagree on the cycle stay unknown", () => {
    const dup = { ...peerOk, gauges: [win("claude-0", "5h", 93, S + 15720), win("claude-1", "5h", 10, S + 15720)] };
    expect(cardQuota(claude([]), [dup], NOW).borrowed).toEqual({});
    const other = { hostId: "secondary", hostName: "secondary", gauges: [win("claude-0", "5h", 50, S + 15720 + 600, { observedAt: S - 60 })] };
    expect(cardQuota(claude([]), [{ ...peerOk, gauges: [peerOk.gauges[0]!] }, other], NOW).borrowed).toEqual({});
  });

  it("picks the newest fresh peer and reports when it expires", () => {
    const older = { hostId: "secondary", hostName: "secondary", gauges: peerOk.gauges.map((g) => ({ ...g, observedAt: S - 600 })) };
    const view = cardQuota(claude([]), [older, peerOk], NOW);
    expect(view.peers.map((p) => p.hostId)).toEqual(["remote"]);
    expect(view.changesAt).toBe((S - 180 + 900) * 1000);
  });

  it("names the local reason: gauge errors, stale age, nothing read", () => {
    expect(localQuotaReason([win("a", "5h", null, null, { error: "HTTP 429", stale: true })], NOW, null)).toEqual({ kind: "error", text: "Claude 5h: HTTP 429" });
    expect(localQuotaReason([win("a", "5h", 70, S + 60, { stale: true, observedAt: S - 7200 })], NOW, null)).toEqual({ kind: "stale", observedAt: S - 7200 });
    expect(localQuotaReason([], NOW, null)).toEqual({ kind: "none" });
    expect([quotaAge(S - 20, NOW), quotaAge(S - 180, NOW), quotaAge(S - 7300, NOW), quotaAge(S - 200_000, NOW)]).toEqual(["<1m", "3m", "2h", "2d"]);
  });
});

describe("other profiles (whole card)", () => {
  const gpt = (gauges: QuotaGauge[]) => ({ gauges, claude: false });
  it("borrows a usable fresh peer reading as a whole; an old one is not shown", () => {
    const local = [win("codex-0", "5h", 50, S + 600, { stale: true })];
    const fresh = { hostId: "remote", hostName: "Remote", gauges: [win("codex-0", "5h", 80, S + 600), win("codex-1", "7d", 20, S + 9000)] };
    expect(cardQuota(gpt(local), [fresh], NOW).peers[0]).toMatchObject({ hostId: "remote", windows: null });
    const old = { ...fresh, gauges: fresh.gauges.map((g) => ({ ...g, observedAt: S - 3600 })) };
    expect(cardQuota(gpt(local), [old], NOW).peers).toEqual([]);
  });
});

describe("this host's login diagnostic", () => {
  it("claude_quota_login_required: the account has no login on this host", () => {
    const detail = { source: "claude", gauges: [], nativeQuota: { lastErrorCode: "claude_quota_login_required", lastError: "no access token", loginDiagnostic: null } };
    expect(quotaDetailReason(detail)).toEqual({ kind: "loginRequired" });
    expect(claudeLoginProblem(detail)).toBe("required");
  });
  it("an observed expiry stays loginExpired; an unknown code is shown as it is", () => {
    expect(claudeLoginProblem({ source: "claude", gauges: [], nativeQuota: { loginDiagnostic: "loginExpired" } })).toBe("expired");
    expect(quotaDetailReason({ source: "claude", gauges: [], nativeQuota: { lastErrorCode: "claude_quota_weird", lastError: null } })).toEqual({ kind: "error", text: "claude_quota_weird", code: "claude_quota_weird" });
    expect(quotaDetailReason({ source: "claude", gauges: [], nativeQuota: { lastErrorCode: "x_y", lastError: "HTTP 500" } })).toEqual({ kind: "error", text: "HTTP 500 (x_y)", code: "x_y" });
    expect(claudeLoginProblem({ source: "claude", gauges: [], nativeQuota: { loginDiagnostic: "loginExpiring" } })).toBeNull();
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const profile = { id: "p-eva", name: "Ceobe", cliKind: "claude" } as ProfileItem;
let host: HTMLDivElement, root: Root, seen: ReturnType<typeof useCardQuota> | null;
function Probe() { seen = useCardQuota("eva", profile); return null; }
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const peerHosts = (features: string[], epoch = "e1") => useApp.setState({
  byHost: { remote: { features: new Set(features) } },
  hosts: { active: "eva", hosts: [{ id: "eva", conn: { epoch: "l1" } }, { id: "remote", conn: { epoch } }] },
} as never);
const CACHE = "profile-quota-cache-only";
const loginMissing = { source: "claude", gauges: [], nativeQuota: { lastErrorCode: "claude_quota_login_required", lastError: "no access token" } };

describe("useCardQuota", () => {
  let savedState: ReturnType<typeof useApp.getState>;
  beforeEach(() => {
    savedState = useApp.getState();
    resetQuotaReads();
    fx.quotaCalls.length = 0;
    fx.detailCalls.length = 0;
    fx.peers = [{ hostId: "remote", hostName: "Remote", profile: { name: "Ceobe" }, connected: true }];
    fx.peerGauges = [win("claude-0", "5h", 93, S + 15720), win("claude-1", "7d", 16, S + 4320)];
    fx.detail = loginMissing;
    fx.peerDetail = { source: "claude", gauges: fx.peerGauges, nativeQuota: {} };
    seen = null;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); useApp.setState(savedState, true); });

  it("old peer host (no cacheOnly): the full read, shown without ever entering the store's quotas", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    peerHosts([]);
    const local = [win("claude-0", "5h", 78, S - 600, { stale: true, observedAt: S - 4000 }), win("claude-1", "7d", 16, S + 4320, { stale: true })];
    useApp.setState({ selectedHost: "eva", quotas: { Ceobe: local } } as never);
    const before = structuredClone(useApp.getState().quotas);
    await act(async () => root.render(h(Probe)));
    await flush();
    expect(fx.quotaCalls).toEqual([{ host: "remote", profile: "Ceobe" }]);
    expect(fx.detailCalls).toEqual([{ host: "eva", profile: "Ceobe", cacheOnly: false }]);
    expect(seen?.peers[0]?.hostName).toBe("Remote");
    expect(seen?.gauges?.map((g) => g.remainingPercent)).toEqual([93, 16]);
    expect(seen?.login).toBe("required");
    // Auto-pick, the quota wall, the composer and alerts read store.quotas: still this host's own, unusable reading.
    expect(useApp.getState().quotas).toEqual(before);
    expect(quotaUsable(useApp.getState().quotas.Ceobe)).toBe(false);
  });

  it("new peer host: reads its snapshot with cacheOnly, never the full read", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    peerHosts([CACHE]);
    useApp.setState({ selectedHost: "eva", quotas: {} } as never);
    fx.detail = new Error("connect ECONNREFUSED");
    await act(async () => root.render(h(Probe)));
    await flush();
    expect(fx.quotaCalls).toEqual([]);
    expect(fx.detailCalls).toContainEqual({ host: "remote", profile: "Ceobe", cacheOnly: true });
    // First local request failed: no store gauges, yet the peer fills in, with the failure beside it.
    expect(seen?.gauges?.map((g) => g.remainingPercent)).toEqual([93, 16]);
    expect(seen?.localReason).toEqual({ kind: "error", text: "connect ECONNREFUSED" });
    expect(seen?.retry).not.toBeNull();
    expect(useApp.getState().quotas).toEqual({});
  });

  it("an old snapshot turns unknown when its 15 minutes pass while shown", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["setTimeout", "clearTimeout", "Date"] });
    peerHosts([CACHE]);
    fx.peerDetail = { source: "claude", gauges: [win("claude-0", "5h", 93, S + 15720, { observedAt: S - 880 })], nativeQuota: {} };
    useApp.setState({ selectedHost: "eva", quotas: {} } as never);
    await act(async () => root.render(h(Probe)));
    await flush();
    expect(seen?.gauges?.map((g) => g.remainingPercent)).toEqual([93]);
    await act(async () => { vi.advanceTimersByTime(21_000); });
    await flush();
    expect(seen?.gauges).toEqual([]);
    expect(seen?.peers).toEqual([]);
  });

  it("offline peer: its last reading stays within validity; a reconnect re-reads at once", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    peerHosts([CACHE], "e1");
    useApp.setState({ selectedHost: "eva", quotas: {} } as never);
    await act(async () => root.render(h(Probe)));
    await flush();
    const reads = () => fx.detailCalls.filter((c) => c.host === "remote").length;
    expect(reads()).toBe(1);
    fx.peers = [{ ...fx.peers[0]!, connected: false }];
    await act(async () => root.render(h(Probe)));
    await flush();
    expect(seen?.peers[0]?.hostId).toBe("remote");
    expect(reads()).toBe(1);
    // Back online with a new connection: read again despite the rate limit.
    fx.peers = [{ ...fx.peers[0]!, connected: true }];
    await act(async () => peerHosts([CACHE], "e2"));
    await flush();
    expect(reads()).toBe(2);
  });

  it("access revoked or the account link changed: the borrowed reading leaves with the peer", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    peerHosts([CACHE]);
    useApp.setState({ selectedHost: "eva", quotas: {} } as never);
    await act(async () => root.render(h(Probe)));
    await flush();
    expect(seen?.peers).toHaveLength(1);
    fx.peers = [];
    await act(async () => root.render(h(Probe)));
    expect(seen?.peers).toEqual([]);
    expect(seen?.borrowed).toEqual({});
    expect(seen?.login).toBe("required");
  });

  it("a current local reading loads no peer, and turns unknown when its reset passes", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["setTimeout", "clearTimeout", "Date"] });
    peerHosts([CACHE]);
    useApp.setState({ selectedHost: "eva", quotas: { Ceobe: [win("claude-0", "5h", 22, S + 2), win("claude-1", "7d", 16, S + 4320)] } } as never);
    await act(async () => root.render(h(Probe)));
    expect(seen?.peers).toEqual([]);
    expect(seen?.gauges?.[0]?.remainingPercent).toBe(22);
    expect(fx.quotaCalls).toEqual([]);
    expect(fx.detailCalls).toEqual([]);
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(seen?.gauges?.[0]).toMatchObject({ remainingPercent: null, resetAt: null });
    expect(seen?.gauges?.[1]?.remainingPercent).toBe(16);
  });
});
