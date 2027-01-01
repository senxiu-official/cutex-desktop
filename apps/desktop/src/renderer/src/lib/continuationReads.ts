// r357: a delegation's continuation as its tree node has it (rush 2026-12-28, B+C 1ac03b9c7). The /v2/asks rows keep a
// light `continuationWait` (state, kind, since, nextWakeAt, at most pauseReason / blockedReason): waitKind, the times,
// the notice, canResume and resumeBlockedReason are only on the tree node, with the approval card.
//
// What is read, and how much (review 2026-12-28 P2-1: an older host sends no more requests than before r357):
// - only hosts that declare the r357 continuation (CONTINUATION_TREE_FEATURES in the host's featureList, which the store
//   keeps per host and refreshes on connect / reconnect / access change). Any other host gets no read at all and keeps
//   its old words — never decided by a failed read;
// - only rows the node says more about: a paused wait, or a wait on an external condition (not after / children / jobs);
// - at most MAX_PER_HOST reads at a time per host, the rest wait in order (as lib/endingLoader);
// - one read per delegation and continuation shape (state, since, reason, record revision); a failed read is not cached
//   as an answer: it is retried after a backoff (30 s, doubling to 10 min) while the row is on screen;
// - every read has a generation: after an invalidation (`cutex/delegation/continuationPaused`, continuationChanged) or a
//   new shape, an older read's answer never lands.
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { DELEGATION_CAPABILITIES } from "@cutex-desktop/protocol";
import type { AskSummary } from "../../../shared/ipc";
import type { ContinuationResumeRead } from "../../../shared/delegationUpgradePreview";
import { continuationFacts, type ContinuationFacts } from "../../../shared/continuationFacts";
import { useApp } from "../store";
import { delegationApi } from "./delegationStore";
import { hostKey } from "./hostKeys";
import { providerLimitWait } from "./continuationWait";
import type { HostDataSource } from "./hostScope";
import { LOCAL_HOST_ID } from "../../../shared/hosts";

/** The features a host declares when its tree nodes carry the r357 continuation facts. */
export const CONTINUATION_TREE_FEATURES = [DELEGATION_CAPABILITIES.tree, DELEGATION_CAPABILITIES.continuation, DELEGATION_CAPABILITIES.continuationConditions] as const;
export const MAX_PER_HOST = 2;
const FIRST_BACKOFF = 30_000;
const MAX_BACKOFF = 600_000;

interface Entry {
  shape: string;
  gen: number;
  /** undefined: in flight, queued or failed (retried later). null: the host has no tree node for it (not found / not
   *  the owner's): its old behaviour. */
  read?: ContinuationResumeRead | null;
}

const useReads = create<Record<string, Entry>>(() => ({}));

/** Whether `host` declares the r357 continuation on its tree nodes (false while its features load). */
export function hostReadsTree(source: HostDataSource, host: string): boolean {
  // The focus host's fields or its `byHost` slice (lib/hostScope hostData), tolerating a store without either.
  const data: { featuresKnown?: boolean; features?: ReadonlySet<string> } | undefined =
    host === (source.hosts?.active ?? LOCAL_HOST_ID) ? source : source.byHost?.[host];
  return !!data?.featuresKnown && !!data.features && CONTINUATION_TREE_FEATURES.every((f) => data.features!.has(f));
}
let gate = (host: string) => hostReadsTree(useApp.getState(), host);
const useGate = (host: string) => useApp((s) => (gateOverride ? gateOverride(host) : hostReadsTree(s, host)));
let gateOverride: ((host: string) => boolean) | null = null;

/** What makes a read stale: the row's continuation shape and record revision. */
export function continuationShape(d: Pick<AskSummary, "continuationWait" | "revision">): string {
  const w = d.continuationWait as (Record<string, unknown> & { state?: string; since?: string | null }) | null | undefined;
  return [w?.state ?? "", w?.since ?? "", String(w?.pauseReason ?? ""), String(w?.blockedReason ?? ""), String(d.revision ?? "")].join("|");
}

const OWN_KINDS = new Set(["after", "children", "jobs"]);
/** Rows the tree node says more about: a paused wait, or a wait on an external condition (a command, a process, a file,
 *  a local service, a lost condition, a kind this app does not know). After / children / jobs waits and ready /
 *  limited rows read nothing (allow-continue on a limited card reads for itself). */
export function wantsTreeRead(d: Pick<AskSummary, "continuationWait" | "closed">): boolean {
  const w = d.continuationWait;
  if (d.closed || !w) return false;
  return w.state === "paused" || (w.state === "waiting" && !OWN_KINDS.has(w.kind));
}

// ---- the per-host queue ----
interface Job { key: string; host: string; gen: number; shape: string; projectId: string | null; askId: string }
const active = new Map<string, number>();
const queued = new Map<string, Job[]>();
const backoff = new Map<string, { until: number; delay: number }>();
const retries = new Map<string, ReturnType<typeof setTimeout>>();
let nextGen = 1;
let clock = () => Date.now();

function ensure(host: string, d: AskSummary): void {
  if (!gate(host) || !wantsTreeRead(d)) return;
  const key = hostKey(host, d.askId);
  const shape = continuationShape(d);
  const current = useReads.getState()[key];
  if (current && current.shape === shape) return;
  const off = backoff.get(key);
  if (off && clock() < off.until) return;
  const gen = nextGen++;
  useReads.setState({ [key]: { shape, gen } });
  const list = (queued.get(host) ?? []).filter((j) => j.key !== key);
  list.push({ key, host, gen, shape, projectId: d.projectId ?? null, askId: d.askId });
  queued.set(host, list);
  pump(host);
}

function pump(host: string): void {
  const list = queued.get(host) ?? [];
  while ((active.get(host) ?? 0) < MAX_PER_HOST && list.length) {
    const job = list.shift()!;
    // Dropped or re-asked while it waited: no request.
    if (useReads.getState()[job.key]?.gen !== job.gen) continue;
    active.set(host, (active.get(host) ?? 0) + 1);
    void run(job).finally(() => {
      active.set(host, (active.get(host) ?? 1) - 1);
      pump(host);
    });
  }
}

async function run(job: Job): Promise<void> {
  let read: ContinuationResumeRead | null;
  try {
    read = await delegationApi(job.host).delegationContinuationResume(job.projectId, job.askId);
  } catch {
    // Not an answer: no cache; retried after the backoff (the entry goes, a row on screen asks again).
    if (useReads.getState()[job.key]?.gen !== job.gen) return;
    const prev = backoff.get(job.key);
    const delay = prev ? Math.min(prev.delay * 2, MAX_BACKOFF) : FIRST_BACKOFF;
    backoff.set(job.key, { until: clock() + delay, delay });
    clearTimeout(retries.get(job.key));
    retries.set(job.key, setTimeout(() => {
      retries.delete(job.key);
      if (useReads.getState()[job.key]?.gen === job.gen) drop(job.key);
    }, delay));
    return;
  }
  backoff.delete(job.key);
  // Invalidated or re-asked meanwhile: the newer read lands, never this one.
  if (useReads.getState()[job.key]?.gen !== job.gen) return;
  useReads.setState({ [job.key]: { shape: job.shape, gen: job.gen, read: read ?? null } });
}

function drop(key: string): void {
  useReads.setState((s) => {
    if (!(key in s)) return s;
    const next = { ...s };
    delete next[key];
    return next;
  }, true);
}

/** Whether the body's 允许继续 card reads this row's tree node itself (components/DelegationContinuationAllow: a local
 *  paused row, not a provider limit, an owner viewer). Where that card is on screen, the row's other words take its read
 *  (`useRowWithFacts(…, fetch = false)`): one read per row (review fd5250142 P3-1). Pure. */
export function cardReadsContinuation(d: Pick<AskSummary, "remote" | "continuationWait"> | null | undefined, isOwner: boolean): boolean {
  return !!d && !d.remote && isOwner && d.continuationWait?.state === "paused" && !providerLimitWait(d.continuationWait);
}

/** A generation for a read made elsewhere, taken when its request is sent (noteContinuationRead): reads are ordered by
 *  when they were asked, not by when they answer. */
export function reserveContinuationRead(): number {
  return nextGen++;
}

/** A read made elsewhere for this row (the card's 允许继续 / 继续, components/DelegationContinuationAllow): kept for the
 *  row's shape so the other places that show the row (the detail header, 接下来, the composer line) use it without a
 *  read of their own. `gen` was reserved when the request went out (reserveContinuationRead): a read asked before the
 *  one already kept never replaces it, whenever it answers (review fd5250142 P2-1); one asked before a newer read that
 *  has no answer yet fills in until that read answers. */
export function noteContinuationRead(host: string, d: AskSummary, read: ContinuationResumeRead | null, gen: number): void {
  if (!read || !wantsTreeRead(d)) return;
  const key = hostKey(host, d.askId);
  const current = useReads.getState()[key];
  const shape = continuationShape(d);
  if (current && current.gen > gen) {
    // A newer read for the same shape still has no answer (in flight, or failed and backing off): hold this one
    // meanwhile under the newer read's generation — its answer replaces it, its failure leaves it (review 0b4167872 P3-1).
    if (current.read === undefined && current.shape === shape) useReads.setState({ [key]: { ...current, read } });
    return;
  }
  useReads.setState({ [key]: { shape, gen, read } });
}

/** Drops `askId`'s read (or every read of `host`): the next render reads the node again (the backoff of a failed read
 *  is forgotten too: an event says something changed). */
export function invalidateContinuationRead(host: string, askId?: string): void {
  const prefix = hostKey(host, "");
  const hit = (key: string) => (askId ? key === hostKey(host, askId) : key.startsWith(prefix));
  for (const key of [...backoff.keys()]) if (hit(key)) backoff.delete(key);
  for (const [key, timer] of [...retries]) if (hit(key)) { clearTimeout(timer); retries.delete(key); }
  const list = queued.get(host);
  if (list) queued.set(host, list.filter((j) => !hit(j.key)));
  useReads.setState((s) => {
    const next = { ...s };
    for (const key of Object.keys(next)) if (hit(key)) delete next[key];
    return next;
  }, true);
}

/** The tree node's read for one row on screen (undefined while it loads or when the row has no open wait). */
export function useContinuationRead(host: string, d: AskSummary | null | undefined, fetch = true): ContinuationResumeRead | null | undefined {
  const open = useGate(host);
  const want = open && !!d && wantsTreeRead(d);
  const ask = want && fetch;
  const key = d ? hostKey(host, d.askId) : "";
  const shape = d ? continuationShape(d) : "";
  const entry = useReads((s) => (want ? s[key] : undefined));
  useEffect(() => {
    if (ask && d) ensure(host, d);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shape` stands for the row's continuation
  }, [ask, host, key, shape, entry === undefined]);
  return entry && entry.shape === shape ? entry.read : undefined;
}

/** The r357 facts of a row: its own (a host that sends them on the row), else its tree node's. */
export function useContinuationFacts(host: string, d: AskSummary | null | undefined): ContinuationFacts | null {
  const own = useMemo(() => (d?.continuationWait ? continuationFacts(d.continuationWait) : null), [d?.continuationWait]);
  const read = useContinuationRead(host, own ? null : d);
  return own ?? read?.facts ?? null;
}

/** Reads for several rows (接下来's stalled candidates): askId → read (undefined while loading). */
export function useContinuationReads(host: string, rows: readonly AskSummary[]): Record<string, ContinuationResumeRead | null | undefined> {
  const open = useGate(host);
  const keys = rows.map((d) => `${hostKey(host, d.askId)}#${continuationShape(d)}`).join(",");
  const entries = useReads((s) => s);
  useEffect(() => {
    if (open) for (const d of rows) ensure(host, d);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` stands for the rows and their shapes
  }, [open, host, keys, entries]);
  return useMemo(() => {
    const out: Record<string, ContinuationResumeRead | null | undefined> = {};
    for (const d of rows) {
      const e = entries[hostKey(host, d.askId)];
      out[d.askId] = e && e.shape === continuationShape(d) ? e.read : undefined;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` stands for the rows and their shapes
  }, [host, keys, entries]);
}

/** Tests: forget every read and queue; `gate` stands for the host's features. */
export function resetContinuationReadsForTest(options: { gate?: (host: string) => boolean; now?: () => number } = {}): void {
  for (const timer of retries.values()) clearTimeout(timer);
  active.clear(); queued.clear(); backoff.clear(); retries.clear();
  gateOverride = options.gate ?? null;
  gate = gateOverride ?? ((host: string) => hostReadsTree(useApp.getState(), host));
  clock = options.now ?? (() => Date.now());
  useReads.setState({}, true);
}

/** `d` with its tree node's r357 facts in its `continuationWait` (pure): the row's own words and forms then read them. */
export function withTreeFacts<D extends Pick<AskSummary, "continuationWait">>(d: D, facts: ContinuationFacts | null | undefined): D {
  if (!facts || !d.continuationWait) return d;
  return { ...d, continuationWait: { ...d.continuationWait, ...facts } };
}

/** A row on screen with its tree node's facts (the row itself when it carries them, has no open wait or is loading).
 *  `fetch` false: only a read already made for it (no request of its own). */
export function useRowWithFacts<D extends AskSummary | null>(host: string, d: D, fetch = true): D {
  const own = !!d?.continuationWait && continuationFacts(d.continuationWait) !== null;
  const read = useContinuationRead(host, own ? null : d, fetch);
  return useMemo(() => (d ? withTreeFacts(d as AskSummary, read?.facts) : d) as D, [d, read]);
}

/** Lists (review 81a2d8fc6 P3-1): a row's facts only from a read already made for it — a list never reads. Returns
 *  `row → row with the cached facts` (the row itself without a current read). */
export function useCachedRowFacts(host: string): <D extends AskSummary>(d: D) => D {
  const entries = useReads((s) => s);
  return useMemo(() => <D extends AskSummary>(d: D): D => {
    if (!d.continuationWait || continuationFacts(d.continuationWait)) return d;
    const e = entries[hostKey(host, d.askId)];
    return e && e.shape === continuationShape(d) && e.read?.facts ? withTreeFacts(d, e.read.facts) : d;
  }, [entries, host]);
}

/** 接下来's stalled rows (registry 2.24): those whose tree node is r357 (facts), allows continuing, and whose card lets
 *  this viewer approve — after `base` (pure). */
export function joinStalled(base: AskSummary[], stalled: readonly AskSummary[], reads: Record<string, ContinuationResumeRead | null | undefined>): AskSummary[] {
  const ok = stalled.filter((d) => {
    const r = reads[d.askId];
    return !!r?.facts && r.allowed && !!r.approval?.allowedActions?.approve && !base.some((b) => b.askId === d.askId);
  });
  return ok.length ? [...base, ...ok] : base;
}
