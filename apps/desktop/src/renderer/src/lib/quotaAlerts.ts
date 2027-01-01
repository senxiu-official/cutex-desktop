// 额度提醒发送方式 on this desktop (cutex `profile-quota-alert-mode-v1`, owner 2026-12-15; @cutex-desktop/cutex-client/quotaAlerts):
// per host, the host-wide mode (always / thisCycle / off); per host and Profile, its windows' 本周期提醒. Used by the
// quota-alerts module (Settings › Profile) and by the 本周期提醒 control beside a quota window (components/QuotaAlertArm).
//
// What is shown is never older than what was already shown (review bc831fa5):
// - every request takes a stamp when it starts; a response replaces the mode or a Profile's windows only when it started
//   after the one shown (a slow GET or write receipt never puts back an earlier cycle, pool state or saved mode);
// - Profiles of the same quota pool share one state on the host: after any write, every Profile in use on that host is
//   read again, its own included (the host stays the authority on pools; concurrent writes end on a fresh read);
// - reads of the same thing coalesce (one in flight, one more after it at most), so a burst of quota pushes costs a read
//   per Profile, not one per push.
// Reads follow the consumers in use (useQuotaAlertsFor / useQuotaAlertMode): the quota push listener exists only while one
// is retained, a Profile is read again only while shown, and the last consumer of a host leaving (module off, capability
// withdrawn, page gone) or the host's connection being replaced makes its requests in flight stale.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../bridge";
import { onHostReset } from "./hostSwitch";
import { hostApi } from "./hostLists";
import { QUOTA_UPDATED_EVENT } from "./quota";
import { useTargetFeatures, useTargetHostId } from "./targetHost";
import { useHostData } from "./useHostScope";
import { useModuleSwitch } from "./moduleSwitch";
import { QUOTA_ALERT_CYCLE_CHANGED, QUOTA_ALERT_MODE_CHANGED, QUOTA_ALERT_MODE_FEATURE, type ProfileQuotaAlerts, type QuotaAlertKnownMode, type QuotaAlertMode } from "@cutex-desktop/cutex-client/quotaAlerts";
import type { JobResult } from "../../../shared/ipc";

/** A read: loading (no value yet), a value, or the host's refusal (its raw code kept; the earlier value stays). */
export type QuotaAlertRead<T> = { status: "loading"; value?: T } | { status: "ok"; value: T } | { status: "error"; code: string; message: string; value?: T };

const pkey = (hostId: string, profile: string) => `${hostId}\n${profile}`;
const wkey = (hostId: string, profile: string, windowId: string) => `${pkey(hostId, profile)}\n${windowId}`;
const hostOf = (key: string) => key.slice(0, key.indexOf("\n"));

interface Store {
  modes: Record<string, QuotaAlertRead<QuotaAlertMode>>;
  profiles: Record<string, QuotaAlertRead<ProfileQuotaAlerts>>;
  /** Windows with a write out (host \n profile \n window). */
  busy: Record<string, true>;
  /**
   * A window's cycle the host just refused (`quota_alert_cycle_changed`), by host \n profile \n window: not offered again
   * until a read of that Profile started after the refusal (`at`, its stamp) arrives (review 7fd651a4: a reopened page
   * keeps the refused cycle cached; review 350d0cb9: a read out before the refusal does not count).
   */
  refused: Record<string, { resetAt: number; at: number }>;
}
export const useQuotaAlertsStore = create<Store>(() => ({ modes: {}, profiles: {}, busy: {}, refused: {} }));

const failed = (e: unknown): JobResult<never> => ({ ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) });
const run = async <T,>(call: () => Promise<JobResult<T>>): Promise<JobResult<T>> => {
  try {
    return await call();
  } catch (e) {
    return failed(e);
  }
};
const asRead = <T,>(r: JobResult<T>, prev: T | undefined): QuotaAlertRead<T> => (r.ok ? { status: "ok", value: r.value } : { status: "error", code: r.code, message: r.message, value: prev });

// ---------- newer-than-shown ----------

let clock = 0;
/** A request's start (monotonic across hosts). */
const stamp = () => ++clock;
/** The start of what is shown: per host (mode) and per host \n profile (windows). */
const modeShown = new Map<string, number>();
const profileShown = new Map<string, number>();
/**
 * Per host, the era of its requests: a new one when the host's last consumer leaves (module off, capability gone, page
 * gone) or its connection is replaced. An answer from an earlier era is never shown or acted on — first reads and
 * writes included — and the next consumer gets a read of its own (review 7ba92a39).
 */
const eras = new Map<string, number>();
const eraOf = (hostId: string) => eras.get(hostId) ?? 0;

/** Show a mode answer: same era and started after the one shown. Whether it was shown. */
function applyMode(hostId: string, era: number, at: number, r: JobResult<QuotaAlertMode>): boolean {
  if (era !== eraOf(hostId) || at <= (modeShown.get(hostId) ?? 0)) return false;
  modeShown.set(hostId, at);
  useQuotaAlertsStore.setState((s) => ({ modes: { ...s.modes, [hostId]: asRead(r, s.modes[hostId]?.value) } }));
  return true;
}

function applyProfile(hostId: string, profile: string, era: number, at: number, r: JobResult<ProfileQuotaAlerts>): void {
  if (era !== eraOf(hostId)) return;
  const key = pkey(hostId, profile);
  if (at > (profileShown.get(key) ?? 0)) {
    profileShown.set(key, at);
    useQuotaAlertsStore.setState((s) => ({
      profiles: { ...s.profiles, [key]: asRead(r, s.profiles[key]?.value) },
      // A read started after a refusal: what it says now is what may be offered (an earlier one changes nothing).
      ...(r.ok ? { refused: refusedAfter(s.refused, `${key}\n`, at) } : {}),
    }));
  }
  // The host's mode came with it: shown only if no later mode read or write is.
  if (r.ok) applyMode(hostId, era, at, { ok: true, value: r.value.mode });
}

const withoutPrefix = <T,>(m: Record<string, T>, prefix: string): Record<string, T> =>
  Object.keys(m).some((k) => k.startsWith(prefix)) ? Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith(prefix))) : m;
/** The refusals under `prefix` that a read started at `at` does not lift (those made after it started). */
const refusedAfter = (m: Store["refused"], prefix: string, at: number): Store["refused"] =>
  Object.entries(m).some(([k, v]) => k.startsWith(prefix) && v.at < at) ? Object.fromEntries(Object.entries(m).filter(([k, v]) => !(k.startsWith(prefix) && v.at < at))) : m;

/** Everything in flight for the host becomes stale (its connection replaced, or nothing of it in use any more). */
function staleHost(hostId: string): void {
  eras.set(hostId, eraOf(hostId) + 1);
}

// ---------- coalesced reads ----------

const inflight = new Map<string, { again: boolean; done: Promise<void> }>();
/**
 * One read of `key` at a time (the key names the host's era, so a stale read is never joined). Asked again while one is
 * out: `fresh` (it must start after now: a push, a write) runs one more after it, starting later so newer; otherwise (a
 * first showing) it joins the one out. Each round runs only while `wanted()` (still in use, same era).
 */
function coalesce(key: string, once: () => Promise<void>, wanted: () => boolean, fresh = true): Promise<void> {
  const out = inflight.get(key);
  if (out) {
    if (fresh) out.again = true;
    return out.done;
  }
  // Nothing wants it: no read, and nothing left behind for a later one to join (review 052da657).
  if (!wanted()) return Promise.resolve();
  // Registered before it runs, so its cleanup (which may run before the first await) finds and removes it.
  const entry = { again: false, done: Promise.resolve() };
  inflight.set(key, entry);
  entry.done = (async () => {
    try {
      do {
        entry.again = false;
        if (!wanted()) break;
        await once();
      } while (entry.again);
    } finally {
      if (inflight.get(key) === entry) inflight.delete(key);
    }
  })();
  return entry.done;
}

/** Read a host's mode again (coalesced; an answer older than what is shown is dropped). `fresh` false: a read out will do. */
export function loadQuotaAlertMode(hostId: string, fresh = true): Promise<void> {
  if (!useQuotaAlertsStore.getState().modes[hostId]) useQuotaAlertsStore.setState((s) => ({ modes: { ...s.modes, [hostId]: { status: "loading" } } }));
  const era = eraOf(hostId);
  return coalesce(`mode\n${hostId}\n${era}`, async () => {
    const at = stamp();
    applyMode(hostId, era, at, await run(() => hostApi(hostId).quotaAlertMode()));
  }, () => era === eraOf(hostId), fresh);
}

/** Read a Profile's windows again while it is in use (coalesced; older than shown is dropped). Its mode also updates the host's. */
export function loadProfileQuotaAlerts(hostId: string, profile: string): Promise<void> {
  const key = pkey(hostId, profile);
  if (!useQuotaAlertsStore.getState().profiles[key]) useQuotaAlertsStore.setState((s) => ({ profiles: { ...s.profiles, [key]: { status: "loading" } } }));
  const era = eraOf(hostId);
  return coalesce(`profile\n${key}\n${era}`, async () => {
    const at = stamp();
    applyProfile(hostId, profile, era, at, await run(() => hostApi(hostId).profileQuotaAlerts(profile)));
  }, () => era === eraOf(hostId) && inUse(hostId).includes(profile));
}

/** Read the host's mode and a Profile's windows again (the 重新读取 after a read failed). */
export function reloadQuotaAlerts(hostId: string, profile: string): Promise<void> {
  return Promise.all([loadQuotaAlertMode(hostId), loadProfileQuotaAlerts(hostId, profile)]).then(() => {});
}

// ---------- consumers in use ----------

/** host → (profile, or "" for the mode alone) → consumers. */
const consumers = new Map<string, Map<string, number>>();
const inUse = (hostId: string) => [...(consumers.get(hostId)?.keys() ?? [])].filter((p) => p !== "");

/** A consumer in use: what quota pushes read again. The release ends it; the host's last makes its requests stale. */
function retain(hostId: string, profile: string): () => void {
  const of = consumers.get(hostId) ?? consumers.set(hostId, new Map()).get(hostId)!;
  of.set(profile, (of.get(profile) ?? 0) + 1);
  watch();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (of.get(profile) ?? 1) - 1;
    if (n > 0) of.set(profile, n);
    else of.delete(profile);
    if (of.size === 0 && consumers.get(hostId) === of) {
      consumers.delete(hostId);
      staleHost(hostId);
    }
    if (consumers.size === 0) unwatchAll();
  };
}

/** Every Profile in use on the host, again (a shared pool, a new reading, a mode change, after a write). */
function reloadProfiles(hostId: string): Promise<void> {
  return Promise.all(inUse(hostId).map((p) => loadProfileQuotaAlerts(hostId, p))).then(() => {});
}

let unwatch: (() => void) | null = null;
function watch(): void {
  if (unwatch || typeof bridge.on !== "function") return;
  unwatch = bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (envelope?.cutex?.method === QUOTA_UPDATED_EVENT) void reloadProfiles(hostId);
  });
}
function unwatchAll(): void {
  unwatch?.();
  unwatch = null;
}

// A host's connection replaced or the host removed: what was read of it goes, and late answers are dropped.
onHostReset((hostId) => {
  staleHost(hostId);
  useQuotaAlertsStore.setState((s) => ({
    modes: Object.fromEntries(Object.entries(s.modes).filter(([id]) => id !== hostId)),
    profiles: Object.fromEntries(Object.entries(s.profiles).filter(([key]) => hostOf(key) !== hostId)),
    refused: withoutPrefix(s.refused, `${hostId}\n`),
  }));
});

// ---------- writes ----------

/**
 * What a refusal's read again came to, for the owner's words: `read` — a current read (same era, started after the
 * refusal) is shown; `unread` — that read failed (its code); `notRead` — none arrived (the page or module gone, the page
 * reopened or the host reconnected meanwhile, or still reading): then only what was refused and why.
 */
export type QuotaAlertReread = { kind: "read" } | { kind: "unread"; code: string } | { kind: "notRead" };

function rereadOf(hostId: string, era: number, at: number, profile?: string): QuotaAlertReread {
  if (era !== eraOf(hostId)) return { kind: "notRead" };
  const s = useQuotaAlertsStore.getState();
  const key = profile === undefined ? null : pkey(hostId, profile);
  if (((key === null ? modeShown.get(hostId) : profileShown.get(key)) ?? 0) <= at) return { kind: "notRead" };
  const read = key === null ? s.modes[hostId] : s.profiles[key];
  return read?.status === "ok" ? { kind: "read" } : read?.status === "error" ? { kind: "unread", code: read.code } : { kind: "notRead" };
}

/**
 * Change the host-wide mode. A real change clears every 本周期提醒 on the host: the Profiles in use are read again.
 * `quota_alert_mode_changed`: the mode is read again while in use; `reread` says what that came to.
 */
export async function setQuotaAlertMode(hostId: string, mode: QuotaAlertKnownMode): Promise<JobResult<QuotaAlertMode> & { reread?: QuotaAlertReread }> {
  const era = eraOf(hostId);
  const at = stamp();
  const r = await run(() => hostApi(hostId).setQuotaAlertMode(mode));
  // The answer's moment: only a mode read started after it counts as a refusal's read again.
  const since = stamp();
  const shown = r.ok && applyMode(hostId, era, at, r);
  // Not shown (a read taken meanwhile, perhaps before the host committed it; or the page left and came back), or refused:
  // while the mode is in use, read the host's final mode (writes in a row share that read).
  if (!shown && consumers.has(hostId)) await loadQuotaAlertMode(hostId);
  await reloadProfiles(hostId);
  return r.ok ? r : { ...r, reread: rereadOf(hostId, era, since) };
}

/** Refused here before writing: the shown state is not current (a read failed, the cycle just refused), or no cycle to name. */
export const QUOTA_ALERT_NOT_CURRENT = "quota_alert_not_current";

/**
 * Turn 本周期提醒 on / off for the cycle last read (its resetAt goes with the write, so a late click never arms the next
 * cycle). Only from a current read: while the mode or this Profile could not be read, nothing is written. A success is
 * shown if nothing newer is, then every Profile in use on the host (its own included) is read again;
 * `quota_alert_cycle_changed` / `quota_alert_mode_changed` read the state (and the mode) again — the owner decides anew
 * (no retry); `reread` says what that read came to. A refused cycle is not offered again until a current read arrives.
 */
export async function setQuotaAlertArmed(hostId: string, profile: string, windowId: string, armed: boolean): Promise<JobResult<ProfileQuotaAlerts> & { reread?: QuotaAlertReread }> {
  const s = useQuotaAlertsStore.getState();
  const read = s.profiles[pkey(hostId, profile)];
  const window = read?.value?.windows.find((w) => w.id === windowId);
  if (!window) return { ok: false, code: "not_loaded", message: "not_loaded" };
  const busy = wkey(hostId, profile, windowId);
  if (read?.status !== "ok" || s.modes[hostId]?.status !== "ok" || window.resetAt === null || s.refused[busy]?.resetAt === window.resetAt) return { ok: false, code: QUOTA_ALERT_NOT_CURRENT, message: QUOTA_ALERT_NOT_CURRENT };
  const resetAt = window.resetAt;
  useQuotaAlertsStore.setState((st) => ({ busy: { ...st.busy, [busy]: true } }));
  try {
    const era = eraOf(hostId);
    const at = stamp();
    const r = await run(() => hostApi(hostId).setProfileQuotaAlert(profile, { windowId, resetAt, armed }));
    // The refusal's moment: only reads started after it count as its read again or lift the refused cycle.
    const since = stamp();
    if (r.ok) applyProfile(hostId, profile, era, at, r);
    else if (r.code === QUOTA_ALERT_CYCLE_CHANGED) useQuotaAlertsStore.setState((st) => ({ refused: { ...st.refused, [busy]: { resetAt, at: since } } }));
    else if (r.code === QUOTA_ALERT_MODE_CHANGED && consumers.has(hostId)) await loadQuotaAlertMode(hostId);
    // Only what is still in use is read again (nothing once the page or module is gone).
    await reloadProfiles(hostId);
    if (r.ok) return r;
    // What the read again came to: the Profile's for a changed cycle, the mode's for a changed mode.
    return { ...r, reread: rereadOf(hostId, era, since, r.code === QUOTA_ALERT_MODE_CHANGED ? undefined : profile) };
  } finally {
    useQuotaAlertsStore.setState((st) => {
      const next = { ...st.busy };
      delete next[busy];
      return { busy: next };
    });
  }
}

/** Whether a refusal is one the contract names (the owner reads it in words, not only as a code). */
export const isQuotaAlertConflict = (code: string): boolean => code === QUOTA_ALERT_CYCLE_CHANGED || code === QUOTA_ALERT_MODE_CHANGED;

// ---------- hooks ----------

/** The host's mode, read when first shown and while in use. `on` false: nothing is read or retained. */
export function useQuotaAlertMode(hostId: string, on = true): QuotaAlertRead<QuotaAlertMode> | undefined {
  useEffect(() => {
    if (!on) return;
    const release = retain(hostId, "");
    void loadQuotaAlertMode(hostId, false);
    return release;
  }, [hostId, on]);
  return useQuotaAlertsStore((s) => s.modes[hostId]);
}

/**
 * A Profile's windows, read when first shown, while in use on quota pushes, and whenever `reading` changes (the quota
 * reading beside it: a manual refresh or a new cycle may bring a reset time without a push). `on` false: nothing.
 */
export function useProfileQuotaAlerts(hostId: string, profile: string, on = true, reading = ""): QuotaAlertRead<ProfileQuotaAlerts> | undefined {
  useEffect(() => {
    if (!on) return;
    return retain(hostId, profile);
  }, [hostId, profile, on]);
  useEffect(() => {
    if (on) void loadProfileQuotaAlerts(hostId, profile);
  }, [hostId, profile, on, reading]);
  return useQuotaAlertsStore((s) => s.profiles[pkey(hostId, profile)]);
}

/** Whether this window's cycle shown now is the one the host just refused (wait for a current read). */
export const useQuotaAlertRefused = (hostId: string, profile: string, windowId: string, resetAt: number | null | undefined): boolean =>
  useQuotaAlertsStore((s) => resetAt != null && s.refused[wkey(hostId, profile, windowId)]?.resetAt === resetAt);

export const useQuotaAlertBusy = (hostId: string, profile: string, windowId: string): boolean => useQuotaAlertsStore((s) => !!s.busy[wkey(hostId, profile, windowId)]);

/** Module quota-alerts (its section sets the mode; off: none of 额度提醒 shows). On by default. */
export const QUOTA_ALERTS_MODULE = "quota-alerts";

/**
 * Whether the target host offers 额度提醒, is connected, and module quota-alerts is on (lib/moduleSwitch: the started
 * host's switch, its default before then, so a core row never needs the module host). A reconnect reads again.
 */
function useQuotaAlertsOffered(): boolean {
  const hostId = useTargetHostId();
  const offered = useTargetFeatures().has(QUOTA_ALERT_MODE_FEATURE);
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const on = useModuleSwitch(QUOTA_ALERTS_MODULE, true);
  return offered && connected && on;
}

/**
 * Load the target host's mode and this Profile's windows for all its 本周期提醒 (a usage card, a Profile's 额度), and keep
 * them in use while shown. `reading`: the quota reading beside it (its change reads the windows again).
 */
export function useQuotaAlertsFor(profile: string | null, reading = ""): void {
  const hostId = useTargetHostId();
  const on = useQuotaAlertsOffered();
  useQuotaAlertMode(hostId, on);
  useProfileQuotaAlerts(hostId, profile ?? "", on && !!profile, reading);
}

/** Whether 本周期提醒 shows on the target host now (offered, connected, module on, mode 手动开启（本周期）). */
export function useQuotaAlertArmsShown(): boolean {
  const hostId = useTargetHostId();
  const on = useQuotaAlertsOffered();
  const mode = useQuotaAlertsStore((s) => s.modes[hostId]?.value);
  return on && mode === "thisCycle";
}
