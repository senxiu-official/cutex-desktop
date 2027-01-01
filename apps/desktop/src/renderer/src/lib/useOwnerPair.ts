// Live state of two of the owner's hosts for components/OwnerPairAction and any later entry (协作 › 我的主机):
// lib/ownerPair decides and runs (`linkMyHosts`); this reads each host's peer list — refetched on
// `cutex/peers/changed` from either host — reports the running step, keeps the last result, retries only the preset
// after it alone was refused. An upgrade's epoch is the hosts' own when they
// carry one (`ownerPairUpgradePendingEpoch` / `ownerPairEpoch`, read fresh before every run), else the one kept in
// localStorage for this pair (`runOwnerPair`), so a remount or a restart of the desktop resumes the same upgrade.
import { useCallback, useEffect, useRef, useState } from "react";
import { PEERS_CHANGED_EVENT, type OwnHostLastRevert, type PeerView } from "../../../shared/peers";
import { bridge } from "../bridge";
import { useHostOwnership } from "./hostOwnership";
import { appEpochStorage, keepUpgradeEpoch, lastRevertNow, ownerPairView, presetRetryOk, reconcileRevert, revertNeedsRecheck, revertedThisRound, type PresetRetry, revertCheck, revertDone, revertEpoch, revertPending, revertSupported, revertTargets, runOwnerPair, sendRevert, startRevert, type HostRevert, type LinkStep, type OwnerPairEnd, type OwnerPairRun, type OwnerPairView, type RevertOp } from "./ownerPair";
import { daemonApiOf, useFocusHostId } from "./targetHost";
import { useHostData, useHostLook } from "./useHostScope";

export type RevertNotice = "stale" | "unsupported";
const NO_FEATURES: ReadonlySet<string> = new Set();
type Lists = Record<string, readonly PeerView[] | null | undefined>;

function useEnd(hostId: string, peers: readonly PeerView[] | null | undefined): OwnerPairEnd {
  const data = useHostData(hostId);
  const look = useHostLook(hostId);
  const own = useHostOwnership(hostId);
  const daemon = data?.daemon;
  const connected = daemon?.kind === "connected";
  return {
    hostId,
    label: look?.label ?? hostId,
    connected,
    instanceId: connected ? (daemon.instanceId ?? null) : null,
    features: data?.features ?? NO_FEATURES,
    owner: own.role === "owner" || own.role === "older",
    peers,
  };
}

export interface OwnerPairState {
  view: OwnerPairView;
  a: OwnerPairEnd;
  b: OwnerPairEnd;
  /** The step running now (null: idle). */
  step: LinkStep | null;
  /** The last run's result. */
  result: OwnerPairRun | null;
  /** 恢复原来的互联设置 can be clicked: both hosts offer it, and a record the hosts show (or a restore already started)
   *  still has something to send. */
  revertable: boolean;
  /** A restore was started on this page (its answers are shown; the preset is not offered again). */
  reverting: boolean;
  /** Each host's latest answer to the restore started on this page (empty: none yet). */
  reverts: readonly HostRevert[];
  /** Both hosts report a complete restore of this round (and of the records this page sent, if it sent any). */
  reverted: boolean;
  /** Each host's last restore of this round, as the host reports it (after a reload or from another entry). */
  lastReverts: readonly { hostId: string; last: OwnHostLastRevert }[];
  /** A host already restored this round: the preset is not offered again. */
  revertedRound: boolean;
  /** Why the last click sent nothing: a record changed or the epoch moved ("stale"), or a host no longer offers it. */
  revertNotice: RevertNotice | null;
  /** The last click sent nothing because the hosts' state kept changing while it was read: what was pending (a refused
   *  preset's retry, a restore with its action ids) is kept for the next click, which checks the hosts again. */
  unsettled: boolean;
  /** Hosts whose latest read failed (a timeout, a proxy's answer): nothing is concluded from the lists until both are
   *  read in one refresh; the page says so and offers to read again. */
  unreadable: readonly string[];
  /** Read both hosts again (no write). */
  reread(): void;
  /** A refused preset's retry no longer applies (another round, or a host restored it): it is withdrawn, and said so. */
  presetEnded: boolean;
  run(): Promise<void>;
  /** Retry only the preset (after `owner_local_only` and the like; the pairing is already done). */
  retryPreset(): Promise<void>;
  /** Restore the records the page shows; a retry sends the same records with the same action ids, only while the hosts
   *  still show them. */
  revert(): Promise<void>;
}

export function useOwnerPair(hostA: string, hostB: string): OwnerPairState {
  const focus = useFocusHostId();
  const [lists, setLists] = useState<Lists>({});
  const [step, setStep] = useState<LinkStep | null>(null);
  const [result, setResult] = useState<OwnerPairRun | null>(null);
  const a = useEnd(hostA, lists[hostA]);
  const b = useEnd(hostB, lists[hostB]);
  // The latest render's hosts (connection, instance, capabilities): a check after an await uses these, not the click's.
  const endsRef = useRef({ a, b });
  endsRef.current = { a, b };
  // The hosts and round a refused preset was for (its 重试 applies only while they still stand).
  const [presetFor, setPresetFor] = useState<PresetRetry | null>(null);
  const [unsettled, setUnsettled] = useState(false);
  // Hosts whose latest read failed, and how many reads in a row failed (for the next automatic read).
  const [unreadable, setUnreadable] = useState<readonly string[]>([]);
  const [failRun, setFailRun] = useState(0);
  const seq = useRef(0);
  const connKey = `${a.connected ? a.instanceId : ""}|${b.connected ? b.instanceId : ""}`;
  // Both hosts' lists, kept as the page's state; null when a later read started meanwhile (its answer is newer).
  // A read that failed (a timeout, a dropped link) says nothing about the host: the list read before stays, and
  // `failed` tells a write not to act on it. Only a host without the API (404 / 405) reads as null.
  const load = useCallback(async (): Promise<{ lists: Lists; failed: boolean } | null> => {
    const mine = ++seq.current;
    const FAILED = Symbol("failed");
    const read = async (hostId: string, connected: boolean): Promise<readonly PeerView[] | null | undefined | typeof FAILED> => {
      if (!connected) return undefined;
      try {
        const r = await daemonApiOf(hostId, focus).peers();
        return r ? r.peers : null;
      } catch {
        return FAILED;
      }
    };
    const [la, lb] = await Promise.all([read(hostA, a.connected), read(hostB, b.connected)]);
    if (mine !== seq.current) return null;
    const failed = la === FAILED || lb === FAILED;
    const bad = [...(la === FAILED ? [hostA] : []), ...(lb === FAILED ? [hostB] : [])];
    setUnreadable((prev) => (prev.join("|") === bad.join("|") ? prev : bad));
    setFailRun((n) => (failed ? n + 1 : 0));
    setLists((prev) => ({ [hostA]: la === FAILED ? prev[hostA] : la, [hostB]: lb === FAILED ? prev[hostB] : lb }));
    return { lists: { [hostA]: la === FAILED ? undefined : la, [hostB]: lb === FAILED ? undefined : lb }, failed };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `connKey` stands for the two connections
  }, [hostA, hostB, focus, connKey]);
  useEffect(() => {
    void load();
  }, [load]);
  // A failed read is tried again on its own (3 s, doubling up to 60 s) until both hosts read; events still read at once.
  useEffect(() => {
    if (failRun === 0) return;
    const timer = setTimeout(() => void loadRef.current(), Math.min(3000 * 2 ** (failRun - 1), 60000));
    return () => clearTimeout(timer);
  }, [failRun]);
  const loadRef = useRef(load);
  loadRef.current = load;
  /**
   * Read both hosts for a write: the lists of the latest read, with the hosts (instance, capabilities) of the latest
   * render. A read overtaken by a later one (a host reported a change meanwhile) is read again, so an older answer never
   * stands in for a newer state (a restore summary, another round). Null when it cannot be settled: overtaken three
   * times, a read that failed, or a host not connected or not readable now. What a write was about to do is then kept.
   */
  const readForWrite = async (): Promise<{ a: OwnerPairEnd; b: OwnerPairEnd } | null> => {
    for (let i = 0; i < 3; i++) {
      const now = await loadRef.current();
      if (!now) continue;
      if (now.failed) return null;
      const fresh = { a: { ...endsRef.current.a, peers: now.lists[hostA] }, b: { ...endsRef.current.b, peers: now.lists[hostB] } };
      return ownerPairView(fresh.a, fresh.b).status === "unknown" ? null : fresh;
    }
    return null;
  };
  useEffect(() => {
    if (typeof bridge.on !== "function") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = bridge.on("hostEvent", ({ hostId, envelope }) => {
      if ((hostId !== hostA && hostId !== hostB) || envelope.cutex?.method !== PEERS_CHANGED_EVENT || timer) return;
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, 400);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [hostA, hostB, load]);
  // 恢复原来的互联设置 as clicked: bound to the records the page showed then (host, peer, epoch, undoId, action id).
  const [op, setOp] = useState<RevertOp | null>(null);
  // Why the last click sent nothing: a record changed ("stale") or a host no longer offers the restore.
  const [notice, setNotice] = useState<RevertNotice | null>(null);
  const opRef = useRef<RevertOp | null>(null);
  const keepOp = (next: RevertOp | null) => {
    opRef.current = next;
    setOp(next);
  };
  const view = ownerPairView(a, b);
  // Both hosts read in the latest refresh: the only state anything is concluded from (已恢复, a round that moved on, a
  // preset withdrawn). A list kept from an earlier read only keeps what was pending (records, action ids).
  const known = unreadable.length === 0 && view.status !== "unknown";
  // Paired (here or from another desktop), as read in one refresh: a kept upgrade epoch has nothing left to resume.
  const pairedIds = known && view.status === "paired" ? `${a.instanceId}|${b.instanceId}` : null;
  useEffect(() => {
    if (pairedIds) keepUpgradeEpoch(appEpochStorage(), ...(pairedIds.split("|") as [string, string]), null);
  }, [pairedIds]);
  // Another pairing round (or none): a restore of the old round, its answers and its retries are dropped.
  const epochNow = view.epoch ?? "";
  useEffect(() => {
    const cur = opRef.current;
    // Not known now (a host not connected or not read yet): nothing is concluded about the round.
    if (!cur || step || !known || revertEpoch(cur) === epochNow) return;
    // A restore still to send is abandoned: say so (one that ended needs no word).
    if (revertPending(cur).length > 0) setNotice("stale");
    keepOp(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new epoch or once a step ends
  }, [epochNow, step, known]);
  const go = async (presetOnly: boolean) => {
    if (step) return;
    setStep(presetOnly ? "preset" : "enable");
    setUnsettled(false);
    try {
      // Both hosts' records as they are now (another run, or one interrupted earlier, may have left an epoch).
      const fresh = await readForWrite();
      // Not settled (the hosts kept changing while read): nothing is sent and nothing is forgotten; a later click checks
      // again. A settled state that no longer allows it ends it below (presetRetryOk in linkMyHosts).
      if (!fresh) {
        setUnsettled(true);
        return;
      }
      // A retry the hosts no longer allow: nothing is sent; the refused preset stays recorded, shown as withdrawn.
      if (presetOnly && !(presetFor && presetRetryOk(presetFor, fresh.a, fresh.b))) return;
      keepOp(null);
      setNotice(null);
      setResult(null);
      const { a: fa, b: fb } = fresh;
      const retryFor = presetOnly ? presetFor : null;
      setPresetFor(null);
      const r = await runOwnerPair({ end: fa, api: daemonApiOf(hostA, focus) }, { end: fb, api: daemonApiOf(hostB, focus) }, appEpochStorage(), { presetOnly, ...(retryFor ? { presetFor: retryFor } : {}), onStep: (s) => setStep(s) });
      // A retry that no longer applies (another round, a host restored it): nothing was sent; the page shows the hosts.
      setResult(r.ok && r.preset === "stale" ? null : r);
      if (!r.ok && r.failure.step === "preset" && r.epoch && fa.instanceId && fb.instanceId) setPresetFor({ ia: fa.instanceId, ib: fb.instanceId, epoch: r.epoch });
      // R6: an older host got nothing; once it is updated, 重试 runs only the link for this same confirmed round.
      if (r.ok && r.preset === "oldHost" && r.epoch && fa.instanceId && fb.instanceId) setPresetFor({ ia: fa.instanceId, ib: fb.instanceId, epoch: r.epoch });
    } finally {
      await load();
      setStep(null);
    }
  };
  // What a click does now: send what this restore still has to send (same records, same action ids), or start a new
  // one for records the hosts show that this restore never covered (after it ended, e.g. a record that changed).
  // A new restore is defined only from both hosts read in one refresh; one already started goes on (rechecked first).
  const fresh = known ? revertTargets(a, b) : null;
  const pending = revertPending(op).length > 0;
  const newTargets = fresh?.filter((t) => !op?.steps.some((s) => s.undoId === t.undo.undoId)) ?? [];
  const revertable = op ? revertSupported(a, b) && (pending || newTargets.length > 0) : !!fresh;
  const revert = async () => {
    if (step || !revertable) return;
    const cur = opRef.current;
    const bound = cur && revertPending(cur).length > 0 ? cur : newTargets.length && a.instanceId && b.instanceId ? startRevert(newTargets, { ia: a.instanceId, ib: b.instanceId }) : null;
    if (!bound) return;
    setStep("preset");
    setNotice(null);
    setUnsettled(false);
    try {
      // The hosts' records as they are now: sent only if they are still the ones this restore is for.
      const fresh = await readForWrite();
      // Not settled: nothing is sent; the restore (its records and action ids) stays for the next click.
      if (!fresh) {
        setUnsettled(true);
        return;
      }
      keepOp(bound);
      const check = revertCheck(bound, fresh.a, fresh.b);
      if (check !== "ok") {
        setNotice(check);
        keepOp(cur === bound ? null : cur);
        return;
      }
      // A preset that stopped half-way is not offered again once a restore starts: it would undo the restore.
      setResult((r) => (r && !r.ok && r.failure.step === "preset" ? null : r));
      let sent = await sendRevert(bound, (hostId) => daemonApiOf(hostId, focus));
      // A refusal that may hide a restore already done (its receipt replaced): the hosts' own summaries decide.
      if (revertNeedsRecheck(sent)) {
        const after = await readForWrite();
        if (after) sent = reconcileRevert(sent, after.a, after.b);
      }
      keepOp(sent);
    } finally {
      await load();
      setStep(null);
    }
  };
  // Withdrawn only on a known state (a host not read now says nothing about the round).
  const presetEnded = !!result && !result.ok && result.failure.step === "preset" && known && !(presetFor && presetRetryOk(presetFor, a, b));
  return {
    view,
    a,
    b,
    step,
    // A refused preset of another round, or of one a host restored since, is no longer shown (nor its 重试).
    result: presetEnded ? null : result,
    presetEnded,
    revertable,
    reverting: !!op,
    reverts: op ? op.steps.flatMap((s) => (s.answer ? [s.answer] : [])) : [],
    reverted: known && revertDone(a, b, op),
    lastReverts: (known ? ([[hostA, view.recordAtA], [hostB, view.recordAtB]] as const) : []).flatMap(([hostId, rec]) => {
      const last = lastRevertNow(rec);
      return last ? [{ hostId, last }] : [];
    }),
    revertedRound: known && (revertedThisRound(view.recordAtA) || revertedThisRound(view.recordAtB)),
    revertNotice: notice,
    unsettled,
    unreadable,
    reread: () => void load(),
    run: () => go(false),
    retryPreset: () => go(true),
    revert,
  };
}
