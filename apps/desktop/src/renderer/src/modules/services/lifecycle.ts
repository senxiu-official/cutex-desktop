// A service's lifecycle at a glance (owner 2026-12-06: many services ran forever unused, and the page did not say why
// some sleep and others do not). Pure: what kind of thing it is, what stops it, its state, when it was last used, and
// whether it is the 「一直运行且 30 天未用」 kind of waste. Built on the current GET /v2/services fields only; codes the
// app does not know stay visible with the raw code (lib/unknownCode).
import type { ServiceView } from "../../../../shared/ipc";
import type { MessageKey } from "../../i18n";
import { withCode } from "../../lib/unknownCode";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export const SERVICE_KINDS = ["static", "managed", "worker", "external", "integration"] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];
export const IDLE_PRESETS = ["1h", "24h", "7d", "forever"] as const;
export type IdlePreset = (typeof IDLE_PRESETS)[number];

// The words of each known value, as fixed keys (no key built from a host's value: test/unknownCodeKeys).
const KIND_WORDS: Record<ServiceKind, MessageKey> = { static: "services.kind.static", managed: "services.kind.managed", worker: "services.kind.worker", external: "services.kind.external", integration: "services.kind.integration" };
const KIND_HINTS: Record<ServiceKind, MessageKey> = { static: "services.kind.static.hint", managed: "services.kind.managed.hint", worker: "services.kind.worker.hint", external: "services.kind.external.hint", integration: "services.kind.integration.hint" };
export const PRESET_WORDS: Record<IdlePreset, MessageKey> = { "1h": "services.idleStop.1h", "24h": "services.idleStop.24h", "7d": "services.idleStop.7d", forever: "services.idleStop.forever" };
const TTL_WORDS: Record<number, MessageKey> = { 30: "services.idleTtl.30", 120: "services.idleTtl.120", 480: "services.idleTtl.480", 1440: "services.idleTtl.1440" };
const NA_HINTS: Record<"static" | "external" | "integration" | "unsupported" | "other", MessageKey> = { static: "services.policy.na.static", external: "services.policy.na.external", integration: "services.policy.na.integration", unsupported: "services.policy.na.unsupported", other: "services.policy.na.other" };
const isKind = (v: unknown): v is ServiceKind => (SERVICE_KINDS as readonly unknown[]).includes(v);
const isPreset = (v: unknown): v is IdlePreset => (IDLE_PRESETS as readonly unknown[]).includes(v);

/** 类型: a known kind, or null (an unknown runtime: shown with its code). */
export function serviceKind(s: Pick<ServiceView, "runtime">): ServiceKind | null {
  return isKind(s.runtime) ? s.runtime : null;
}

/** The kind's word (unknown: 「其他类型（container）」). */
export function kindWords(t: T, s: Pick<ServiceView, "runtime">): string {
  const kind = serviceKind(s);
  return kind ? t(KIND_WORDS[kind]) : withCode(t, t("services.kind.other"), s.runtime);
}

/** The kind's (i) text. */
export function kindHint(t: T, s: Pick<ServiceView, "runtime">): string {
  const kind = serviceKind(s);
  return t(kind ? KIND_HINTS[kind] : "services.kind.other.hint");
}

/**
 * 停止策略:
 * - `preset`: a persistent managed / worker service on a host with idle presets (1h / 24h / 7d / forever; an unknown
 *   preset keeps its code).
 * - `ttl`: an ephemeral one, reclaimed after `minutes` idle (null: kept until its agent is archived, or pinned).
 * - `none`: nothing stops it on a timer — static (no process), external (cutex does not run it), integration (follows
 *   its feature), or a host without idle presets.
 */
export type StopPolicy =
  | { kind: "preset"; preset: IdlePreset }
  | { kind: "presetUnknown"; code: unknown }
  | { kind: "ttl"; minutes: number | null; pinned: boolean }
  | { kind: "none"; why: "static" | "external" | "integration" | "unsupported" | "other" };

export function stopPolicy(s: Pick<ServiceView, "runtime" | "lifetime" | "idleStopPreset" | "effectiveIdleTtlMinutes" | "pinned">, idleSupported: boolean): StopPolicy {
  const kind = serviceKind(s);
  if (kind === "static" || kind === "external" || kind === "integration") return { kind: "none", why: kind };
  if (s.lifetime === "ephemeral") return { kind: "ttl", minutes: s.pinned ? null : (s.effectiveIdleTtlMinutes ?? null), pinned: !!s.pinned };
  if (!kind) return { kind: "none", why: "other" };
  if (!idleSupported) return { kind: "none", why: "unsupported" };
  // Older registrations without the field report forever (shared/ipc).
  const preset = s.idleStopPreset ?? "forever";
  return isPreset(preset) ? { kind: "preset", preset } : { kind: "presetUnknown", code: preset };
}

/** Minutes as the short words the TTL menu uses (30 / 120 / 480 / 1440), else 「90 分钟」-style. */
function ttlWords(t: T, minutes: number): string {
  const key = TTL_WORDS[minutes];
  return key ? t(key) : t("services.policy.minutes", { n: minutes });
}

export function policyWords(t: T, p: StopPolicy): string {
  switch (p.kind) {
    case "preset": return t(PRESET_WORDS[p.preset]);
    case "presetUnknown": return withCode(t, t("services.policy.other"), p.code);
    case "ttl": return p.pinned ? t("services.policy.pinned") : p.minutes === null ? t("services.policy.untilArchived") : t("services.policy.ttl", { time: ttlWords(t, p.minutes) });
    case "none": return t("services.policy.na");
  }
}

export function policyHint(t: T, p: StopPolicy, worker: boolean): string {
  switch (p.kind) {
    case "preset":
    case "presetUnknown": return t(worker ? "services.worker.idleStop.hint" : "services.idleStop.hint");
    case "ttl": return t("services.policy.ttl.hint");
    case "none": return t(NA_HINTS[p.why]);
  }
}

/**
 * 状态 (one word): the health, with 唤醒失败 above it when the last wake failed and it is not running. An unknown health
 * keeps its code.
 */
export type LifecycleState = "running" | "available" | "starting" | "sleeping" | "stopped" | "unreachable" | "crashLooped" | "restarting" | "wakeFailed" | "other";

export function lifecycleState(s: Pick<ServiceView, "runtime" | "health" | "idleWakeFailedAt">): LifecycleState {
  const running = s.health === "reachable" || s.health === "starting";
  if (s.idleWakeFailedAt && !running) return "wakeFailed";
  switch (s.health) {
    // A static page has no process: reachable means its files can be opened (owner 2026-12-06: not 「运行中」).
    case "reachable": return s.runtime === "static" ? "available" : "running";
    case "starting": return "starting";
    case "stoppedIdle": return "sleeping";
    case "stopped": return "stopped";
    case "crashLooped": return "crashLooped";
    // A worker has no probe: unreachable = waiting to restart (lib/serviceWorker).
    case "unreachable": return s.runtime === "worker" ? "restarting" : "unreachable";
    default: return "other";
  }
}

const STATE_WORDS: Record<Exclude<LifecycleState, "other">, MessageKey> = { running: "services.state.running", available: "services.state.available", starting: "services.state.starting", sleeping: "services.state.sleeping", stopped: "services.state.stopped", unreachable: "services.state.unreachable", crashLooped: "services.state.crashLooped", restarting: "services.state.restarting", wakeFailed: "services.state.wakeFailed" };

export function stateWords(t: T, s: Pick<ServiceView, "runtime" | "health" | "idleWakeFailedAt">): string {
  const state = lifecycleState(s);
  return state === "other" ? withCode(t, t("services.state.other"), s.health) : t(STATE_WORDS[state]);
}

/**
 * When a temporary service is reclaimed (stopped and unregistered): the sooner of the idle reclaim and the end of its
 * retention, with which one it is; null for a persistent one or when neither is set.
 */
export function reclaimAt(s: Pick<ServiceView, "lifetime" | "idleReclaimAt" | "expiresAt">): { at: string; why: "idle" | "expires" } | null {
  if (s.lifetime !== "ephemeral") return null;
  const idle = at(s.idleReclaimAt);
  const expires = at(s.expiresAt);
  if (Number.isFinite(idle) && (!Number.isFinite(expires) || idle <= expires)) return { at: s.idleReclaimAt!, why: "idle" };
  return Number.isFinite(expires) ? { at: s.expiresAt!, why: "expires" } : null;
}

/** When it stops next (a running service with an idle timer), else null. */
export function nextStopAt(s: Pick<ServiceView, "health" | "idleStopAt">): string | null {
  return (s.health === "reachable" || s.health === "starting") && s.idleStopAt ? s.idleStopAt : null;
}

const DAY = 86_400_000;
export const WASTE_DAYS = 30;

const at = (iso: string | null | undefined): number => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? ms : NaN;
};

/**
 * 「一直运行且 30 天未用」: running, nothing stops it on a timer (forever, or external / integration that cutex never
 * stops; not static: no process), and no visit through cutex for `days` — counted from its creation when it has never
 * had one, so a new service is not flagged. Direct-port visits are not counted (lastTrafficAt is cutex's proxy only).
 */
export function idleWaste(s: Pick<ServiceView, "runtime" | "lifetime" | "health" | "idleStopPreset" | "effectiveIdleTtlMinutes" | "pinned" | "lastTrafficAt" | "createdAt" | "archived">, now: number, idleSupported: boolean, days = WASTE_DAYS): boolean {
  if (s.archived || s.health !== "reachable") return false;
  const p = stopPolicy(s, idleSupported);
  const neverStops = (p.kind === "preset" && p.preset === "forever") || (p.kind === "none" && p.why !== "static") || (p.kind === "ttl" && p.minutes === null);
  if (!neverStops) return false;
  const last = at(s.lastTrafficAt);
  const since = Number.isFinite(last) ? last : at(s.createdAt);
  return Number.isFinite(since) && now - since >= days * DAY;
}

const HEALTH_WORDS: Record<string, MessageKey | undefined> = { reachable: "services.health.reachable", unreachable: "services.health.unreachable", starting: "services.health.starting", stopped: "services.health.stopped", stoppedIdle: "services.health.stoppedIdle", crashLooped: "services.health.crashLooped" };

/** The health word the cards and hovers use (lib/serviceWorker), with the raw code when the health is unknown. */
export function healthWords(t: T, s: Pick<ServiceView, "runtime" | "health">): string {
  if (s.runtime === "static" && s.health === "reachable") return t("services.state.available");
  if (s.runtime === "worker" && s.health === "unreachable") return t("services.worker.health.restarting");
  const key = Object.hasOwn(HEALTH_WORDS, s.health) ? HEALTH_WORDS[s.health] : undefined;
  return key ? t(key) : withCode(t, t("services.state.other"), s.health);
}
