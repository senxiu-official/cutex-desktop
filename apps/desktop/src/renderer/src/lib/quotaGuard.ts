// 额度守卫 (cutex `quota-guard`, shared/quotaGuard.ts): views cached per (host, agent), memory only. The agent page's
// 规则 › 额度守卫 loads its agent; a guard pause shown anywhere (tag, queue row, sidebar) loads the host's list once so
// it can say when the guard resumes. `cutex/quotaGuard/changed` on a host's feed replaces the cached view: no polling.
import { useEffect } from "react";
import { create } from "zustand";
import type { SessionResource } from "@cutex-desktop/protocol";
import { isQuotaGuardPause, QUOTA_GUARD_FEATURE, quotaGuardChangeOf, type QuotaGuardChange, type QuotaGuardView } from "../../../shared/quotaGuard";
import { MAINTENANCE_PAUSE_PREFIX, type AgentPause } from "../../../shared/agentPause";
import { bridge } from "../bridge";
import { translate, useI18n, type MessageKey } from "../i18n";
import { maintenanceRequestedLine } from "./agentPausePresentation";
import { useClock } from "./time";
import { continueClock } from "../../../shared/quotaContinue";
import { featuresOf, hostApi, sidebarOf, useApp } from "../store";
import { runtimeOf } from "./agentList";
import { knownOr } from "./unknownCode";
import { actionFailure, actionFailureText, safeActionCode } from "./actionFailure";

interface GuardCache {
  /** `${hostId}|${sessionId}` → view (absent = not loaded). */
  byKey: Record<string, QuotaGuardView>;
}

export const useQuotaGuardCache = create<GuardCache>(() => ({ byKey: {} }));

const keyOf = (hostId: string, sessionId: string) => `${hostId}|${sessionId}`;

/** Per-key write sequence: a read applies its answer only when nothing was written since it started. */
const seqs = new Map<string, number>();
const seqOf = (key: string) => seqs.get(key) ?? 0;

function put(hostId: string, view: QuotaGuardView): void {
  const key = keyOf(hostId, view.cutexSessionId);
  seqs.set(key, seqOf(key) + 1);
  useQuotaGuardCache.setState((s) => ({ byKey: { ...s.byKey, [key]: view } }));
}

let following = false;
function follow(): void {
  if (following || typeof bridge?.on !== "function") return;
  following = true;
  bridge.on("hostEvent", ({ hostId, envelope }) => {
    const change = quotaGuardChangeOf(envelope);
    if (change) put(hostId, change.quotaGuard);
  });
}

const inflight = new Map<string, Promise<void>>();

function read(key: string, hostId: string, sessionId: string | undefined): Promise<void> {
  follow();
  const running = inflight.get(key);
  if (running) return running;
  const started = new Map<string, number>();
  const run = (async () => {
    try {
      const keys = sessionId ? [keyOf(hostId, sessionId)] : Object.keys(useQuotaGuardCache.getState().byKey).filter((k) => k.startsWith(`${hostId}|`));
      for (const k of keys) started.set(k, seqOf(k));
      const views = await hostApi(hostId).quotaGuards(sessionId);
      for (const view of views ?? []) {
        const k = keyOf(hostId, view.cutexSessionId);
        if (seqOf(k) === (started.get(k) ?? 0)) put(hostId, view);
      }
    } catch {
      // Keep the last views.
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, run);
  return run;
}

/** One agent's guard (`GET /v2/quota-guard?sessionId=`, defaults filled in by cutex). */
export function loadQuotaGuard(hostId: string, sessionId: string): Promise<void> {
  return read(keyOf(hostId, sessionId), hostId, sessionId);
}

/** Every guard of the host (enabled or tripped agents), once per host until a change event arrives. */
const hostRead = new Set<string>();
export function loadHostQuotaGuards(hostId: string): Promise<void> {
  if (hostRead.has(hostId)) return Promise.resolve();
  hostRead.add(hostId);
  return read(`${hostId}|*`, hostId, undefined);
}

/** The host runs a cutex with the quota guard and the agent is a Claude agent. */
export function quotaGuardApplies(hostId: string, session: Pick<SessionResource, "runtime" | "effectiveNextLaunch" | "native"> | null | undefined): boolean {
  return !!session && runtimeOf(session as SessionResource) === "claude" && featuresOf(useApp.getState(), hostId).has(QUOTA_GUARD_FEATURE);
}

/** The agent's view for its 规则 page, loaded while mounted (null: does not apply / not loaded yet). */
export function useQuotaGuard(hostId: string, sessionId: string, applies: boolean): QuotaGuardView | null {
  const view = useQuotaGuardCache((s) => (applies ? (s.byKey[keyOf(hostId, sessionId)] ?? null) : null));
  useEffect(() => {
    if (applies) void loadQuotaGuard(hostId, sessionId);
  }, [applies, hostId, sessionId]);
  return view;
}

/**
 * The guard's trip behind a guard pause (its resume time for the pause words); null for any other pause, a host
 * without the capability or before the host's guards are read. Reads the host's guards once when first needed.
 */
export function useQuotaGuardTrip(hostId: string | null | undefined, pause: AgentPause | null) {
  const guarded = !!hostId && isQuotaGuardPause(pause);
  const has = useApp((s) => guarded && featuresOf(s, hostId).has(QUOTA_GUARD_FEATURE));
  const trip = useQuotaGuardCache((s) => (has && pause ? s.byKey[keyOf(hostId!, pause.cutexSessionId)]?.trip ?? null : null));
  useEffect(() => {
    if (has && hostId) void loadHostQuotaGuards(hostId);
  }, [has, hostId]);
  return guarded ? { trip: trip && trip.pauseId === pause?.pauseId ? trip : null } : null;
}

/**
 * A maintenance pause stacked under the agent's current pause (cutex r359: a maintenance pause arriving while another
 * pause holds the agent becomes a separate layer, `pauseReasons` `{kind:"maintenance"}` with its own pauseId).
 */
export function maintenanceLayerOf(resource: unknown, pause: AgentPause | null): { pauseId: string; requestedAt?: string } | null {
  if (!pause) return null;
  const list = resource && typeof resource === "object" ? (resource as { pauseReasons?: unknown }).pauseReasons : undefined;
  if (!Array.isArray(list)) return null;
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const v = r as { kind?: unknown; pauseId?: unknown; requestedAt?: unknown };
    if (v.kind === "maintenance" && typeof v.pauseId === "string" && v.pauseId.startsWith(MAINTENANCE_PAUSE_PREFIX) && v.pauseId !== pause.pauseId) {
      return { pauseId: v.pauseId, ...(typeof v.requestedAt === "string" ? { requestedAt: v.requestedAt } : {}) };
    }
  }
  return null;
}

/** Agents whose account cutex refused (`quota_guard_unsupported`: the account has no 5-hour window). */
export const useQuotaGuardUnsupported = create<{ keys: Record<string, true> }>(() => ({ keys: {} }));
export const quotaGuardUnsupportedKey = keyOf;

/**
 * The words of a guard pause (null for any other pause): `lines` for hovers (「额度守卫暂停，将于 … 恢复」, then the
 * maintenance pause under it, if any), `section` for the queue card row and `resumeHint` for its 继续 (what resuming
 * does: the guard stays out of this window; a maintenance pause under it stays).
 */
export function useQuotaGuardPauseWords(hostId: string | null | undefined, pause: AgentPause | null): { lines: string[]; section: string; resumeHint: string } | null {
  const { t, locale } = useI18n();
  const guard = useQuotaGuardTrip(hostId, pause);
  const now = useClock(!!guard);
  const resource = useApp((s) => (guard && hostId && pause ? sidebarOf(s, hostId)?.active?.find((r) => r.cutexSessionId === pause.cutexSessionId) : undefined));
  if (!guard || !pause) return null;
  const at = guard.trip?.resumeAt ?? null;
  const time = at ? guardClock(at, now, locale) : "";
  const layer = maintenanceLayerOf(resource, pause);
  const lines = [time ? t("quotaGuard.pause.line", { time }) : t("quotaGuard.pause.lineUnknown")];
  if (layer) lines.push(maintenanceRequestedLine(layer.requestedAt, t, locale, now));
  return {
    lines,
    section: time ? t("quotaGuard.pause.section", { time }) : t("quotaGuard.pause.sectionUnknown"),
    resumeHint: [t("quotaGuard.pause.resumeHint"), layer ? t("quotaGuard.pause.maintenanceKept") : ""].filter(Boolean).join("\n"),
  };
}

/** Set / clear / resume now; a refusal is shown as an error note. Returns whether it was applied. */
export async function changeQuotaGuard(hostId: string, sessionId: string, change: QuotaGuardChange): Promise<boolean> {
  follow();
  try {
    const result = await hostApi(hostId).changeQuotaGuard(sessionId, change);
    if (result.ok) {
      put(hostId, result.view);
      return true;
    }
    if (result.error.code === "quota_guard_unsupported") {
      useQuotaGuardUnsupported.setState((s) => ({ keys: { ...s.keys, [keyOf(hostId, sessionId)]: true } }));
      // The fresh view says why (API key, a plan without a 5-hour window).
      void loadQuotaGuard(hostId, sessionId);
    }
    const failure = actionFailure(result.error.code);
    const text = failure.kind === "uncertain" ? translate("quotaGuard.uncertain")
      : translate(failure.kind === "refused" ? "quotaGuard.refused" : "quotaGuard.failed", { error: actionFailureText(translate, failure) });
    useApp.getState().notify(text, "error", { hostId, sessionId });
  } catch {
    useApp.getState().notify(translate("quotaGuard.uncertain"), "error", { hostId, sessionId });
  }
  return false;
}

/** Tests: forget the cache and the host reads. */
export function resetQuotaGuardCache(): void {
  useQuotaGuardCache.setState({ byKey: {} });
  useQuotaGuardUnsupported.setState({ keys: {} });
  seqs.clear();
  inflight.clear();
  hostRead.clear();
}

/**
 * HH:MM, with 明天 / tomorrow or the date when it is not today (shared/quotaContinue continueClock). English carries
 * its preposition so "resets {time}" reads "resets at 14:30" / "resets tomorrow at 14:30" / "resets on 12-31 at 14:30".
 */
export function guardClock(at: string | null | undefined, now: number, locale: string): string {
  if (!at) return "";
  const clock = continueClock(at, now, locale.startsWith("zh") ? "zh-CN" : locale);
  if (!clock || !locale.startsWith("en")) return clock;
  const [day, time] = clock.includes(" ") ? clock.split(" ") : [null, clock];
  return day === "tomorrow" ? `tomorrow at ${time}` : day ? `on ${day} at ${time}` : `at ${time}`;
}

/**
 * Why the guard does not apply. Older replies without a reason used the API-key restriction.
 */
export function unsupportedText(reason: string | null, t: (key: MessageKey, vars?: Record<string, string | number>) => string): string {
  if (reason === "no_five_hour_window") return t("quotaGuard.unsupportedNoWindow");
  if (reason === null || reason === "api_key") return t("quotaGuard.unsupported");
  const code = safeActionCode(reason);
  return code ? t("quotaGuard.unsupportedOther", { code }) : t("quotaGuard.unsupportedUnknown");
}

/** Why keepalives stopped, in words (an unknown code stays visible: 「其他原因（code）」). */
export function keepaliveOffText(code: string, t: (key: MessageKey, vars?: Record<string, string | number>) => string): string {
  if (code.startsWith("failed")) return t("quotaGuard.keepaliveOff.failed", { reason: code.replace(/^failed:?\s*/, "") || "?" });
  return knownOr(t, "quotaGuard.keepaliveOff", code, "quotaGuard.keepaliveOff.other");
}
