// Profile card quota with a same-account reading from another host (display only, owner 2026-11-06;
// per window and cycle-checked by the 2026-12-16 claude-peer-quota contract).
// When this host cannot show a window, the card may show another host's fresh reading of the same account
// (lib/profileAccountLinks accountLinkIdentity), labelled with that host and its age, next to this host's own
// failure reason. Nothing here writes a store: the store's `quotas` (auto-pick, quota wall, composer and every
// other decision) keep this host's data only.
// Claude subscriptions (`5h` / `7d` windows) are matched window by window: a peer's window counts only when it is
// fresh (read without error, not stale, observed at most 15 minutes ago and not in the future, before its reset)
// and in the same cycle as this host's (same `resetAt` while this host's cycle runs; otherwise provably the current
// one). Duplicate or conflicting windows stay unknown. Other profiles keep the whole-card fallback, fresh readings only.
import { useEffect, useRef, useState } from "react";
import type { ProfileItem, QuotaGauge } from "../../../shared/ipc";
import { PROFILE_QUOTA_CACHE_ONLY_FEATURE, claudeTokenProblem, claudeTokenRaw, quotaLastErrorCode, type ProfileQuotaDetail } from "../../../shared/claudeAccounts";
import { featuresOf, useApp } from "../store";
import { useProfileAccountLinks } from "./profileAccountLinks";
import { gaugeErrors, latestObservedAt, nextQuotaReset, quotaGaugeNow, quotaUsable } from "./quota";
import { quotaReadKey, readProfileQuota, useQuotaReads, type QuotaRead } from "./quotaReads";
import { loadHostQuota, useHostQuotas, useHostsQuotas } from "./targetHost";

/** Why this host's own reading is not shown. */
export type LocalQuotaReason =
  | { kind: "expiredLogin" }
  | { kind: "loginRequired" }
  | { kind: "error"; text: string; code?: string }
  | { kind: "stale"; observedAt: number | null }
  | { kind: "pastReset" }
  /** This host read other windows but not these (borrowed from a peer). */
  | { kind: "missing"; windows: string[] }
  | { kind: "none" };

/** This host's Claude login problem as cutex reports it (the card shows it on its front, peer reading or not). */
export type ClaudeLoginProblem = "required" | "expired";

export interface PeerQuotaReading { hostId: string; hostName: string; gauges: readonly QuotaGauge[] | undefined }

/** This host's reading as the card sees it: `failed` = the read failed before any answer (so it may fall back). */
export interface LocalQuotaInput { gauges: readonly QuotaGauge[] | undefined; failed?: boolean; claude?: boolean }

/** Where a borrowed gauge came from. */
export interface PeerSource { hostId: string; hostName: string; observedAt: number }

/** One 「来自 Remote · 3 分钟前」 line: `windows` lists the borrowed windows when not every shown window is borrowed. */
export interface PeerLine extends PeerSource { windows: string[] | null }

export interface CardQuotaView {
  /** Gauges to draw (past-reset ones already unknown); undefined while this host has not answered. */
  gauges: QuotaGauge[] | undefined;
  /** Borrowed gauges by shown gauge id. */
  borrowed: Readonly<Record<string, PeerSource>>;
  /** The borrowed readings, one line per host. */
  peers: PeerLine[];
  /** This host's reason, shown beside a peer reading (or a failed read) so the peer's numbers never hide it. */
  localReason: LocalQuotaReason | null;
  /** When the view changes by itself (a shown window resets, a borrowed one expires), unix ms. */
  changesAt: number | null;
}

/** A peer window counts for this long after it was observed (and never past its reset). */
export const PEER_QUOTA_TTL_S = 15 * 60;
/** Clock difference tolerated before an observation counts as "in the future". */
const FUTURE_SKEW_S = 60;
/** Two `resetAt` of one cycle may differ by this much. */
const RESET_TOLERANCE_S = 60;
/** Claude subscription windows matched across hosts (by `windowLabel`), with their length. */
const STANDARD_WINDOWS: Readonly<Record<string, number>> = { "5h": 5 * 3600, "7d": 7 * 86_400 };
const WINDOW_ORDER = Object.keys(STANDARD_WINDOWS);

/** The failure cutex reports beside the gauges (`nativeQuota`: a login problem, the last read error with its code). */
export function quotaDetailReason(detail: ProfileQuotaDetail | null | undefined): LocalQuotaReason | null {
  const meta = detail?.nativeQuota;
  if (!meta) return null;
  // The access token (shared claudeTokenProblem: the code, or the text of hosts before r337; an observed expiry).
  const token = claudeTokenProblem(meta);
  if (token === "expired") return { kind: "expiredLogin" };
  if (token === "missing") return { kind: "loginRequired" };
  const code = quotaLastErrorCode(meta);
  const text = typeof meta.lastError === "string" && meta.lastError ? meta.lastError : null;
  // An unknown code is shown as it is.
  if (code) return { kind: "error", text: text ? `${text} (${code})` : code, code };
  return text ? { kind: "error", text } : null;
}

/** This host's Claude login problem: the access token is missing (`claude_quota_login_required`) or the login expired. */
export function claudeLoginProblem(detail: ProfileQuotaDetail | null | undefined): ClaudeLoginProblem | null {
  const reason = quotaDetailReason(detail);
  return reason?.kind === "loginRequired" ? "required" : reason?.kind === "expiredLogin" ? "expired" : null;
}

export function localQuotaReason(local: readonly QuotaGauge[] | undefined, now: number, detail: LocalQuotaReason | null): LocalQuotaReason {
  if (detail) return detail;
  const errors = gaugeErrors([...(local ?? [])]);
  if (errors.length) return { kind: "error", text: errors.join("; ") };
  if (!local?.length) return { kind: "none" };
  if (local.every((g) => g.stale)) return { kind: "stale", observedAt: latestObservedAt([...local]) };
  return local.some((g) => quotaGaugeNow(g, now) !== g) ? { kind: "pastReset" } : { kind: "stale", observedAt: latestObservedAt([...local]) };
}

function standardWindow(g: QuotaGauge): string | null {
  return g.kind === "window" && g.windowLabel && Object.hasOwn(STANDARD_WINDOWS, g.windowLabel) ? g.windowLabel : null;
}

/** Standard windows of a reading, one gauge each; a window listed twice is a conflict. */
function windowsOf(gauges: readonly QuotaGauge[]): Map<string, QuotaGauge | "conflict"> {
  const out = new Map<string, QuotaGauge | "conflict">();
  for (const g of gauges) {
    const w = standardWindow(g);
    if (w) out.set(w, out.has(w) ? "conflict" : g);
  }
  return out;
}

/** This host's window reads as current. */
function localWindowUsable(g: QuotaGauge, nowMs: number): boolean {
  return !g.error && !g.stale && typeof g.remainingPercent === "number" && quotaGaugeNow(g, nowMs) === g;
}

/** Until when (unix s) a peer's window counts as a current reading; null when it does not now. */
export function peerWindowValidUntil(g: QuotaGauge, nowS: number): number | null {
  if (g.kind !== "window" || g.error || g.stale !== false) return null;
  if (typeof g.remainingPercent !== "number" || !Number.isFinite(g.remainingPercent)) return null;
  if (typeof g.observedAt !== "number" || !Number.isFinite(g.observedAt) || g.observedAt > nowS + FUTURE_SKEW_S) return null;
  if (typeof g.resetAt !== "number" || !Number.isFinite(g.resetAt) || g.resetAt <= nowS) return null;
  const until = Math.min(g.observedAt + PEER_QUOTA_TTL_S, g.resetAt);
  return nowS < until ? until : null;
}

/** The peer window is in this host's cycle (or, this host's being over or unknown, provably the current one). */
function sameCycle(peer: QuotaGauge, local: QuotaGauge | undefined, window: string, nowS: number): boolean {
  const reset = peer.resetAt!;
  const observed = peer.observedAt!;
  if (local && typeof local.resetAt === "number" && local.resetAt > nowS) return Math.abs(reset - local.resetAt) <= RESET_TOLERANCE_S;
  if (observed < reset - STANDARD_WINDOWS[window]!) return false;
  return !(local && typeof local.resetAt === "number" && observed <= local.resetAt);
}

interface Borrow { gauge: QuotaGauge; source: PeerSource; until: number }

/** The newest fresh same-cycle peer window, or null (none, or peers disagree on the cycle). */
function borrowWindow(window: string, local: QuotaGauge | undefined, peers: readonly PeerQuotaReading[], nowS: number): Borrow | null {
  const candidates: Borrow[] = [];
  for (const p of peers) {
    const g = p.gauges && windowsOf(p.gauges).get(window);
    if (!g || g === "conflict") continue;
    const until = peerWindowValidUntil(g, nowS);
    if (until === null || !sameCycle(g, local, window, nowS)) continue;
    candidates.push({ gauge: g, source: { hostId: p.hostId, hostName: p.hostName, observedAt: g.observedAt! }, until });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.source.observedAt - a.source.observedAt);
  const best = candidates[0]!;
  return candidates.every((c) => Math.abs(c.gauge.resetAt! - best.gauge.resetAt!) <= RESET_TOLERANCE_S) ? best : null;
}

function earliest(...times: (number | null)[]): number | null {
  const known = times.filter((t): t is number => t !== null);
  return known.length ? Math.min(...known) : null;
}

/** Claude subscription: this host's windows wherever usable, else a fresh same-cycle peer window. */
function claudeCard(local: readonly QuotaGauge[], peers: readonly PeerQuotaReading[], nowMs: number): { gauges: QuotaGauge[]; borrows: Map<string, Borrow> } {
  const nowS = nowMs / 1000;
  const own = windowsOf(local);
  const borrows = new Map<string, Borrow>();
  const gauges: QuotaGauge[] = [];
  for (const g of local) {
    const w = standardWindow(g);
    const mine = w ? own.get(w) : undefined;
    const borrow = w && mine !== "conflict" && !localWindowUsable(g, nowMs) ? borrowWindow(w, g, peers, nowS) : null;
    if (!borrow) {
      gauges.push(quotaGaugeNow(g, nowMs));
      continue;
    }
    gauges.push({ ...borrow.gauge, id: g.id });
    borrows.set(g.id, borrow);
  }
  for (const w of WINDOW_ORDER) {
    if (own.has(w)) continue;
    const borrow = borrowWindow(w, undefined, peers, nowS);
    if (!borrow) continue;
    const id = `peer-${w}`;
    gauges.push({ ...borrow.gauge, id });
    borrows.set(id, borrow);
  }
  return { gauges, borrows };
}

/** Other profiles: this host's reading when usable, else the newest usable and fresh peer reading as a whole. */
function wholeCard(local: readonly QuotaGauge[], peers: readonly PeerQuotaReading[], nowMs: number): { gauges: QuotaGauge[]; borrows: Map<string, Borrow> } {
  const nowS = nowMs / 1000;
  const shown = (gauges: readonly QuotaGauge[]) => gauges.map((g) => quotaGaugeNow(g, nowMs));
  if (quotaUsable(local, nowMs)) return { gauges: shown(local), borrows: new Map() };
  let best: { p: PeerQuotaReading; gauges: readonly QuotaGauge[]; observedAt: number; until: number } | null = null;
  for (const p of peers) {
    if (!p.gauges || !quotaUsable(p.gauges, nowMs)) continue;
    const times = p.gauges.map((g) => g.observedAt);
    if (times.some((t) => typeof t !== "number" || t > nowS + FUTURE_SKEW_S)) continue;
    const oldest = Math.min(...(times as number[]));
    const until = oldest + PEER_QUOTA_TTL_S;
    if (until <= nowS) continue;
    const observedAt = Math.max(...(times as number[]));
    if (!best || observedAt > best.observedAt) best = { p, gauges: p.gauges, observedAt, until };
  }
  if (!best) return { gauges: shown(local), borrows: new Map() };
  const source = { hostId: best.p.hostId, hostName: best.p.hostName, observedAt: best.observedAt };
  const gauges = shown(best.gauges);
  return { gauges, borrows: new Map(gauges.map((g) => [g.id, { gauge: g, source, until: best.until }])) };
}

/** Per window (Claude) or per card (others): this host's reading wherever usable, else a fresh peer reading. */
export function cardQuota(local: LocalQuotaInput, peers: readonly PeerQuotaReading[], nowMs: number, detail: LocalQuotaReason | null = null): CardQuotaView {
  const failed = local.gauges === undefined && local.failed === true;
  if (local.gauges === undefined && !failed) return { gauges: undefined, borrowed: {}, peers: [], localReason: null, changesAt: null };
  const own = local.gauges ?? [];
  const { gauges, borrows } = local.claude ? claudeCard(own, peers, nowMs) : wholeCard(own, peers, nowMs);
  const borrowed: Record<string, PeerSource> = {};
  const lines = new Map<string, PeerLine>();
  for (const [id, b] of borrows) {
    borrowed[id] = b.source;
    const line = lines.get(b.source.hostId);
    const window = gauges.find((g) => g.id === id)?.windowLabel ?? id;
    if (!line) lines.set(b.source.hostId, { ...b.source, windows: [window] });
    else line.windows!.push(window), (line.observedAt = Math.min(line.observedAt, b.source.observedAt));
  }
  const peerLines = [...lines.values()].map((l) => ({ ...l, windows: l.windows!.length === gauges.length ? null : l.windows }));
  const localReason = borrows.size || failed ? (detail ?? ownReason(own, borrows, local.claude === true, nowMs)) : null;
  const all = [...own, ...peers.flatMap((p) => p.gauges ?? [])];
  const changesAt = earliest(nextQuotaReset(all, nowMs), ...[...borrows.values()].map((b) => b.until * 1000));
  return { gauges, borrowed, peers: peerLines, localReason, changesAt };
}

/** This host's reason for the windows it lacks: those it read but cannot show, else the ones it never read. */
function ownReason(own: readonly QuotaGauge[], borrows: ReadonlyMap<string, Borrow>, claude: boolean, nowMs: number): LocalQuotaReason {
  if (!claude || !own.length) return localQuotaReason(own, nowMs, null);
  const replaced = own.filter((g) => borrows.has(g.id));
  if (replaced.length) return localQuotaReason(replaced, nowMs, null);
  return { kind: "missing", windows: [...borrows.values()].map((b) => b.gauge.windowLabel ?? b.gauge.label) };
}

/** Age of a reading for the peer label: "<1m", "5m", "2h", "3d"; "" when unknown. */
export function quotaAge(observedAt: number | null, now: number): string {
  if (!observedAt) return "";
  const mins = Math.max(0, Math.floor((now - observedAt * 1000) / 60_000));
  return mins < 1 ? "<1m" : mins < 60 ? `${mins}m` : mins < 1440 ? `${Math.floor(mins / 60)}h` : `${Math.floor(mins / 1440)}d`;
}

const HOUR_MS = 3_600_000;

/** A shown Claude window this host cannot show as current (or no reading at all). */
function localIncomplete(gauges: readonly QuotaGauge[] | undefined, claude: boolean, nowMs: number): boolean {
  if (!gauges) return true;
  if (!claude) return !quotaUsable(gauges, nowMs);
  const own = windowsOf(gauges);
  return WINDOW_ORDER.some((w) => {
    const g = own.get(w);
    return !g || g === "conflict" || !localWindowUsable(g, nowMs);
  });
}

/** The newer of the store's gauges and the card's own read (either may be missing). */
function newerLocal(store: QuotaGauge[] | undefined, read: QuotaRead | undefined): readonly QuotaGauge[] | undefined {
  const mine = read?.detail?.gauges;
  if (!mine) return store;
  if (!store) return mine;
  return (latestObservedAt([...mine]) ?? 0) > (latestObservedAt(store) ?? 0) ? mine : store;
}

export interface CardQuota extends CardQuotaView {
  /** This host's Claude login problem (shown on the card's front). */
  login: ClaudeLoginProblem | null;
  /** cutex's code / words for `login` (the hint's tooltip). */
  loginRaw: string;
  /** 重试: reads this host and the peers' snapshots again (offered while this host's read failed or a peer reading is shown). */
  retry: (() => void) | null;
}

/** The card's quota for a profile of `hostId`, re-evaluated when a shown window resets or a borrowed one expires. */
export function useCardQuota(hostId: string, item: ProfileItem): CardQuota {
  const claude = item.cliKind === "claude";
  const storeLocal = useHostQuotas(hostId)[item.name];
  const { peers: links } = useProfileAccountLinks(hostId, item);
  const reads = useQuotaReads();
  const peerHosts = [...new Set(links.map((p) => p.hostId))];
  const legacy = useHostsQuotas(peerHosts);
  // Per peer host: `cacheOnly` advertised, and the connection epoch (a reconnect re-reads).
  const hostKey = useApp((s) => peerHosts.map((id) => `${id}\t${featuresOf(s, id).has(PROFILE_QUOTA_CACHE_ONLY_FEATURE) ? 1 : 0}\t${s.hosts?.hosts.find((h) => h.id === id)?.conn?.epoch ?? ""}`).join("\n"));
  const [tick, setTick] = useState(0);
  const legacyLoaded = useRef(new Set<string>());
  const epochs = useRef(new Map<string, string>());
  const nowMs = Date.now();

  const localRead = reads[quotaReadKey(hostId, item.name)];
  const local = newerLocal(storeLocal, localRead);
  const failed = local === undefined && localRead?.status === "failed";
  const incomplete = localIncomplete(local, claude, nowMs);
  const peerReadings: PeerQuotaReading[] = links.map((p) => {
    const read = reads[quotaReadKey(p.hostId, p.profile.name)];
    const cached = read?.detail && !read.detail.cacheUnsupported ? read.detail.gauges : undefined;
    // An offline peer keeps its last reading here; the freshness checks decide whether it is still shown.
    return { hostId: p.hostId, hostName: p.hostName, gauges: cached ?? legacy[p.hostId]?.[p.profile.name] };
  });

  // This host's own read (gauges with cutex's reason, one GET) while some window is not current.
  const needLocal = incomplete && (claude || links.length > 0);
  useEffect(() => {
    if (needLocal) void readProfileQuota(hostId, item.name);
  }, [needLocal, hostId, item.name, tick]);

  // Peer readings only while this host cannot show every window: the daemon's snapshot where the host offers it
  // (re-read on reconnect; rate limited otherwise), else the older full read once per peer while mounted.
  const peerKey = incomplete ? JSON.stringify(links.filter((p) => p.connected).map((p) => [p.hostId, p.profile.name])) : "[]";
  useEffect(() => {
    for (const [peerHost, profile] of JSON.parse(peerKey) as [string, string][]) {
      if (cacheOnlyOf(hostKey, peerHost)) {
        const key = quotaReadKey(peerHost, profile);
        const epoch = hostKey.split("\n").find((l) => l.startsWith(`${peerHost}\t`))?.split("\t")[2] ?? "";
        const reconnected = epochs.current.has(key) && epochs.current.get(key) !== epoch;
        epochs.current.set(key, epoch);
        void readProfileQuota(peerHost, profile, { cacheOnly: true, force: reconnected });
        continue;
      }
      const key = `${peerHost}\n${profile}`;
      if (legacyLoaded.current.has(key)) continue;
      legacyLoaded.current.add(key);
      void loadHostQuota(peerHost, profile).catch(() => {});
    }
  }, [peerKey, hostKey, tick]);

  const reason = localRead?.status === "failed" && !localRead.detail ? { kind: "error" as const, text: localRead.error ?? "" } : quotaDetailReason(localRead?.detail);
  const view = cardQuota({ gauges: local, failed, claude }, peerReadings, nowMs, reason);
  const login = claude ? claudeLoginProblem(localRead?.detail) : null;
  const aging = view.peers.length > 0;
  // Wake when the view changes by itself and, while a peer's age is shown, every minute.
  useEffect(() => {
    const at = Date.now();
    if (view.changesAt === null && !aging) return;
    const wait = Math.min(view.changesAt === null ? Infinity : view.changesAt - at + 250, aging ? 60_000 : Infinity, HOUR_MS);
    const timer = setTimeout(() => setTick((n) => n + 1), Math.max(250, wait));
    return () => clearTimeout(timer);
  }, [view.changesAt, aging, nowMs]);
  const retry = () => {
    void readProfileQuota(hostId, item.name, { force: true });
    for (const p of links) if (p.connected && cacheOnlyOf(hostKey, p.hostId)) void readProfileQuota(p.hostId, p.profile.name, { cacheOnly: true, force: true });
  };
  return { ...view, login, loginRaw: login ? claudeTokenRaw(localRead?.detail?.nativeQuota) : "", retry: failed || view.peers.length ? retry : null };
}

function cacheOnlyOf(hostKey: string, hostId: string): boolean {
  return hostKey.split("\n").some((l) => l.startsWith(`${hostId}\t1\t`));
}
