// Same-owner pairing of two hosts this desktop owns (cutex personal-assistants-v1 "Owner-pair transport";
// owner 2026-12-16: devices of one owner work together out of the box). Personal assistants on two hosts can
// message each other only when the two hosts are enrolled as the same owner's: both peer records carry one
// pairing epoch and both sides confirmed it (cutex `owner_pair_enabled`). Exports, inbound review and approvals
// play no part in it.
// - none: no peer yet → link: invite on A naming B (`sameOwnerInstanceId`), add on B naming A, then
//   confirm-owner-pair with the epoch on both. One gesture; needs OWNER_PAIR_FEATURE on both hosts.
// - ordinary: an older pairing without the epoch → upgrade (cutex r337 upgrade-owner-pair): the desktop picks the epoch
//   (kept across retries), prepare on B gives a short-lived token, commit on A completes both sides over the peer
//   link. Gated per side on the peer feature OWNER_PAIR_UPGRADE_PEER_FEATURE; until both records negotiated it the
//   action says why it waits.
// - unconfirmed: one epoch on both sides, a confirmation missing (an interrupted link run) → finish: confirm both.
// - interrupted: an upgrade that stopped half way (cutex r337 review, Director 12-16): one epoch among the two records'
//   `ownerPairEpoch` and `ownerPairUpgradePendingEpoch` but not paired — A saved it and lost B, B confirmed and A did not,
//   or one side still confirmed while the other was cleared → resume: prepare on B + commit on A again with that same
//   epoch (A always contacts B). The epoch comes from the hosts first, then from this desktop's kept one
//   (`runOwnerPair`, kept across restarts), else a fresh one kept before the first write.
// - conflict: the records carry different epochs. cutex refuses every upgrade then (409 owner_pair_mismatch) and
//   nothing here guesses which one wins: the owner turns the link off and on again on one host (which clears that side)
//   and runs it again.
// - oneSided: only one host still has the record (removed on the other): fixing it means removing a peer, which
//   this never does on its own; the owner does it in 互联.
// The run (`linkMyHosts`, Director 12-16 v2: one implementation for every entry) also turns cross-host on where it is
// off and links the two hosts on both sides (cutex R6 own-host `source: "ownerPair"`: exports all, tells may wake, see
// all; accept, review and the trusted rights stay as they are), so the two hosts' agents can message, wake and delegate
// as well; see multi-host-ia-study-20261216 §4.3. Review: confirmed same-owner hosts default to no review (owner
// 2026-12-26, cutex `effectiveReview.source = sameOwnerDefault`) unless the owner chose a mode. A host without R6 would
// ignore the source and apply the older manual preset (review only wider targets): the run sends nothing there and says
// that host needs an update.
// Pure decisions and the run's call order are unit-tested (test/ownerPair.test.ts) with stand-in hosts.
import { hasEffectiveReview, OWNER_PAIR_EPOCH, OWNER_PAIR_FEATURE, OWNER_PAIR_UPGRADE_PEER_FEATURE, PEER_OWN_HOST_FEATURE, PEER_OWN_HOST_REVERT_FEATURE, type OwnHostLastRevert, type OwnHostRevert, type OwnHostUndo, type PeerPolicy, type PeerResult, type PeerView } from "../../../shared/peers";
import type { DaemonApi } from "../../../shared/ipc";

export { OWNER_PAIR_FEATURE, OWNER_PAIR_UPGRADE_PEER_FEATURE, PEER_OWN_HOST_FEATURE, PEER_OWN_HOST_REVERT_FEATURE };

/** One of the two hosts as this desktop sees it. */
export interface OwnerPairEnd {
  hostId: string;
  label: string;
  connected: boolean;
  /** Management instance id (= the peer id the other host knows it by); null while unknown. */
  instanceId: string | null;
  features: ReadonlySet<string>;
  /** This desktop has owner rights there (role owner, or an older cutex without users). */
  owner: boolean;
  /** `GET /v2/peers` of this host: undefined while loading, null when it has no peers API / could not be read. */
  peers: readonly PeerView[] | null | undefined;
}

export type OwnerPairStatus = "paired" | "unconfirmed" | "interrupted" | "conflict" | "ordinary" | "none" | "oneSided" | "unknown";
export type OwnerPairAction = "link" | "upgrade" | "resume" | "finish";
/** Why the action cannot run now (shown on the disabled button). */
export type OwnerPairBlock = "notConnected" | "notOwner" | "needsUpgrade" | "upgradePending" | "peerDisabled" | "oneSided" | "peersOff" | "epochConflict";

export interface OwnerPairView {
  status: OwnerPairStatus;
  /** A's record of B and B's record of A. */
  recordAtA: PeerView | null;
  recordAtB: PeerView | null;
  action: OwnerPairAction | null;
  block: OwnerPairBlock | null;
  /** The peer link is paired as the same owner's but one side cannot reach the other now. */
  offline: boolean;
  /** The one epoch the hosts already carry (paired / unconfirmed / interrupted): a run continues with it. */
  epoch: string | null;
  /** conflict: the epochs each record carries (enrolled and pending), for the owner to compare. */
  conflict: { atA: string[]; atB: string[] } | null;
}

const recordOf = (peers: readonly PeerView[] | null | undefined, instanceId: string | null): PeerView | null =>
  (instanceId && peers?.find((p) => p.id === instanceId || p.instanceId === instanceId)) || null;

const epochOf = (p: PeerView | null): string | null => (typeof p?.ownerPairEpoch === "string" && p.ownerPairEpoch ? p.ownerPairEpoch : null);
const upgradePendingOf = (p: PeerView | null): string | null =>
  (typeof p?.ownerPairUpgradePendingEpoch === "string" && p.ownerPairUpgradePendingEpoch ? p.ownerPairUpgradePendingEpoch : null);
/** Every epoch a record carries: the enrolled one and the upgrade it still waits on (distinct, in that order). */
const epochsOf = (p: PeerView | null): string[] => [...new Set([epochOf(p), upgradePendingOf(p)].filter((e): e is string => !!e))];
const confirmedOf = (p: PeerView | null): boolean => p?.ownerPairConfirmed === true;
const usable = (p: PeerView): boolean => p.enabled !== false && p.state !== "disabled" && p.state !== "removedByPeer" && p.state !== "pending";

/** Where two hosts stand and what one gesture can do about it. */
export function ownerPairView(a: OwnerPairEnd, b: OwnerPairEnd): OwnerPairView {
  const recordAtA = recordOf(a.peers, b.instanceId);
  const recordAtB = recordOf(b.peers, a.instanceId);
  const base = { recordAtA, recordAtB, offline: false, epoch: null, conflict: null };
  if (!a.connected || !b.connected || !a.instanceId || !b.instanceId) return { ...base, status: "unknown", action: null, block: "notConnected" };
  if (a.peers === undefined || b.peers === undefined) return { ...base, status: "unknown", action: null, block: null };
  if (a.peers === null || b.peers === null) return { ...base, status: "unknown", action: null, block: "needsUpgrade" };
  const ea = epochOf(recordAtA);
  const eb = epochOf(recordAtB);
  const known = [...new Set([...epochsOf(recordAtA), ...epochsOf(recordAtB)])];
  const upgradeWaits = !!upgradePendingOf(recordAtA) || !!upgradePendingOf(recordAtB);
  let status: OwnerPairStatus;
  if (!recordAtA && !recordAtB) status = "none";
  else if (!recordAtA || !recordAtB || recordAtA.state === "removedByPeer" || recordAtB.state === "removedByPeer") status = "oneSided";
  else if (known.length > 1) status = "conflict";
  else if (ea && ea === eb && confirmedOf(recordAtA) && confirmedOf(recordAtB)) status = "paired";
  else if (ea && ea === eb && !upgradeWaits) status = "unconfirmed";
  else if (known.length === 1) status = "interrupted";
  else status = "ordinary";
  const epoch = status === "paired" || status === "unconfirmed" || status === "interrupted" ? known[0]! : null;
  if (status === "paired") {
    const offline = recordAtA!.state !== "online" || recordAtB!.state !== "online";
    return { ...base, status, action: null, block: null, offline, epoch };
  }
  if (status === "conflict") return { ...base, status, action: null, block: blockOf(a, b, status, recordAtA, recordAtB), conflict: { atA: epochsOf(recordAtA), atB: epochsOf(recordAtB) } };
  const action: OwnerPairAction | null = status === "none" ? "link" : status === "ordinary" ? "upgrade" : status === "interrupted" ? "resume" : status === "unconfirmed" ? "finish" : null;
  return { ...base, status, action, block: blockOf(a, b, status, recordAtA, recordAtB), epoch };
}

function blockOf(a: OwnerPairEnd, b: OwnerPairEnd, status: OwnerPairStatus, atA: PeerView | null, atB: PeerView | null): OwnerPairBlock | null {
  if (status === "oneSided") return "oneSided";
  if (status === "conflict") return "epochConflict";
  if (!a.owner || !b.owner) return "notOwner";
  if (status === "none") return a.features.has(OWNER_PAIR_FEATURE) && b.features.has(OWNER_PAIR_FEATURE) ? null : "needsUpgrade";
  if (!usable(atA!) || !usable(atB!)) return "peerDisabled";
  if (status === "unconfirmed") return a.features.has(OWNER_PAIR_FEATURE) && b.features.has(OWNER_PAIR_FEATURE) ? null : "needsUpgrade";
  // ordinary / interrupted: the r337 upgrade route.
  // Both hosts list it in their Management features, and both records negotiated it (cutex's routine hello refreshes
  // an older pairing's features).
  const upgradable = (end: OwnerPairEnd, p: PeerView | null) => end.features.has(OWNER_PAIR_UPGRADE_PEER_FEATURE) && !!p?.features?.negotiated?.includes(OWNER_PAIR_UPGRADE_PEER_FEATURE);
  return upgradable(a, atA) && upgradable(b, atB) ? null : "upgradePending";
}

/** Addresses of A to try from B: the remote ones in cutex's order (as 互联's invite line prefers), loopback last. */
export function inviteUrlOrder(urls: readonly string[]): string[] {
  const loop = (u: string) => /^https?:\/\/(localhost|127\.|\[::1\])/i.test(u);
  return [...urls.filter((u) => !loop(u)), ...urls.filter(loop)];
}


/** The steps of 互通, in order (each skipped when the hosts already show it done, so a retry resumes). */
export const LINK_STEPS = ["enable", "pair", "confirm", "preset"] as const;
export type LinkStep = (typeof LINK_STEPS)[number];

/** Where a run stopped (for the message): the step, the call, which host refused, and the cutex code. */
export interface OwnerPairFailure {
  step: LinkStep;
  call: "settings" | "invite" | "join" | "prepare" | "commit" | "confirm" | "preset";
  hostId: string;
  code: string;
  message: string;
  /** The other host's own refusal, relayed by a peer route (cutex `details.remoteCode`). */
  remoteCode?: string;
}
export type OwnerPairRun =
  | { ok: true; epoch: string; preset: "applied" | "unsupported" | "stale" }
  /** Paired, but these hosts have no R6 own-host source (their records carry no `effectiveReview`): nothing was linked
   *  there, rather than an older preset that would change review. */
  | { ok: true; epoch: string; preset: "oldHost"; oldHosts: string[] }
  | { ok: false; failure: OwnerPairFailure; epoch: string | null };

export type PairApi = Pick<DaemonApi, "peers" | "getSettings" | "patchPeersSettings" | "createPeerInvite" | "addPeer" | "confirmOwnerPair" | "upgradeOwnerPair" | "applyPeerOwnHost" | "patchPeer">;
export interface PairSide {
  end: OwnerPairEnd;
  api: PairApi;
}
export interface LinkOptions {
  /** Called as each step starts (index from 0 in LINK_STEPS). */
  onStep?(step: LinkStep, index: number): void;
  /** Only the preset (a retry after it alone was refused, e.g. owner_local_only). */
  presetOnly?: boolean;
  /** With `presetOnly`: the two hosts and the round the refused preset was for. The retry sends nothing (preset "stale")
   *  unless the hosts still show that same confirmed round and neither has restored it (`presetRetryOk`). */
  presetFor?: PresetRetry;
  /** The upgrade epoch this desktop kept from an earlier run (`runOwnerPair`): used when the hosts carry none. The hosts'
   *  own epoch always wins (cutex r337: a commit that timed out may have gone through). Absent: a fresh UUID. */
  epoch?: string;
  /** Called with the upgrade epoch before the first write that uses it, so it can be kept across a restart. */
  onEpoch?(epoch: string): void;
}

/** Codes that mean "this address of A is not reachable from B": the next address is tried with the same code. */
const TRY_NEXT = new Set(["peer_unreachable", "peer_url_insecure", "peer_callback_unavailable"]);

/**
 * The two hosts are linked on this side (cutex R6 `own-host` with `source: "ownerPair"`): everything exported, tells may
 * wake, all of the other host's agents visible. Review, accept and the trusted rights are not part of it (contract: a
 * link is judged by these three fields and `ownHost.source`, never by a stored `review`).
 */
export function isOwnHostPolicy(p: PeerPolicy | null | undefined): boolean {
  if (!p) return false;
  const i = p.inbound;
  return i.exports.some((e) => "all" in e && e.all === true) && i.tellWake === true && p.outbound.visibility === "all";
}

/**
 * 互通 / 这两台都是我的 between two of the owner's hosts, with each host's own daemon calls (linkMyHosts(hostA, hostB)
 * for every entry: 主机互联, the assistant's 联络, the coming 协作 › 我的主机):
 * 1. enable: turn on cross-host where it is off;
 * 2. pair: none → same-owner invite on A + join on B (addresses tried in order); ordinary / interrupted →
 *    upgrade-owner-pair prepare on B + commit on A with the hosts' epoch, else the kept one, else a fresh one (both
 *    sides confirmed by the commit); unconfirmed / paired → the epoch both records carry; conflict → stops (the owner
 *    decides);
 * 3. confirm: confirm-owner-pair on B and A (a side already confirmed for that epoch is skipped; not after an upgrade);
 * 4. preset: the R6 link (own-host `source: "ownerPair"`) on B and A where both hosts offer it and it is not already in
 *    place; read fresh, and only where both records carry `effectiveReview` (else "oldHost": nothing is sent).
 * Idempotent: it starts from what the hosts report, so after a refusal a second run does only what is missing. A
 * refusal stops the run and is returned with its step, call, host and code; nothing done is rolled back.
 */
export async function linkMyHosts(a: PairSide, b: PairSide, options: LinkOptions = {}): Promise<OwnerPairRun> {
  const ia = a.end.instanceId;
  const ib = b.end.instanceId;
  const view = ownerPairView(a.end, b.end);
  let epoch: string | null = view.epoch;
  const stop = (step: LinkStep, call: OwnerPairFailure["call"], hostId: string, r: { code: string; message: string; remoteCode?: string }): OwnerPairRun => ({ ok: false, failure: { step, call, hostId, code: r.code, message: r.message, ...(r.remoteCode ? { remoteCode: r.remoteCode } : {}) }, epoch });
  if (!ia || !ib) return stop("enable", "settings", !ia ? a.end.hostId : b.end.hostId, { code: "not_connected", message: "host not connected" });
  if (options.presetOnly && !(options.presetFor && presetRetryOk(options.presetFor, a.end, b.end))) return { ok: true, epoch: view.epoch ?? "", preset: "stale" };
  if (view.block && !(options.presetOnly && view.status === "paired")) return stop("pair", "invite", a.end.hostId, { code: view.block, message: view.block });
  const call = async <T>(step: LinkStep, name: OwnerPairFailure["call"], hostId: string, run: () => Promise<PeerResult<T>>): Promise<{ ok: true; value: T } | { ok: false; run: OwnerPairRun }> => {
    try {
      const r = await run();
      return r.ok ? { ok: true, value: r.value } : { ok: false, run: stop(step, name, hostId, r.error) };
    } catch (e) {
      return { ok: false, run: stop(step, name, hostId, { code: "request_failed", message: e instanceof Error ? e.message : String(e) }) };
    }
  };
  /** B's record of A as a fresh join returned it. */
  let joined: PeerView | null = null;
  if (!options.presetOnly) {
    // 1. enable
    options.onStep?.("enable", 0);
    for (const side of [a, b]) {
      const r = await call("enable", "settings", side.end.hostId, async () => ({ ok: true as const, value: await side.api.getSettings() }));
      if (!r.ok) return r.run;
      if (r.value.peers?.enabled === false) {
        const on = await call("enable", "settings", side.end.hostId, () => side.api.patchPeersSettings({ enabled: true }));
        if (!on.ok) return on.run;
      }
    }
    // 2. pair
    options.onStep?.("pair", 1);
    if (view.status === "none") {
      const invite = await call("pair", "invite", a.end.hostId, () => a.api.createPeerInvite({ sameOwnerInstanceId: ib }));
      if (!invite.ok) return invite.run;
      const urls = inviteUrlOrder(invite.value.urls);
      if (urls.length === 0) return stop("pair", "invite", a.end.hostId, { code: "peer_callback_unavailable", message: "the invite lists no address" });
      for (const url of urls) {
        const r = await call("pair", "join", b.end.hostId, () => b.api.addPeer({ url, code: invite.value.code, sameOwnerInstanceId: ia }));
        if (r.ok) {
          joined = r.value;
          break;
        }
        if (r.run.ok || !TRY_NEXT.has(r.run.failure.code) || url === urls[urls.length - 1]) return r.run;
      }
      epoch = epochOf(joined);
      if (!epoch) return stop("pair", "join", b.end.hostId, { code: "owner_pair_mismatch", message: "the new peer carries no pairing epoch" });
    } else if (view.status === "ordinary" || view.status === "interrupted") {
      // The hosts' epoch first (interrupted), then the kept one, else a fresh one; kept before prepare.
      const chosen = view.epoch ?? options.epoch ?? globalThis.crypto.randomUUID();
      epoch = chosen;
      options.onEpoch?.(chosen);
      const prepare = await call("pair", "prepare", b.end.hostId, () => b.api.upgradeOwnerPair(ia, { phase: "prepare", epoch: chosen }));
      if (!prepare.ok) return prepare.run;
      const token = prepare.value.upgradeToken;
      if (!token) return stop("pair", "prepare", b.end.hostId, { code: "owner_pair_upgrade_token_invalid", message: "prepare returned no token" });
      const commit = await call("pair", "commit", a.end.hostId, () => a.api.upgradeOwnerPair(ib, { phase: "commit", epoch: chosen, upgradeToken: token }));
      if (!commit.ok) return commit.run;
      if (commit.value.confirmed !== true) return stop("pair", "commit", a.end.hostId, { code: "owner_pair_mismatch", message: "commit did not confirm" });
    }
    if (!epoch) return stop("pair", "invite", a.end.hostId, { code: "owner_pair_mismatch", message: "no pairing epoch to confirm" });
    // 3. confirm (a fresh epoch: both sides; the same one as before: only a side not yet confirmed)
    options.onStep?.("confirm", 2);
    const fresh = view.status === "none";
    const upgraded = view.status === "ordinary" || view.status === "interrupted";
    const sides: [PairSide, string, PeerView | null][] = upgraded ? [] : [[b, ia, view.recordAtB], [a, ib, view.recordAtA]];
    for (const [side, peerId, before] of sides) {
      if (!fresh && before?.ownerPairConfirmed === true && before.ownerPairEpoch === epoch) continue;
      const e = epoch;
      const r = await call("confirm", "confirm", side.end.hostId, () => side.api.confirmOwnerPair(peerId, e));
      if (!r.ok) return r.run;
    }
  }
  if (!epoch) return stop("confirm", "confirm", a.end.hostId, { code: "owner_pair_mismatch", message: "no pairing epoch" });
  // 4. preset (the R6 link)
  options.onStep?.("preset", 3);
  if (!a.end.features.has(PEER_OWN_HOST_FEATURE) || !b.end.features.has(PEER_OWN_HOST_FEATURE)) return { ok: true, epoch, preset: "unsupported" };
  // Each host's record: as the page read it, the one the join returned, else read now (a fresh pairing had none).
  const records: [PairSide, string, PeerView | null][] = [];
  for (const [side, peerId, known] of [[b, ia, view.recordAtB ?? joined], [a, ib, view.recordAtA]] as const) {
    if (known) {
      records.push([side, peerId, known]);
      continue;
    }
    const r = await call("preset", "preset", side.end.hostId, async () => {
      const list = await side.api.peers();
      return list ? { ok: true as const, value: recordOf(list.peers, peerId) } : { ok: false as const, error: { code: "peer_feature_unsupported", message: "this host has no peers API" } };
    });
    if (!r.ok) return r.run;
    records.push([side, peerId, r.value]);
  }
  // A host without R6 ignores the source and applies the older manual preset (review only wider targets, accept, rights):
  // nothing is sent anywhere until both have it (owner 2026-12-26: don't change review behind the owner's back).
  const oldHosts = records.filter(([, , rec]) => !hasEffectiveReview(rec)).map(([side]) => side.end.hostId);
  if (oldHosts.length) return { ok: true, epoch, preset: "oldHost", oldHosts };
  for (const [side, peerId, before] of records) {
    if (isOwnHostPolicy(before?.policy)) continue;
    // This host already applied the preset for this pairing (it keeps the undo record) or restored it (its last restore
    // is of this round): whatever its policy is now was set after that, and another preset would undo it.
    const round = before?.ownerPairEpoch ?? "";
    if (before?.ownHostUndo?.epoch === round || before?.ownHostLastRevert?.epoch === round) continue;
    const r = await call("preset", "preset", side.end.hostId, () => side.api.applyPeerOwnHost(peerId, "ownerPair"));
    if (!r.ok) return r.run;
    // Linked only when the host says it applied the one-gesture link and shows its three fields.
    if (r.value.ownHost?.source !== "ownerPair" || !isOwnHostPolicy(r.value.peer?.policy)) return stop("preset", "preset", side.end.hostId, { code: "own_host_source_ignored", message: `own-host answered source ${String(r.value.ownHost?.source ?? "none")}` });
  }
  return { ok: true, epoch, preset: "applied" };
}

/** The two hosts (instance ids) and the round a refused preset was for. */
export interface PresetRetry {
  ia: string;
  ib: string;
  epoch: string;
}
/** A refused preset may still be retried: the same two hosts, the same confirmed round, and neither host restored it. */
export function presetRetryOk(r: PresetRetry, a: OwnerPairEnd, b: OwnerPairEnd): boolean {
  if (a.instanceId !== r.ia || b.instanceId !== r.ib) return false;
  const v = ownerPairView(a, b);
  if (v.status !== "paired" || v.epoch !== r.epoch) return false;
  return !revertedThisRound(v.recordAtA) && !revertedThisRound(v.recordAtB);
}

/** The epoch a run continues with (paired / unconfirmed / interrupted), else null. */
export function pendingEpoch(view: OwnerPairView): string | null {
  return view.epoch;
}

/** Where this desktop keeps an upgrade epoch between runs (localStorage in the app). */
export interface EpochStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
const EPOCH_KEY = "cutex.ownerPair.upgradeEpoch:";
/** One key per pair of hosts, whichever host is A (cutex: A and B may swap between runs). */
export const upgradeEpochKey = (ia: string, ib: string): string => EPOCH_KEY + [ia, ib].sort().join("|");
export function keptUpgradeEpoch(storage: EpochStorage | null, ia: string, ib: string): string | null {
  try {
    const e = storage?.getItem(upgradeEpochKey(ia, ib)) ?? null;
    return e && OWNER_PAIR_EPOCH.test(e) ? e : null;
  } catch {
    return null;
  }
}
export function keepUpgradeEpoch(storage: EpochStorage | null, ia: string, ib: string, epoch: string | null): void {
  try {
    if (epoch) storage?.setItem(upgradeEpochKey(ia, ib), epoch);
    else storage?.removeItem(upgradeEpochKey(ia, ib));
  } catch {
    // Not kept: the hosts' own records still carry an epoch a commit saved.
  }
}
/** The app's storage, or null where there is none (tests, a locked-down profile). */
export function appEpochStorage(): EpochStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * `linkMyHosts` as the UI runs it: the upgrade epoch survives a remount or a restart of this desktop. A run reuses the
 * hosts' epoch (`ownerPairUpgradePendingEpoch` / `ownerPairEpoch`), else the one kept here, else keeps a fresh one
 * before prepare; it is forgotten once the pair completes.
 */
export async function runOwnerPair(a: PairSide, b: PairSide, storage: EpochStorage | null, options: Omit<LinkOptions, "epoch" | "onEpoch"> = {}): Promise<OwnerPairRun> {
  const ia = a.end.instanceId;
  const ib = b.end.instanceId;
  if (!ia || !ib) return linkMyHosts(a, b, options);
  const kept = keptUpgradeEpoch(storage, ia, ib);
  const r = await linkMyHosts(a, b, { ...options, ...(kept ? { epoch: kept } : {}), onEpoch: (e) => keepUpgradeEpoch(storage, ia, ib, e) });
  if (r.ok) keepUpgradeEpoch(storage, ia, ib, null);
  return r;
}

// ── 恢复原来的互联设置 (cutex r338 revert-own-host; contract .claude/reports/owner-pair-host-undo-contract-20261217.md) ──
// Each host keeps what its own preset replaced (`PeerView.ownHostUndo`) and puts it back itself, comparing and writing in
// one transaction. This desktop keeps nothing on disk. A click starts one restore bound to the records the page showed
// (host, peer, epoch, undoId) with an action id per host; it is sent only while the hosts still show those records, a
// lost answer is replayed with the same id, and it stops for good when a record changed, the epoch moved, the
// capability went away or a host refused for a reason a retry cannot fix.

/** One host's restore to run: its record of the other host and the undo record that host keeps. */
export interface RevertTarget {
  hostId: string;
  peerId: string;
  undo: OwnHostUndo;
}

/**
 * The hosts with something to put back for the pairing they show now, or null: both hosts must offer
 * PEER_OWN_HOST_REVERT_FEATURE, and a host's `ownHostUndo` counts only for its record's current epoch ("" when ordinary).
 */
export function revertTargets(a: OwnerPairEnd, b: OwnerPairEnd): RevertTarget[] | null {
  if (!revertSupported(a, b)) return null;
  const view = ownerPairView(a, b);
  const out: RevertTarget[] = [];
  for (const [end, rec, peerId] of [[b, view.recordAtB, a.instanceId], [a, view.recordAtA, b.instanceId]] as const) {
    const undo = rec?.ownHostUndo;
    if (!rec || !peerId || !undo || typeof undo.undoId !== "string" || !Array.isArray(undo.fields) || undo.fields.length === 0) continue;
    if (undo.epoch !== (rec.ownerPairEpoch ?? "")) continue;
    out.push({ hostId: end.hostId, peerId, undo });
  }
  return out.length ? out : null;
}
export const revertSupported = (a: OwnerPairEnd, b: OwnerPairEnd): boolean => a.features.has(PEER_OWN_HOST_REVERT_FEATURE) && b.features.has(PEER_OWN_HOST_REVERT_FEATURE);

/** One host's answer to a restore: the host's per-field outcome, or its refusal (`retry`: the same request may be sent again). */
export type HostRevert = { hostId: string; ok: true; revert: OwnHostRevert; /** Confirmed from the host's own summary (no fields). */ summary?: true } | { hostId: string; ok: false; code: string; message: string; retry: boolean };
/** Refusals a later send of the same request may get past (the host or the link was briefly away); any other ends it. */
const REVERT_RETRY = new Set(["request_failed", "peer_unavailable", "peer_unreachable", "persistence_unavailable", "peer_rate_limited"]);

/** One host's part of a restore: the record it was started for, its action id and the host's latest answer. */
export interface RevertStep {
  hostId: string;
  peerId: string;
  epoch: string;
  undoId: string;
  actionId: string;
  answer: HostRevert | null;
}
/** One restore, as clicked: a step per host that showed a record then, and the two hosts (instance ids) it was for. */
export interface RevertOp {
  steps: RevertStep[];
  pair?: { ia: string; ib: string };
}

/** A fresh action id for one host's restore (1–128 of [A-Za-z0-9_-]). */
export function newRevertActionId(): string {
  return `revert-${globalThis.crypto.randomUUID()}`;
}

/** A restore of the records the page shows (`targets`), one action id per host. */
export function startRevert(targets: readonly RevertTarget[], pair?: { ia: string; ib: string }): RevertOp {
  return { ...(pair ? { pair } : {}), steps: targets.map((t) => ({ hostId: t.hostId, peerId: t.peerId, epoch: t.undo.epoch, undoId: t.undo.undoId, actionId: newRevertActionId(), answer: null })) };
}

/** The steps still to send: not sent yet, or refused for a reason a retry may get past. */
export const revertPending = (op: RevertOp | null): RevertStep[] => (op ? op.steps.filter((s) => !s.answer || (!s.answer.ok && s.answer.retry)) : []);

/**
 * May `op` still be sent to these hosts (read just now)? "unsupported": a host no longer offers the restore; "stale": a
 * host to send to shows another epoch, another undo record, or (for a step never sent) no record any more. A step whose
 * answer was lost may find its record already consumed: the host replays the answer for the same action id.
 */
export function revertCheck(op: RevertOp, a: OwnerPairEnd, b: OwnerPairEnd): "ok" | "stale" | "unsupported" {
  if (!revertSupported(a, b)) return "unsupported";
  const view = ownerPairView(a, b);
  // The whole pair first: the same two hosts, both readable, both on the restore's round (confirmed when it has an
  // epoch). A host without a record to restore can still have moved on; then nothing is sent to the other either.
  if (op.pair && (a.instanceId !== op.pair.ia || b.instanceId !== op.pair.ib)) return "stale";
  const round = revertEpoch(op) ?? "";
  if (view.status !== (round ? "paired" : "ordinary")) return "stale";
  if ((view.recordAtA?.ownerPairEpoch ?? "") !== round || (view.recordAtB?.ownerPairEpoch ?? "") !== round) return "stale";
  for (const s of revertPending(op)) {
    const rec = s.hostId === a.hostId ? view.recordAtA : s.hostId === b.hostId ? view.recordAtB : null;
    if (!rec || rec.id !== s.peerId || (rec.ownerPairEpoch ?? "") !== s.epoch) return "stale";
    const undo = rec.ownHostUndo;
    if (undo ? undo.undoId !== s.undoId || undo.epoch !== s.epoch : !s.answer) return "stale";
  }
  return "ok";
}

/** Send the pending steps (one call per host, the step's own epoch, undoId and action id); the answers in a new op. */
export async function sendRevert(op: RevertOp, apiOf: (hostId: string) => Pick<DaemonApi, "revertPeerOwnHost">): Promise<RevertOp> {
  const steps: RevertStep[] = [];
  const pending = new Set(revertPending(op));
  for (const s of op.steps) {
    if (!pending.has(s)) {
      steps.push(s);
      continue;
    }
    let answer: HostRevert;
    try {
      const r = await apiOf(s.hostId).revertPeerOwnHost(s.peerId, { epoch: s.epoch, undoId: s.undoId, actionId: s.actionId });
      answer = r.ok ? { hostId: s.hostId, ok: true, revert: r.value.revert } : { hostId: s.hostId, ok: false, code: r.error.code, message: r.error.message, retry: REVERT_RETRY.has(r.error.code) };
    } catch (e) {
      answer = { hostId: s.hostId, ok: false, code: "request_failed", message: e instanceof Error ? e.message : String(e), retry: true };
    }
    steps.push({ ...s, answer });
  }
  return { ...op, steps };
}

/** Refusals of a restore whose own answer may be gone: the host's replay receipt was replaced by a later restore, or
 *  the request met the record already consumed. The host's summary may still show this very record restored. */
const REVERT_RECHECK = new Set(["own_host_undo_missing", "own_host_undo_changed", "idempotency_conflict"]);
export const revertNeedsRecheck = (op: RevertOp): boolean => op.steps.some((s) => !!s.answer && !s.answer.ok && REVERT_RECHECK.has(s.answer.code));
/**
 * After such a refusal, the hosts read again: a step whose host's `ownHostLastRevert` is of its own record (epoch and
 * undoId, on the same peer) did restore; its answer becomes that summary. Otherwise the refusal stands.
 */
export function reconcileRevert(op: RevertOp, a: OwnerPairEnd, b: OwnerPairEnd): RevertOp {
  const view = ownerPairView(a, b);
  return {
    ...op,
    steps: op.steps.map((s) => {
      if (!s.answer || s.answer.ok || !REVERT_RECHECK.has(s.answer.code)) return s;
      const rec = s.hostId === a.hostId ? view.recordAtA : s.hostId === b.hostId ? view.recordAtB : null;
      const last = rec?.ownHostLastRevert;
      if (!rec || rec.id !== s.peerId || !last || last.epoch !== s.epoch || last.undoId !== s.undoId) return s;
      return { ...s, answer: { hostId: s.hostId, ok: true, revert: { epoch: last.epoch, fields: {}, complete: last.complete }, summary: true } };
    }),
  };
}

/**
 * A host's last restore if it is the latest thing done to its preset this round: of the record's current epoch, and no
 * newer preset record is waiting beside it (a new preset may sit beside an old summary).
 */
export function lastRevertNow(rec: PeerView | null | undefined): OwnHostLastRevert | null {
  const last = rec?.ownHostLastRevert;
  const round = rec?.ownerPairEpoch ?? "";
  if (!rec || !last || typeof last.undoId !== "string" || last.epoch !== round) return null;
  return rec.ownHostUndo?.epoch === round ? null : last;
}
/** A host shows a restore of the current round (whatever came after): a preset is not offered again. */
export const revertedThisRound = (rec: PeerView | null | undefined): boolean => !!rec?.ownHostLastRevert && rec.ownHostLastRevert.epoch === (rec.ownerPairEpoch ?? "");

/**
 * 已恢复 for the pair, from the hosts' own summaries: both hosts' last restore is of this round and complete, and where
 * this page sent a restore, of the record it sent (epoch and undoId). A record that is gone proves nothing.
 */
export function revertDone(a: OwnerPairEnd, b: OwnerPairEnd, op: RevertOp | null): boolean {
  const view = ownerPairView(a, b);
  return ([[a.hostId, view.recordAtA], [b.hostId, view.recordAtB]] as const).every(([hostId, rec]) => {
    const last = lastRevertNow(rec);
    const step = op?.steps.find((s) => s.hostId === hostId);
    return !!last && last.complete && (!step || (step.undoId === last.undoId && step.epoch === last.epoch));
  });
}
/** The epoch a restore belongs to (its records'). */
export const revertEpoch = (op: RevertOp): string | null => op.steps[0]?.epoch ?? null;

/** Refusal codes the button words itself; others show the raw code. */
export const OWNER_PAIR_CODES = ["own_host_source_unknown", "own_host_source_ignored", "own_host_undo_missing", "own_host_undo_changed", "owner_pair_epoch_changed", "idempotency_conflict", "full_owner_pair_required", "owner_pair_mismatch", "owner_pair_upgrade_token_invalid", "owner_pair_upgrade_pending", "owner_confirm_required", "peer_unavailable", "peer_feature_unsupported", "peer_not_found", "peer_unreachable", "peer_exists", "label_taken", "invalid_pairing_code", "peer_rate_limited", "owner_local_only", "loopback_only", "peer_callback_unavailable"] as const;
