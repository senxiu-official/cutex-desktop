// The Services overview (owner 2026-12-06, chosen design C + D + B): what each service costs at a glance. Pure: the
// status mark, the bucket a service counts in, the number strip and its filters, the 待处理 lanes, the purpose tag,
// idleBlockedReason and the sampled memory / CPU. Built on GET /v2/services; codes this version does not know stay
// visible with the raw code (lib/unknownCode, the words live in the components).
import type { ServiceView } from "../../../../shared/ipc";
import { serviceStatus, statusRank } from "../../lib/status";
import { idleWaste, lifecycleState, stopPolicy } from "./lifecycle";
import { compareOrganizedServices } from "./model";

/** A service with a process cutex runs (a web service or a background program). */
export const isProcess = (s: Pick<ServiceView, "runtime">) => s.runtime === "managed" || s.runtime === "worker";

export type Bucket = "running" | "idle" | "failed" | "static" | "external";

/**
 * Where a service counts: a process running (or starting / waiting to restart) uses resources; sleeping or stopped
 * does not; failed needs the owner; a static page has no process; external / integration are not cutex's to stop.
 * An unknown health on a process counts as failed (it is shown with its code); a static page that cannot be served
 * (its files missing) too.
 */
export function bucketOf(s: Pick<ServiceView, "runtime" | "health" | "idleWakeFailedAt">): Bucket {
  const state = lifecycleState(s);
  if (s.runtime === "static") return state === "available" ? "static" : "failed";
  if (!isProcess(s)) return "external";
  if (state === "crashLooped" || state === "wakeFailed" || state === "unreachable" || state === "other") return "failed";
  if (state === "sleeping" || state === "stopped") return "idle";
  return "running";
}

const BUCKET_RANK: Record<Bucket, number> = { failed: 0, running: 1, idle: 2, static: 3, external: 4 };

/** Rows in a group: failed first, then running, sleeping, static, external; the owner's order inside. */
export function compareOverview(a: ServiceView, b: ServiceView): number {
  return BUCKET_RANK[bucketOf(a)] - BUCKET_RANK[bucketOf(b)] || compareOrganizedServices(a, b) || statusRank(serviceStatus(a)) - statusRank(serviceStatus(b));
}

/** The kind filter of 管理服务: 网页服务 / 后台应用 / 静态页 / 外部 (external, integrations and kinds this desktop does not know). */
export const KIND_GROUPS = ["web", "worker", "static", "external"] as const;
export type KindGroup = (typeof KIND_GROUPS)[number];
export const kindGroupOf = (s: Pick<ServiceView, "runtime">): KindGroup =>
  s.runtime === "managed" ? "web" : s.runtime === "worker" ? "worker" : s.runtime === "static" ? "static" : "external";

/** The kind icon (ui-icons meaning) of a service: one per kind; `container` when a host reports it, else a question mark. */
export function kindIconOf(s: Pick<ServiceView, "runtime">) {
  switch (s.runtime) {
    case "managed": return "serviceWeb" as const;
    case "worker": return "serviceWorker" as const;
    case "static": return "serviceStatic" as const;
    case "external": return "serviceExternal" as const;
    case "integration": return "serviceIntegration" as const;
    default: return (s.runtime as string) === "container" ? "serviceContainer" as const : "serviceOther" as const;
  }
}

export type MarkTone = "ok" | "idle" | "warn" | "danger" | "quiet";
export type Mark = { glyph: "dot" | "page" | "link"; tone: MarkTone };

/**
 * The status mark: a dot only for a process (green running, grey sleeping / stopped, amber starting / waking / waiting
 * to restart or an unknown state, red failed); a static page a quiet page glyph, red when its files are missing; an
 * external service a link glyph, amber when it does not answer.
 */
export function markOf(s: Pick<ServiceView, "runtime" | "health" | "idleWakeFailedAt">): Mark {
  const state = lifecycleState(s);
  if (s.runtime === "static") return { glyph: "page", tone: state === "available" ? "quiet" : "danger" };
  if (!isProcess(s)) return { glyph: "link", tone: state === "running" || state === "available" || state === "starting" ? "quiet" : "warn" };
  if (state === "running") return { glyph: "dot", tone: "ok" };
  if (state === "starting" || state === "restarting" || state === "other") return { glyph: "dot", tone: "warn" };
  if (state === "crashLooped" || state === "wakeFailed" || state === "unreachable") return { glyph: "dot", tone: "danger" };
  return { glyph: "dot", tone: "idle" };
}

type PolicyFields = Pick<ServiceView, "runtime" | "lifetime" | "idleStopPreset" | "effectiveIdleTtlMinutes" | "pinned">;

/** 永久: a process nothing stops on a timer (forever, or a temporary one kept until its agent is archived). */
export function neverStops(s: PolicyFields, idleOn: boolean): boolean {
  if (!isProcess(s)) return false;
  const p = stopPolicy(s, idleOn);
  return (p.kind === "preset" && p.preset === "forever") || (p.kind === "ttl" && p.minutes === null);
}

/**
 * 永久且闲置: a web service running forever with no visit through cutex for 30 days (lifecycle idleWaste). A
 * background program has no visits to count and external services use no resources here, so neither qualifies.
 */
export function isWaste(s: ServiceView, now: number, idleOn: boolean): boolean {
  return s.runtime === "managed" && idleWaste(s, now, idleOn);
}

/** idleBlockedReason (cutex service-management-use-renewal): the code, or null when nothing defers timed sleep. */
export function blockedReason(s: Pick<ServiceView, "idleBlockedReason">): string | null {
  const code = s.idleBlockedReason;
  return typeof code === "string" && code.trim() ? code.trim() : null;
}
export const KNOWN_BLOCKED = ["usage_ledger_unreadable"] as const;

/**
 * The host's sampled memory / CPU of a running managed process (cutex readnow 8b5b82e6): rssBytes is the whole process
 * tree's resident memory, cpuPercent 100 = one logical core (it can exceed 100); each optional, omitted when unknown,
 * refreshed about every 12 s. Older than USAGE_STALE_MS it is shown dimmed. Feature-detected: absent fields = none.
 */
export interface ProcessUsage { rssBytes: number | null; cpuPercent: number | null; sampledAt: string | null; stale: boolean }
export const USAGE_STALE_MS = 60_000;
export function processUsage(s: Pick<ServiceView, "process">, now = Date.now()): ProcessUsage | null {
  const p = s.process;
  if (!p) return null;
  const rss = typeof p.rssBytes === "number" && Number.isFinite(p.rssBytes) && p.rssBytes >= 0 ? p.rssBytes : null;
  const cpu = typeof p.cpuPercent === "number" && Number.isFinite(p.cpuPercent) && p.cpuPercent >= 0 ? p.cpuPercent : null;
  if (rss === null && cpu === null) return null;
  const sampledAt = typeof p.sampledAt === "string" ? p.sampledAt : null;
  const at = sampledAt ? Date.parse(sampledAt) : NaN;
  return { rssBytes: rss, cpuPercent: cpu, sampledAt, stale: !Number.isFinite(at) || now - at > USAGE_STALE_MS };
}

/** 1.2 GiB / 340 MiB / 12 KiB (binary units, as the host samples them). */
export function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1)} GiB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MiB`;
  return `${Math.max(1, Math.round(n / 1024))} KiB`;
}

/** cpuPercent as shown: 「125%」 (100 = one logical core); `cores` 1.3 for the tooltip. */
export function cpuText(percent: number): { percent: string; cores: string } {
  return { percent: `${percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`, cores: (percent / 100).toFixed(percent >= 1000 ? 0 : 1) };
}

/** The purpose tag: foreground / background, an unknown value as its code, or null (none set; temporary). */
export function purposeOf(s: Pick<ServiceView, "lifetime" | "purpose">): string | null {
  if (s.lifetime !== "persistent") return null;
  const p = typeof s.purpose === "string" ? s.purpose.trim() : "";
  return p || null;
}

/** The number strip: each entry is also a filter. */
export const TILES = ["running", "forever", "waste", "failed", "static"] as const;
export type Tile = (typeof TILES)[number] | "triage";

export interface Ctx { now: number; idleOn(hostId: string): boolean }
export interface OverviewRow { hostId: string; key: string; item: ServiceView }

export function inTile(row: OverviewRow, tile: Tile | null, ctx: Ctx): boolean {
  const s = row.item;
  switch (tile) {
    case null: return true;
    case "running": return bucketOf(s) === "running";
    case "forever": return bucketOf(s) === "running" && neverStops(s, ctx.idleOn(row.hostId));
    case "waste": return isWaste(s, ctx.now, ctx.idleOn(row.hostId));
    case "failed": return bucketOf(s) === "failed";
    case "static": return s.runtime === "static";
    case "triage": return laneOf(row, ctx) !== null;
  }
}

/** memory: the sum of the known (fresh or stale) samples; memorySampled of memoryOf running managed processes report it. */
export type TileCounts = Record<(typeof TILES)[number] | "triage", number> & { memory: number | null; memorySampled: number; memoryOf: number };

/** Counts of the rows the other filters leave, and the summed memory of the processes that report it. */
export function tileCounts(rows: readonly OverviewRow[], ctx: Ctx): TileCounts {
  const out: TileCounts = { running: 0, forever: 0, waste: 0, failed: 0, static: 0, triage: 0, memory: null, memorySampled: 0, memoryOf: 0 };
  for (const row of rows) {
    for (const tile of TILES) if (inTile(row, tile, ctx)) out[tile]++;
    if (laneOf(row, ctx) && laneOf(row, ctx) !== "blocked") out.triage++;
    if (row.item.runtime !== "managed" || bucketOf(row.item) !== "running") continue;
    out.memoryOf++;
    const use = processUsage(row.item, ctx.now);
    if (use?.rssBytes != null) { out.memory = (out.memory ?? 0) + use.rssBytes; out.memorySampled++; }
  }
  return out;
}

/**
 * 待处理 lanes: always-on and unused for 30 days (a stop policy to choose), failed (log / restart / stop), a state this
 * version cannot read (its code), and auto-sleep paused (information; not counted as to-do).
 */
export type Lane = "waste" | "failed" | "unknown" | "blocked";
export const LANES: readonly Lane[] = ["waste", "failed", "unknown", "blocked"];
export function laneOf(row: OverviewRow, ctx: Ctx): Lane | null {
  const s = row.item;
  if (s.archived) return null;
  if (isWaste(s, ctx.now, ctx.idleOn(row.hostId))) return "waste";
  if (lifecycleState(s) === "other") return "unknown";
  if (bucketOf(s) === "failed") return "failed";
  if (blockedReason(s)) return "blocked";
  return null;
}

/** Selected rows split by what a batch action can do to them. */
export function batchTargets(rows: readonly OverviewRow[], policyEditable: (row: OverviewRow) => boolean, stoppable: (row: OverviewRow) => boolean) {
  return { policy: rows.filter(policyEditable), stop: rows.filter(stoppable) };
}

/** The one project (host + id) all `rows` belong to, or null when they span several or have none. */
export function oneProject(rows: readonly OverviewRow[]): { hostId: string; projectId: string } | null {
  const first = rows[0];
  if (!first?.item.projectId) return null;
  return rows.every((r) => r.hostId === first.hostId && r.item.projectId === first.item.projectId) ? { hostId: first.hostId, projectId: first.item.projectId } : null;
}

/**
 * Host marks on the services lists (owner 2026-12-07): only while the listed rows come from more than one host. Under
 * one host — the 当前 host, a scope of one, or 所有主机 with one host's rows left by the filters — a mark only takes the
 * name's room, so there is none, whatever the one-host marks setting says.
 */
export function listsManyHosts(rows: readonly { hostId: string }[]): boolean {
  const first = rows[0]?.hostId;
  return rows.some((r) => r.hostId !== first);
}
