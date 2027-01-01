// Same-owner pairing of two of the owner's hosts (lib/ownerPair; owner 2026-12-16): where two hosts stand, what one
// gesture does about it (link / upgrade / finish) and why it waits, the order of the steps on each host, the address
// fallback, and the main-side bodies (sameOwnerInstanceId, epoch).
import { describe, expect, it } from "vitest";
import { OWNER_PAIR_FEATURE, OWNER_PAIR_UPGRADE_PEER_FEATURE, PEER_OWN_HOST_FEATURE, ownerPairEpochBody, ownerPairUpgradeBody, ownHostRevertBody, PEER_OWN_HOST_REVERT_FEATURE, peerAddBody, peerInviteBody, PEER_POLICY_DEFAULT, type PeerView } from "../src/shared/peers";
import { inviteUrlOrder, newRevertActionId, revertCheck, revertDone, revertPending, revertTargets, sendRevert, startRevert, isOwnHostPolicy, keptUpgradeEpoch, linkMyHosts, OWNER_PAIR_CODES, ownerPairView, pendingEpoch, runOwnerPair, upgradeEpochKey, type EpochStorage, type OwnerPairEnd } from "../src/renderer/src/lib/ownerPair";
import { en as enMessages, zhCN as zhMessages } from "../src/renderer/src/lib/ownerPairMessages";

const IA = "ci-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const IB = "ci-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const EPOCH = "5f0c2a7e-3b1d-4c8e-9a6f-2d4b7e1c0a93";
const FEATURES = new Set([OWNER_PAIR_FEATURE]);
/** A record whose link negotiated the r337 upgrade route. */
const UP = { features: { declared: [OWNER_PAIR_UPGRADE_PEER_FEATURE], negotiated: [OWNER_PAIR_UPGRADE_PEER_FEATURE] } };

/** A host with cutex R6 reports the review in force on every record. */
const R6 = { effectiveReview: { review: "always" as const, source: "pairingDefault" } };
function record(id: string, over: Partial<PeerView> = {}): PeerView {
  return { id, instanceId: id, label: "x", hostId: "X", platform: "linux", urls: [], enabled: true, state: "online", policy: structuredClone(PEER_POLICY_DEFAULT), ...R6, ...over };
}
/** The three fields the R6 one-gesture link writes (review, accept and the rights stay). */
const LINKED = { inbound: { ...structuredClone(PEER_POLICY_DEFAULT.inbound), exports: [{ all: true as const }], tellWake: true }, outbound: { visibility: "all" as const } };
function end(hostId: string, instanceId: string, peers: PeerView[] | null | undefined, over: Partial<OwnerPairEnd> = {}): OwnerPairEnd {
  return { hostId, label: hostId.toUpperCase(), connected: true, instanceId, features: FEATURES, owner: true, peers, ...over };
}
const ends = (atA: Partial<PeerView> | null, atB: Partial<PeerView> | null, over: Partial<OwnerPairEnd> = {}) =>
  [end("a", IA, atA ? [record(IB, atA)] : [], over), end("b", IB, atB ? [record(IA, atB)] : [], over)] as const;

describe("ownerPairView", () => {
  it("no record on either host: link in one gesture", () => {
    const v = ownerPairView(...ends(null, null));
    expect(v).toMatchObject({ status: "none", action: "link", block: null });
  });

  it("an ordinary pairing (no epoch) waits until both records negotiated the upgrade route", () => {
    expect(ownerPairView(...ends({}, {}))).toMatchObject({ status: "ordinary", action: "upgrade", block: "upgradePending" });
    expect(ownerPairView(...ends(UP, {}, { features: HOSTS_UP }))).toMatchObject({ block: "upgradePending" });
    // Negotiated on both links but a host without the Management feature: still waits.
    expect(ownerPairView(...ends(UP, UP))).toMatchObject({ block: "upgradePending" });
    expect(ownerPairView(...ends(UP, UP, { features: HOSTS_UP }))).toMatchObject({ status: "ordinary", action: "upgrade", block: null });
  });

  it("one epoch on both sides with a confirmation missing: finish with that epoch", () => {
    const v = ownerPairView(...ends({ ownerPairEpoch: EPOCH, ownerPairConfirmed: true }, { ownerPairEpoch: EPOCH, ownerPairConfirmed: false }));
    expect(v).toMatchObject({ status: "unconfirmed", action: "finish", block: null });
    expect(pendingEpoch(v)).toBe(EPOCH);
  });

  it("both confirmed: paired, no action; a link that is down says offline", () => {
    const paired = { ownerPairEpoch: EPOCH, ownerPairConfirmed: true };
    expect(ownerPairView(...ends(paired, paired))).toMatchObject({ status: "paired", action: null, block: null, offline: false });
    expect(ownerPairView(...ends({ ...paired, state: "unreachable" }, paired)).offline).toBe(true);
  });

  it("a record on one host only (removed on the other) is never fixed by deleting it here", () => {
    expect(ownerPairView(...ends({}, null))).toMatchObject({ status: "oneSided", action: null, block: "oneSided" });
    expect(ownerPairView(...ends({ state: "removedByPeer" }, {}))).toMatchObject({ status: "oneSided", block: "oneSided" });
  });

  it("says why it waits: not connected, not owner, older cutex, turned-off link", () => {
    const [a, b] = ends(null, null);
    expect(ownerPairView(a, { ...b, connected: false }).block).toBe("notConnected");
    expect(ownerPairView(a, { ...b, owner: false }).block).toBe("notOwner");
    expect(ownerPairView(a, { ...b, features: new Set() }).block).toBe("needsUpgrade");
    expect(ownerPairView(...ends({ ...UP, enabled: false, state: "disabled" }, UP, { features: HOSTS_UP })).block).toBe("peerDisabled");
    // Still reading: no verdict yet.
    expect(ownerPairView(a, { ...b, peers: undefined })).toMatchObject({ status: "unknown", block: null, action: null });
  });
});

describe("inviteUrlOrder", () => {
  it("tries the preferred remote address first and loopback last", () => {
    expect(inviteUrlOrder(["http://127.0.0.1:24270", "http://100.64.0.2:24270", "http://h.tail.ts.net:24270"])).toEqual(["http://100.64.0.2:24270", "http://h.tail.ts.net:24270", "http://127.0.0.1:24270"]);
    expect(inviteUrlOrder(["http://127.0.0.1:24270"])).toEqual(["http://127.0.0.1:24270"]);
  });
});

type Call = [host: string, method: string, ...args: unknown[]];
type Script = Partial<Record<string, (host: string, ...args: unknown[]) => unknown>>;
/** Stand-in hosts: each call is recorded; a script entry (`host.method` or `method`) answers, else `{ok: true}`. */
function fakeApis(script: Script) {
  const calls: Call[] = [];
  const api = (host: string) => {
    const call = (method: string) => async (...args: unknown[]) => {
      calls.push([host, method, ...args]);
      const f = script[`${host}.${method}`] ?? script[method];
      if (f) return f(host, ...args);
      if (method === "getSettings") return { peers: { enabled: true } };
      const other = host === "a" ? IB : IA;
      // R6: the host lists its record of the other; own-host with source ownerPair answers the link it wrote.
      if (method === "peers") return { peers: [record(other)] };
      if (method === "applyPeerOwnHost") return { ok: true, value: { peer: record(other, { policy: structuredClone(LINKED) }), ownHost: { applied: true, verified: true, source: args[1] === "ownerPair" ? "ownerPair" : "manual" } } };
      return { ok: true, value: {} };
    };
    return Object.fromEntries(["peers", "getSettings", "patchPeersSettings", "createPeerInvite", "addPeer", "confirmOwnerPair", "upgradeOwnerPair", "applyPeerOwnHost", "patchPeer", "revertPeerOwnHost"].map((m) => [m, call(m)])) as never;
  };
  return { calls, a: api("a"), b: api("b") };
}
const writes = (calls: Call[]) => calls.filter((c) => c[1] !== "getSettings" && c[1] !== "peers").map((c) => `${c[0]}.${c[1]}`);
const PRESET = new Set([OWNER_PAIR_FEATURE, PEER_OWN_HOST_FEATURE, OWNER_PAIR_UPGRADE_PEER_FEATURE]);
const HOSTS_UP = new Set([OWNER_PAIR_FEATURE, OWNER_PAIR_UPGRADE_PEER_FEATURE]);
const linkScript: Script = {
  createPeerInvite: () => ({ ok: true, value: { code: "K7QM-4TXP", urls: ["http://127.0.0.1:24270", "http://100.64.0.2:24270"] } }),
  addPeer: () => ({ ok: true, value: record(IA, { ownerPairEpoch: EPOCH, ownerPairConfirmed: false }) }),
};

describe("linkMyHosts", () => {
  it("link: turn cross-host on where off, invite on A naming B, join on B naming A, confirm B then A, preset B then A", async () => {
    const [A, B] = ends(null, null, { features: PRESET });
    const steps: string[] = [];
    const f = fakeApis({ ...linkScript, "a.getSettings": () => ({ peers: { enabled: false } }) });
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b }, { onStep: (s) => steps.push(s) })).toEqual({ ok: true, epoch: EPOCH, preset: "applied" });
    expect(steps).toEqual(["enable", "pair", "confirm", "preset"]);
    expect(writes(f.calls)).toEqual(["a.patchPeersSettings", "a.createPeerInvite", "b.addPeer", "b.confirmOwnerPair", "a.confirmOwnerPair", "b.applyPeerOwnHost", "a.applyPeerOwnHost"]);
    expect(f.calls.find((c) => c[1] === "createPeerInvite")).toEqual(["a", "createPeerInvite", { sameOwnerInstanceId: IB }]);
    expect(f.calls.find((c) => c[1] === "addPeer")).toEqual(["b", "addPeer", { url: "http://100.64.0.2:24270", code: "K7QM-4TXP", sameOwnerInstanceId: IA }]);
    expect(f.calls.filter((c) => c[1] === "confirmOwnerPair").map((c) => c.slice(2))).toEqual([[IA, EPOCH], [IB, EPOCH]]);
  });

  it("without the preset on a host the pairing still completes and says so", async () => {
    const [A, B] = ends(null, null);
    const f = fakeApis(linkScript);
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b })).toEqual({ ok: true, epoch: EPOCH, preset: "unsupported" });
    expect(f.calls.some((c) => c[1] === "applyPeerOwnHost")).toBe(false);
  });

  it("an unreachable address moves on to the next one; another refusal stops with its step, host and code", async () => {
    const [A, B] = ends(null, null);
    let tries = 0;
    const f = fakeApis({
      createPeerInvite: () => ({ ok: true, value: { code: "K7QM-4TXP", urls: ["http://100.64.0.2:24270", "http://127.0.0.1:24270"] } }),
      addPeer: () => (++tries === 1 ? { ok: false, error: { code: "peer_unreachable", message: "timeout" } } : { ok: true, value: record(IA, { ownerPairEpoch: EPOCH }) }),
    });
    expect((await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b })).ok).toBe(true);
    expect(f.calls.filter((c) => c[1] === "addPeer").map((c) => (c[2] as { url: string }).url)).toEqual(["http://100.64.0.2:24270", "http://127.0.0.1:24270"]);

    const g = fakeApis({ ...linkScript, addPeer: () => ({ ok: false, error: { code: "full_owner_pair_required", message: "owner" } }) });
    expect(await linkMyHosts({ end: A, api: g.a }, { end: B, api: g.b })).toEqual({ ok: false, epoch: null, failure: { step: "pair", call: "join", hostId: "b", code: "full_owner_pair_required", message: "owner" } });
    expect(g.calls.filter((c) => c[1] === "addPeer")).toHaveLength(1);
    expect(g.calls.some((c) => c[1] === "confirmOwnerPair")).toBe(false);
  });

  it("a join without an epoch is not confirmed; an invite without any address says where to add one", async () => {
    const [A, B] = ends(null, null);
    const f = fakeApis({ ...linkScript, addPeer: () => ({ ok: true, value: record(IA) }) });
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b })).toMatchObject({ ok: false, failure: { code: "owner_pair_mismatch", call: "join" } });
    expect(f.calls.some((c) => c[1] === "confirmOwnerPair")).toBe(false);
    const g = fakeApis({ createPeerInvite: () => ({ ok: true, value: { code: "K7QM-4TXP", urls: [] } }) });
    expect(await linkMyHosts({ end: A, api: g.a }, { end: B, api: g.b })).toMatchObject({ ok: false, failure: { code: "peer_callback_unavailable", hostId: "a" } });
  });

  it("upgrade (r337): prepare on B with the click's epoch, commit on A with B's token, no separate confirm; then the preset", async () => {
    const [A, B] = ends(UP, UP, { features: PRESET });
    const f = fakeApis({
      "b.upgradeOwnerPair": (_h, _id, body) => ({ ok: true, value: { epoch: (body as { epoch: string }).epoch, upgradeToken: "tok-1" } }),
      "a.upgradeOwnerPair": (_h, _id, body) => ({ ok: true, value: { epoch: (body as { epoch: string }).epoch, confirmed: true } }),
    });
    const r = await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b }, { epoch: EPOCH });
    expect(writes(f.calls)).toEqual(["b.upgradeOwnerPair", "a.upgradeOwnerPair", "b.applyPeerOwnHost", "a.applyPeerOwnHost"]);
    expect(f.calls.filter((c) => c[1] === "upgradeOwnerPair").map((c) => c.slice(0, 4))).toEqual([
      ["b", "upgradeOwnerPair", IA, { phase: "prepare", epoch: EPOCH }],
      ["a", "upgradeOwnerPair", IB, { phase: "commit", epoch: EPOCH, upgradeToken: "tok-1" }],
    ]);
    expect(r).toMatchObject({ ok: true, epoch: EPOCH, preset: "applied" });
    // A relayed refusal keeps the other host's code and the epoch to retry with.
    const g0 = fakeApis({ "a.upgradeOwnerPair": () => ({ ok: false, error: { code: "owner_pair_mismatch", message: "x", remoteCode: "owner_pair_upgrade_token_invalid" } }), "b.upgradeOwnerPair": () => ({ ok: true, value: { epoch: EPOCH, upgradeToken: "t" } }) });
    expect(await linkMyHosts({ end: A, api: g0.a }, { end: B, api: g0.b }, { epoch: EPOCH })).toEqual({ ok: false, epoch: EPOCH, failure: { step: "pair", call: "commit", hostId: "a", code: "owner_pair_mismatch", message: "x", remoteCode: "owner_pair_upgrade_token_invalid" } });
  });

  it("resumes: an unconfirmed pair confirms only the missing side; a preset already in place is not applied again", async () => {
    // R6: linked = the three fields; review / accept / rights are not part of it (contract: never require ifTargetWider).
    const ownHost = structuredClone(LINKED);
    expect(isOwnHostPolicy(ownHost)).toBe(true);
    expect(isOwnHostPolicy({ ...ownHost, inbound: { ...ownHost.inbound, review: "never", accept: false } })).toBe(true);
    expect(isOwnHostPolicy({ ...ownHost, inbound: { ...ownHost.inbound, tellWake: false } })).toBe(false);
    expect(isOwnHostPolicy(PEER_POLICY_DEFAULT)).toBe(false);
    const [A, B] = ends({ ownerPairEpoch: EPOCH, ownerPairConfirmed: true, policy: ownHost }, { ownerPairEpoch: EPOCH, ownerPairConfirmed: false }, { features: PRESET });
    const f = fakeApis({});
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b })).toMatchObject({ ok: true, epoch: EPOCH });
    expect(writes(f.calls)).toEqual(["b.confirmOwnerPair", "b.applyPeerOwnHost"]);
  });

  it("a preset refused alone (owner_local_only) keeps the pairing; presetOnly retries just the preset", async () => {
    const [A, B] = ends(null, null, { features: PRESET });
    const f = fakeApis({ ...linkScript, "a.applyPeerOwnHost": () => ({ ok: false, error: { code: "owner_local_only", message: "local" } }) });
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b })).toEqual({ ok: false, epoch: EPOCH, failure: { step: "preset", call: "preset", hostId: "a", code: "owner_local_only", message: "local" } });
    const paired = { ownerPairEpoch: EPOCH, ownerPairConfirmed: true };
    const [A2, B2] = ends(paired, paired, { features: PRESET });
    const g = fakeApis({});
    const FOR = { ia: IA, ib: IB, epoch: EPOCH };
    expect(await linkMyHosts({ end: A2, api: g.a }, { end: B2, api: g.b }, { presetOnly: true, presetFor: FOR })).toMatchObject({ ok: true, preset: "applied" });
    expect(writes(g.calls)).toEqual(["b.applyPeerOwnHost", "a.applyPeerOwnHost"]);
    // Without the refused round, or for another round: nothing is sent.
    const h = fakeApis({});
    expect(await linkMyHosts({ end: A2, api: h.a }, { end: B2, api: h.b }, { presetOnly: true })).toMatchObject({ ok: true, preset: "stale" });
    expect(await linkMyHosts({ end: A2, api: h.a }, { end: B2, api: h.b }, { presetOnly: true, presetFor: { ...FOR, epoch: "6a1d3b8f-4c2e-4d9f-8b7a-3e5c8f2d1b04" } })).toMatchObject({ ok: true, preset: "stale" });
    expect(h.calls).toEqual([]);
  });

  it("R6: own-host goes with source ownerPair on both hosts; the fresh side is read for its record", async () => {
    const [A, B] = ends(null, null, { features: PRESET });
    const f = fakeApis(linkScript);
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b })).toEqual({ ok: true, epoch: EPOCH, preset: "applied" });
    expect(f.calls.filter((c) => c[1] === "applyPeerOwnHost").map((c) => c.slice(0, 4))).toEqual([["b", "applyPeerOwnHost", IA, "ownerPair"], ["a", "applyPeerOwnHost", IB, "ownerPair"]]);
    // B's record came with the join; only A was read.
    expect(f.calls.filter((c) => c[1] === "peers").map((c) => c[0])).toEqual(["a"]);
  });

  it("R6: a host without effectiveReview gets nothing (no older manual preset), and the run says which", async () => {
    const paired = { ownerPairEpoch: EPOCH, ownerPairConfirmed: true };
    const [A, B] = ends({ ...paired, effectiveReview: undefined }, paired, { features: PRESET });
    const f = fakeApis({});
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b }, { presetOnly: true, presetFor: { ia: IA, ib: IB, epoch: EPOCH } })).toEqual({ ok: true, epoch: EPOCH, preset: "oldHost", oldHosts: ["a"] });
    expect(f.calls.some((c) => c[1] === "applyPeerOwnHost")).toBe(false);
  });

  it("R6: own_host_source_unknown stops with its code; an answer that is not the ownerPair link is not counted as linked", async () => {
    const paired = { ownerPairEpoch: EPOCH, ownerPairConfirmed: true };
    const [A, B] = ends(paired, paired, { features: PRESET });
    const FOR = { presetOnly: true, presetFor: { ia: IA, ib: IB, epoch: EPOCH } };
    const f = fakeApis({ "b.applyPeerOwnHost": () => ({ ok: false, error: { code: "own_host_source_unknown", message: "unknown own-host source" } }) });
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b }, FOR)).toMatchObject({ ok: false, failure: { step: "preset", hostId: "b", code: "own_host_source_unknown" } });
    const g = fakeApis({ "b.applyPeerOwnHost": () => ({ ok: true, value: { peer: record(IA, { policy: structuredClone(LINKED) }), ownHost: { applied: true, source: "manual" } } }) });
    expect(await linkMyHosts({ end: A, api: g.a }, { end: B, api: g.b }, FOR)).toMatchObject({ ok: false, failure: { hostId: "b", code: "own_host_source_ignored" } });
    expect(OWNER_PAIR_CODES).toContain("own_host_source_unknown");
  });

  it("a blocked pair runs nothing; a thrown call is reported as request_failed on that host", async () => {
    const [A, B] = ends({}, {});
    const f = fakeApis({});
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b })).toMatchObject({ ok: false, failure: { code: "upgradePending" } });
    expect(f.calls).toEqual([]);
    const [A2, B2] = ends(UP, UP, { features: PRESET });
    const g = fakeApis({ upgradeOwnerPair: () => { throw new Error("socket closed"); } });
    expect(await linkMyHosts({ end: A2, api: g.a }, { end: B2, api: g.b })).toMatchObject({ ok: false, failure: { step: "pair", call: "prepare", hostId: "b", code: "request_failed", message: "socket closed" } });
  });
});

// cutex r337 review (78dd1b77, Director 12-16): an upgrade that stopped half way must be resumed with the epoch the hosts
// already carry, never a new one (a new one is refused 409 owner_pair_mismatch for ever). The hosts' records first
// (`ownerPairUpgradePendingEpoch` / `ownerPairEpoch`), then the epoch this desktop kept, which survives a remount or a
// restart (`runOwnerPair` with the same storage stands for either: nothing else is carried over).
const E2 = "9b1e4d2c-7a3f-4e8b-b5c6-0d2f8a1e3c47";
const KEPT = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const CONFIRMED = { ownerPairEpoch: EPOCH, ownerPairConfirmed: true };
const WAITING = { ownerPairUpgradePendingEpoch: EPOCH };
/** The interrupted shapes the review names, as [A's record of B, B's record of A]. */
const INTERRUPTED: [string, Partial<PeerView>, Partial<PeerView>][] = [
  ["A saved the epoch and lost B; B ordinary", WAITING, {}],
  ["B confirmed, A still waiting", WAITING, CONFIRMED],
  ["B confirmed, A ordinary", {}, CONFIRMED],
  ["A still confirmed, B cleared", CONFIRMED, {}],
  ["B still confirmed, A cleared", {}, { ...CONFIRMED, ownerPairUpgradePendingEpoch: null }],
];
const upgradeScript = (commit: (body: { epoch: string }) => unknown = (body) => ({ ok: true, value: { epoch: body.epoch, confirmed: true } })): Script => ({
  "b.upgradeOwnerPair": (_h, _id, body) => ({ ok: true, value: { epoch: (body as { epoch: string }).epoch, upgradeToken: "tok" } }),
  "a.upgradeOwnerPair": (_h, _id, body) => commit(body as { epoch: string }),
});
const upgradeCalls = (calls: Call[]) => calls.filter((c) => c[1] === "upgradeOwnerPair").map((c) => [c[0], (c[3] as { phase: string }).phase, (c[3] as { epoch: string }).epoch]);
function memoryStorage(): EpochStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

describe("resuming an interrupted upgrade", () => {
  it.each(INTERRUPTED)("%s: resume with the hosts' epoch", (_name, atA, atB) => {
    const v = ownerPairView(...ends({ ...UP, ...atA }, { ...UP, ...atB }, { features: HOSTS_UP }));
    expect(v).toMatchObject({ status: "interrupted", action: "resume", block: null, epoch: EPOCH, conflict: null });
    expect(pendingEpoch(v)).toBe(EPOCH);
    // Still needs the upgrade route on both records and hosts, like a first upgrade.
    expect(ownerPairView(...ends({ ...UP, ...atA }, { ...UP, ...atB })).block).toBe("upgradePending");
  });

  it.each(INTERRUPTED)("%s: prepare on B + commit on A with that epoch, over a different kept one; nothing else is confirmed", async (_name, atA, atB) => {
    const [A, B] = ends({ ...UP, ...atA }, { ...UP, ...atB }, { features: HOSTS_UP });
    const f = fakeApis(upgradeScript());
    const seen: string[] = [];
    expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b }, { epoch: KEPT, onEpoch: (e) => seen.push(e) })).toMatchObject({ ok: true, epoch: EPOCH });
    expect(writes(f.calls)).toEqual(["b.upgradeOwnerPair", "a.upgradeOwnerPair"]);
    expect(upgradeCalls(f.calls)).toEqual([["b", "prepare", EPOCH], ["a", "commit", EPOCH]]);
    expect(seen).toEqual([EPOCH]);
  });

  it("an enrolled epoch with no upgrade waiting is still finished with confirm-owner-pair (the link run)", () => {
    expect(ownerPairView(...ends(CONFIRMED, { ownerPairEpoch: EPOCH, ownerPairConfirmed: false }))).toMatchObject({ status: "unconfirmed", action: "finish", epoch: EPOCH });
    // The same, but one side saved an upgrade of that epoch: the upgrade route finishes it.
    expect(ownerPairView(...ends({ ...UP, ownerPairEpoch: EPOCH, ownerPairUpgradePendingEpoch: EPOCH }, { ...UP, ownerPairEpoch: EPOCH }, { features: HOSTS_UP }))).toMatchObject({ status: "interrupted", action: "resume", epoch: EPOCH });
    // Paired wins over a leftover pending of the same epoch.
    expect(ownerPairView(...ends({ ...CONFIRMED, ...WAITING }, CONFIRMED)).status).toBe("paired");
  });

  it("two different epochs: an explicit conflict with both epochs, no action, and a run writes nothing", async () => {
    const shapes: [Partial<PeerView>, Partial<PeerView>, string[], string[]][] = [
      [CONFIRMED, { ownerPairEpoch: E2, ownerPairConfirmed: true }, [EPOCH], [E2]],
      [{ ownerPairUpgradePendingEpoch: E2 }, CONFIRMED, [E2], [EPOCH]],
      [WAITING, { ownerPairUpgradePendingEpoch: E2 }, [EPOCH], [E2]],
      [{ ownerPairEpoch: EPOCH, ownerPairUpgradePendingEpoch: E2 }, {}, [EPOCH, E2], []],
    ];
    for (const [atA, atB, ea, eb] of shapes) {
      const [A, B] = ends({ ...UP, ...atA }, { ...UP, ...atB }, { features: HOSTS_UP });
      expect(ownerPairView(A, B)).toMatchObject({ status: "conflict", action: null, block: "epochConflict", epoch: null, conflict: { atA: ea, atB: eb } });
      const f = fakeApis(upgradeScript());
      expect(await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b }, { epoch: KEPT })).toMatchObject({ ok: false, failure: { code: "epochConflict" } });
      expect(f.calls).toEqual([]);
    }
    // A record that was turned off and on again (cutex clears that side) leaves one epoch: resumable.
    expect(ownerPairView(...ends({ ...UP, ...CONFIRMED }, { ...UP }, { features: HOSTS_UP })).status).toBe("interrupted");
  });
});

describe("runOwnerPair: the epoch survives a remount or restart", () => {
  it("a commit whose outcome is unknown (503) keeps the epoch; the next run (new hook, same storage) prepares with it", async () => {
    const storage = memoryStorage();
    const [A, B] = ends(UP, UP, { features: HOSTS_UP });
    const f = fakeApis(upgradeScript(() => ({ ok: false, error: { code: "owner_pair_upgrade_pending", message: "unknown" } })));
    const first = await runOwnerPair({ end: A, api: f.a }, { end: B, api: f.b }, storage);
    expect(first).toMatchObject({ ok: false, failure: { call: "commit", code: "owner_pair_upgrade_pending" } });
    const chosen = first.epoch!;
    expect(chosen).toMatch(/^[0-9a-f-]{36}$/);
    expect(keptUpgradeEpoch(storage, IA, IB)).toBe(chosen);
    // Restart: the hosts' records did not change (B never heard of it), only the storage is carried over.
    const g = fakeApis(upgradeScript());
    expect(await runOwnerPair({ end: A, api: g.a }, { end: B, api: g.b }, storage)).toMatchObject({ ok: true, epoch: chosen });
    expect(upgradeCalls(g.calls)).toEqual([["b", "prepare", chosen], ["a", "commit", chosen]]);
    // Completed: forgotten.
    expect(keptUpgradeEpoch(storage, IA, IB)).toBeNull();
  });

  it("the epoch is kept before the first write: a prepare that never answers still leaves it for the next run", async () => {
    const storage = memoryStorage();
    const [A, B] = ends(UP, UP, { features: HOSTS_UP });
    let keptAtPrepare: string | null = null;
    const f = fakeApis({ "b.upgradeOwnerPair": () => { keptAtPrepare = keptUpgradeEpoch(storage, IA, IB); throw new Error("socket closed"); } });
    const r = await runOwnerPair({ end: A, api: f.a }, { end: B, api: f.b }, storage);
    expect(r).toMatchObject({ ok: false, failure: { call: "prepare", code: "request_failed" } });
    expect(keptAtPrepare).toBe(r.epoch);
    expect(keptUpgradeEpoch(storage, IA, IB)).toBe(r.epoch);
  });

  it("A saved the epoch and the desktop lost its storage: the next run takes it from A's record, and keeps that one", async () => {
    const storage = memoryStorage();
    storage.setItem(upgradeEpochKey(IA, IB), KEPT);
    const [A, B] = ends({ ...UP, ...WAITING }, UP, { features: HOSTS_UP });
    const f = fakeApis(upgradeScript(() => ({ ok: false, error: { code: "owner_pair_upgrade_pending", message: "unknown" } })));
    expect(await runOwnerPair({ end: A, api: f.a }, { end: B, api: f.b }, storage)).toMatchObject({ ok: false, epoch: EPOCH });
    expect(upgradeCalls(f.calls)).toEqual([["b", "prepare", EPOCH], ["a", "commit", EPOCH]]);
    expect(keptUpgradeEpoch(storage, IA, IB)).toBe(EPOCH);
    const fresh = memoryStorage();
    const g = fakeApis(upgradeScript());
    expect(await runOwnerPair({ end: A, api: g.a }, { end: B, api: g.b }, fresh)).toMatchObject({ ok: true, epoch: EPOCH });
  });

  it("the kept epoch belongs to the pair whichever host is A; an invalid or unreadable one is ignored", async () => {
    expect(upgradeEpochKey(IA, IB)).toBe(upgradeEpochKey(IB, IA));
    const storage = memoryStorage();
    storage.setItem(upgradeEpochKey(IB, IA), KEPT);
    const [A, B] = ends(UP, UP, { features: HOSTS_UP });
    const f = fakeApis(upgradeScript());
    expect(await runOwnerPair({ end: A, api: f.a }, { end: B, api: f.b }, storage)).toMatchObject({ ok: true, epoch: KEPT });
    storage.setItem(upgradeEpochKey(IA, IB), "../not-an-epoch");
    expect(keptUpgradeEpoch(storage, IA, IB)).toBeNull();
    const broken: EpochStorage = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => {} };
    expect(keptUpgradeEpoch(broken, IA, IB)).toBeNull();
    const g = fakeApis(upgradeScript());
    expect((await runOwnerPair({ end: A, api: g.a }, { end: B, api: g.b }, broken)).ok).toBe(true);
    expect((await runOwnerPair({ end: A, api: g.a }, { end: B, api: g.b }, null)).ok).toBe(true);
  });
});

describe("bodies and words", () => {
  it("invite / add carry a well-formed sameOwnerInstanceId only", () => {
    expect(peerInviteBody({ sameOwnerInstanceId: IB })).toEqual({ sameOwnerInstanceId: IB });
    expect(peerInviteBody({ label: "remote", sameOwnerInstanceId: IB })).toEqual({ label: "remote", sameOwnerInstanceId: IB });
    expect(() => peerInviteBody({ sameOwnerInstanceId: "remote" })).toThrow();
    expect(peerAddBody({ url: "http://100.64.0.2:24270", code: "K7QM-4TXP", sameOwnerInstanceId: IA })).toEqual({ url: "http://100.64.0.2:24270", code: "K7QM-4TXP", sameOwnerInstanceId: IA });
    expect(peerAddBody({ url: "http://100.64.0.2:24270", code: "K7QM-4TXP" })).toEqual({ url: "http://100.64.0.2:24270", code: "K7QM-4TXP" });
    expect(() => peerAddBody({ url: "http://x:1", code: "K", sameOwnerInstanceId: 42 })).toThrow();
    expect(ownerPairEpochBody(EPOCH)).toEqual({ epoch: EPOCH });
    expect(ownerPairUpgradeBody({ phase: "prepare", epoch: EPOCH, extra: 1 })).toEqual({ phase: "prepare", epoch: EPOCH });
    expect(ownerPairUpgradeBody({ phase: "commit", epoch: EPOCH, upgradeToken: "t" })).toEqual({ phase: "commit", epoch: EPOCH, upgradeToken: "t" });
    expect(() => ownerPairUpgradeBody({ phase: "commit", epoch: EPOCH })).toThrow();
    expect(() => ownerPairUpgradeBody({ phase: "prepare", epoch: "nope" })).toThrow();
    expect(() => ownerPairEpochBody("../x")).toThrow();
  });

  it("the resume action and the conflict say so in both languages, with both hosts and both epochs", () => {
    for (const key of ["ownerPair.action.resume", "ownerPair.actionHint.resume", "ownerPair.block.epochConflict", "ownerPair.epochNone"] as const) {
      expect(zhMessages[key]).toBeTruthy();
      expect(enMessages[key]).toBeTruthy();
    }
    for (const m of [zhMessages["ownerPair.block.epochConflict"], enMessages["ownerPair.block.epochConflict"]]) for (const p of ["{a}", "{b}", "{ea}", "{eb}"]) expect(m).toContain(p);
  });

  it("a host that could not be read: the words say what happens next (review 676559194)", () => {
    expect(zhMessages["ownerPair.unreadable"]).toContain("自动重试");
    expect(zhMessages["ownerPair.unreadable"]).not.toContain("不据此");
    expect(enMessages["ownerPair.unreadable"]).toContain("automatically");
    for (const m of [zhMessages["ownerPair.unreadable"], enMessages["ownerPair.unreadable"]]) expect(m).toContain("{hosts}");
  });

  it("every refusal the button words has text in both languages", () => {
    for (const code of OWNER_PAIR_CODES) {
      expect(zhMessages[`ownerPair.error.${code}`]).toBeTruthy();
      expect(enMessages[`ownerPair.error.${code}`]).toBeTruthy();
    }
  });
});

// cutex r338 revert-own-host (contract owner-pair-host-undo-contract-20261217): what is offered and what is sent.
describe("restore from the hosts' records", () => {
  const REVERT = new Set([...PRESET, PEER_OWN_HOST_REVERT_FEATURE]);
  const U = "22222222-2222-4222-8222-222222222222";
  const undo = (epoch = EPOCH, fields = ["exports"]) => ({ epoch, undoId: U, fields });
  const PAIRED = { ownerPairEpoch: EPOCH, ownerPairConfirmed: true };

  it("offered only when both hosts have the capability and a record matches its host's current epoch", () => {
    expect(revertTargets(...ends({ ...PAIRED }, { ...PAIRED, ownHostUndo: undo() }, { features: REVERT }))).toEqual([{ hostId: "b", peerId: IA, undo: undo() }]);
    const [A, B] = ends({ ...PAIRED }, { ...PAIRED, ownHostUndo: undo() }, { features: REVERT });
    expect(revertTargets(A, { ...B, features: PRESET })).toBeNull();
    expect(revertTargets(...ends({ ...PAIRED, ownHostUndo: undo("6a1d3b8f-4c2e-4d9f-8b7a-3e5c8f2d1b04") }, { ...PAIRED }, { features: REVERT }))).toBeNull();
    expect(revertTargets(...ends({ ...PAIRED, ownHostUndo: undo(EPOCH, []) }, { ...PAIRED, ownHostUndo: null }, { features: REVERT }))).toBeNull();
    // An ordinary pairing keeps its record under "".
    expect(revertTargets(...ends({ ownHostUndo: undo("") }, {}, { features: REVERT }))?.map((t) => t.hostId)).toEqual(["a"]);
  });

  it("one call per host with the step's own epoch, undoId and action id; only passing refusals stay to send", async () => {
    const f = fakeApis({
      "a.revertPeerOwnHost": () => ({ ok: false, error: { code: "own_host_undo_changed", message: "x" } }),
      "b.revertPeerOwnHost": () => ({ ok: true, value: { peer: record(IA), revert: { epoch: EPOCH, fields: { exports: "restored" }, complete: true } } }),
    });
    const op = startRevert([{ hostId: "b", peerId: IA, undo: undo() }, { hostId: "a", peerId: IB, undo: undo() }]);
    const [sb, sa] = op.steps;
    const sent = await sendRevert(op, (h) => (h === "a" ? f.a : f.b));
    expect(f.calls.map((c) => c.slice(0, 4))).toEqual([["b", "revertPeerOwnHost", IA, { epoch: EPOCH, undoId: U, actionId: sb!.actionId }], ["a", "revertPeerOwnHost", IB, { epoch: EPOCH, undoId: U, actionId: sa!.actionId }]]);
    expect(sent.steps.map((s) => s.answer)).toMatchObject([{ hostId: "b", ok: true }, { hostId: "a", ok: false, code: "own_host_undo_changed", retry: false }]);
    expect(revertPending(sent)).toEqual([]);
    // A refusal a retry cannot fix (a conflicting id, a missing permission or capability) ends the step; a lost answer stays.
    for (const [code, retry] of [["idempotency_conflict", false], ["peer_feature_unsupported", false], ["device_scope_denied", false], ["owner_confirm_required", false], ["peer_unavailable", true]] as const) {
      const g = fakeApis({ revertPeerOwnHost: () => ({ ok: false, error: { code, message: "x" } }) });
      expect(revertPending(await sendRevert(startRevert([{ hostId: "b", peerId: IA, undo: undo() }]), () => g.b)).length).toBe(retry ? 1 : 0);
    }
    const g = fakeApis({ revertPeerOwnHost: () => Promise.reject(new Error("reset")) });
    const lost = await sendRevert(startRevert([{ hostId: "b", peerId: IA, undo: undo() }]), () => g.b);
    expect(lost.steps[0]!.answer).toMatchObject({ ok: false, code: "request_failed", retry: true });
    // Sent again: the same action id, and a step already answered is not sent twice.
    const again = await sendRevert(lost, () => g.b);
    expect(g.calls.map((c) => (c[3] as { actionId: string }).actionId)).toEqual([lost.steps[0]!.actionId, lost.steps[0]!.actionId]);
    expect(again.steps[0]!.actionId).toBe(lost.steps[0]!.actionId);
  });

  it("sent only while the hosts still show the records it was started for", () => {
    const OTHER = "33333333-3333-4333-8333-333333333333";
    const E2 = "6a1d3b8f-4c2e-4d9f-8b7a-3e5c8f2d1b04";
    const op = startRevert([{ hostId: "a", peerId: IB, undo: undo() }]);
    const check = (atA: Partial<PeerView>, features = REVERT) => revertCheck(op, ...ends({ ...PAIRED, ...atA }, { ...PAIRED }, { features }));
    expect(check({ ownHostUndo: undo() })).toBe("ok");
    // Another record on the same epoch, another epoch, a record gone before anything was sent, a host without the capability.
    expect(check({ ownHostUndo: { ...undo(), undoId: OTHER } })).toBe("stale");
    expect(check({ ownerPairEpoch: E2, ownHostUndo: undo(E2) })).toBe("stale");
    expect(check({ ownHostUndo: null })).toBe("stale");
    expect(check({ ownHostUndo: undo() }, PRESET)).toBe("unsupported");
    // The other host (nothing to send there) moved to another round, or cannot be read: nothing is sent (review cc9226e18).
    expect(revertCheck(op, ...ends({ ...PAIRED, ownHostUndo: undo() }, { ownerPairEpoch: E2, ownerPairConfirmed: true }, { features: REVERT }))).toBe("stale");
    const [A0, B0] = ends({ ...PAIRED, ownHostUndo: undo() }, { ...PAIRED }, { features: REVERT });
    expect(revertCheck(op, A0, { ...B0, peers: null })).toBe("stale");
    expect(revertCheck(op, ...ends({ ...PAIRED, ownHostUndo: undo() }, null, { features: REVERT }))).toBe("stale");
    // Another pair of hosts than the one clicked.
    expect(revertCheck({ ...op, pair: { ia: IA, ib: "ci-cccccccccccccccccccccccccccccccc" } }, A0, B0)).toBe("stale");
    // After a lost answer the host may have consumed the record: the same request is replayed. A new record is not taken.
    const lost = { steps: [{ ...op.steps[0]!, answer: { hostId: "a", ok: false as const, code: "request_failed", message: "x", retry: true } }] };
    expect(revertCheck(lost, ...ends({ ...PAIRED, ownHostUndo: null }, { ...PAIRED }, { features: REVERT }))).toBe("ok");
    expect(revertCheck(lost, ...ends({ ...PAIRED, ownHostUndo: { ...undo(), undoId: OTHER } }, { ...PAIRED }, { features: REVERT }))).toBe("stale");
  });

  it("已恢复 only when both hosts report a complete restore of this round, of the records this page sent", () => {
    const OTHER = "33333333-3333-4333-8333-333333333333";
    const last = (complete = true, undoId = U, epoch = EPOCH) => ({ epoch, undoId, complete, restoredAt: "2026-12-17T00:00:00Z" });
    const done = (atA: Partial<PeerView>, atB: Partial<PeerView>, op: Parameters<typeof revertDone>[2] = null) => revertDone(...ends({ ...PAIRED, ...atA }, { ...PAIRED, ...atB }, { features: REVERT }), op);
    expect(done({ ownHostLastRevert: last() }, { ownHostLastRevert: last() })).toBe(true);
    // One host kept a hand change, or only one host proven (the other's record merely gone).
    expect(done({ ownHostLastRevert: last() }, { ownHostLastRevert: last(false) })).toBe(false);
    expect(done({ ownHostLastRevert: last() }, { ownHostUndo: null })).toBe(false);
    // An old round's summary, or a newer preset beside the summary.
    expect(done({ ownHostLastRevert: last() }, { ownHostLastRevert: last(true, U, "6a1d3b8f-4c2e-4d9f-8b7a-3e5c8f2d1b04") })).toBe(false);
    expect(done({ ownHostLastRevert: last() }, { ownHostLastRevert: last(), ownHostUndo: { ...undo(), undoId: OTHER } })).toBe(false);
    // This page sent the record U to A: a summary of another record on A is not its answer.
    const op = startRevert([{ hostId: "a", peerId: IB, undo: undo() }]);
    expect(done({ ownHostLastRevert: last() }, { ownHostLastRevert: last(true, OTHER) }, op)).toBe(true);
    expect(done({ ownHostLastRevert: last(true, OTHER) }, { ownHostLastRevert: last() }, op)).toBe(false);
  });

  it("a preset retry leaves alone a host that applied it this round; a restore this round ends the retry", async () => {
    const f = fakeApis({});
    const tightened = { ...PAIRED, policy: { ...structuredClone(PEER_POLICY_DEFAULT) }, ownHostUndo: undo() };
    const [A, B] = ends({ ...PAIRED }, tightened, { features: PRESET });
    const FOR = { ia: IA, ib: IB, epoch: EPOCH };
    const r = await linkMyHosts({ end: A, api: f.a }, { end: B, api: f.b }, { presetOnly: true, presetFor: FOR });
    expect(r).toMatchObject({ ok: true, preset: "applied" });
    expect(writes(f.calls)).toEqual(["a.applyPeerOwnHost"]);
    const g = fakeApis({});
    const restored = { ...PAIRED, ownHostUndo: null, ownHostLastRevert: { epoch: EPOCH, undoId: U, complete: true } };
    const [A2, B2] = ends({ ...PAIRED }, restored, { features: PRESET });
    // A host restored this round: the retry ends, on both hosts (review cc9226e18).
    expect(await linkMyHosts({ end: A2, api: g.a }, { end: B2, api: g.b }, { presetOnly: true, presetFor: FOR })).toMatchObject({ ok: true, preset: "stale" });
    expect(g.calls).toEqual([]);
  });

  it("the body: an epoch (or \"\" when ordinary), a UUID undoId and an action id of 1–128 [A-Za-z0-9_-]", () => {
    expect(ownHostRevertBody({ epoch: EPOCH, undoId: U, actionId: "revert-1", extra: 1 })).toEqual({ epoch: EPOCH, undoId: U, actionId: "revert-1" });
    expect(ownHostRevertBody({ epoch: "", undoId: U, actionId: "a" })).toEqual({ epoch: "", undoId: U, actionId: "a" });
    expect(() => ownHostRevertBody({ epoch: EPOCH, undoId: "nope", actionId: "a" })).toThrow();
    expect(() => ownHostRevertBody({ epoch: EPOCH, undoId: U, actionId: "a b" })).toThrow();
    expect(() => ownHostRevertBody({ epoch: EPOCH, undoId: U, actionId: "x".repeat(129) })).toThrow();
    expect(newRevertActionId()).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  });
});
