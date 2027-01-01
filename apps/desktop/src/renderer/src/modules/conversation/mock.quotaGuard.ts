// Browser-preview 额度守卫 (cutex quota-guard, shared/quotaGuard; components/QuotaGuardPanel): the host answers
// `GET/PUT/DELETE /v2/quota-guard` and `…/resume` like cutex after the 12-29 repair (keepalive on by default once the guard is on,
// placing / releasePending, setBy). Claude subscription agents get account `default`; others none (the panel hides).
// `?quotaguard` shows the five states at once on Claude agents:
//   AUTO_clippy — off; Akari — on, not triggered (set by cutex-desktop's Director Eva); Claude-Play — paused by the
//   guard; demo-velocity — overridden (the owner resumed); ui-widgets — paused, with a maintenance pause stacked under
//   it. The scene runs Claude-Play and ui-widgets as Claude subscription agents (the only other online Claude agents
//   are the 个人助理 Kai and Sora, whose input pause would muddle the pause words).
import type { MockCore } from "../../dev/mockTypes";
import type { DesktopApi } from "../../../../shared/ipc";
import {
  QUOTA_GUARD_CHANGED_EVENT, QUOTA_GUARD_DEFAULT_PERCENT, quotaGuardHolds,
  type QuotaGuardChange, type QuotaGuardResult, type QuotaGuardTrip, type QuotaGuardView,
} from "../../../../shared/quotaGuard";

const scene = typeof location !== "undefined" && new URLSearchParams(location.search).has("quotaguard");
const views = new Map<string, QuotaGuardView>();
const iso = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

type Resource = { cutexSessionId: string; runtime?: { backend?: string }; effectiveNextLaunch?: { source?: string } | null; agentPause?: { pauseId?: string } | null };
const resourceOf = (core: MockCore, id: string) => core.projectRecords().active.find((s) => s.cutexSessionId === id) as Resource | undefined;
const isClaude = (r: Resource | undefined) => r?.runtime?.backend === "claude_subscription" || r?.effectiveNextLaunch?.source === "claude_subscription";

function blank(core: MockCore, id: string): QuotaGuardView {
  const claude = isClaude(resourceOf(core, id));
  return {
    cutexSessionId: id, enabled: false, usedPercent: QUOTA_GUARD_DEFAULT_PERCENT, keepalive: true, stopSubagents: true,
    setBy: null, setBySession: null, setAt: null, note: null, accountId: claude ? "default" : null, supported: claude, unsupportedReason: claude ? null : "not_claude",
    window: { usedPercent: 41.2, resetAt: iso(185), observedAt: iso(-2), source: "runtime", current: true }, trip: null, last: null,
  };
}

function trip(state: QuotaGuardTrip["state"], resetIn: number): QuotaGuardTrip {
  const resetAt = iso(resetIn);
  return {
    state, pauseId: `quota-guard:mock-${Math.random().toString(36).slice(2, 10)}`, usedPercent: 98.4, threshold: 98,
    resetAt, trippedAt: iso(-25), resumeAt: state === "overridden" ? resetAt : iso(resetIn + 0.8), keepalives: 0, estimatedCacheReadTokens: 0,
    lastKeepaliveAt: null, cacheFreshAt: null, keepaliveOff: null, keepaliveFailures: 0, releasePending: null,
  };
}

function viewOf(core: MockCore, id: string): QuotaGuardView {
  const view = views.get(id) ?? blank(core, id);
  // Like cutex's reconcile: an owner resume (继续) of the guard pause overrides the guard until the window resets.
  const current = resourceOf(core, id)?.agentPause?.pauseId;
  if (view.trip && quotaGuardHolds(view.trip) && current !== view.trip.pauseId) {
    const next = { ...view, trip: { ...view.trip, state: "overridden" as const, resumeAt: view.trip.resetAt }, last: { at: iso(0), result: "overridden", reason: "ownerResume" } };
    views.set(id, next);
    return next;
  }
  return view;
}

function publish(core: MockCore, view: QuotaGuardView, reason: string) {
  views.set(view.cutexSessionId, view);
  core.emitHost(QUOTA_GUARD_CHANGED_EVENT, { cutexSessionId: view.cutexSessionId, reason, quotaGuard: structuredClone(view), hostId: "mock" });
}

function change(core: MockCore, id: string, request: QuotaGuardChange): QuotaGuardResult {
  const view = viewOf(core, id);
  if (!view.accountId || (!view.supported && request.action === "set")) return { ok: false, error: { code: "quota_guard_unsupported", message: "the quota guard does not apply to this account" } };
  const at = iso(0);
  if (request.action === "set") {
    const next = { ...view, ...request.patch, enabled: true, setBy: "owner", setBySession: null, setAt: at, last: { at, result: view.enabled ? "updated" : "enabled", reason: "owner" } };
    publish(core, next, view.enabled ? "updated" : "enabled");
    return { ok: true, view: structuredClone(next) };
  }
  const holds = quotaGuardHolds(view.trip);
  if (request.action === "resume" && !holds) return { ok: false, error: { code: "quota_guard_not_paused", message: "the quota guard has not paused this agent" } };
  if (holds) core.setAgentPause(id, null);
  const next: QuotaGuardView = request.action === "clear"
    ? { ...view, enabled: false, setBy: null, setBySession: null, setAt: null, trip: null, last: { at, result: "disabled", reason: "owner" } }
    : { ...view, trip: { ...view.trip!, state: "overridden", resumeAt: view.trip!.resetAt }, last: { at, result: "overridden", reason: "owner" } };
  publish(core, next, request.action === "clear" ? "disabled" : "overridden");
  return { ok: true, view: structuredClone(next) };
}

/** Pause `id` by the guard (and, with `maintenance`, stack a maintenance pause under it). */
function guardPause(core: MockCore, id: string, view: QuotaGuardView, maintenance: boolean) {
  const t = view.trip!;
  const pause = { cutexSessionId: id, phase: "paused" as const, requestedAt: t.trippedAt!, pausedAt: t.trippedAt!, by: "owner" as const, pauseId: t.pauseId, held: [] };
  const reasons: Record<string, unknown>[] = [{ kind: "agent", source: "quotaGuard", by: "owner", pauseId: t.pauseId, phase: "paused", cutexSessionId: id }];
  if (maintenance) reasons.push({ kind: "maintenance", source: "maintenance", pauseId: "maintenance:r361", requestedAt: iso(-6), maintenanceActive: true, cutexSessionId: id });
  core.setAgentPause(id, pause, reasons);
}

function start(core: MockCore) {
  if (!scene) return;
  const director = { setBy: "director", setBySession: "eva", setAt: iso(-90) };
  const owner = { setBy: "owner", setBySession: null, setAt: iso(-300) };
  const on = (id: string, extra: Partial<QuotaGuardView>) => {
    if (!resourceOf(core, id)) return null;
    const view = { ...blank(core, id), enabled: true, ...owner, ...extra };
    views.set(id, view);
    return view;
  };
  for (const id of ["claude-play", "widgets"]) {
    const r = resourceOf(core, id);
    if (r) r.runtime = { ...r.runtime, backend: "claude_subscription" };
  }
  on("auto-13", { enabled: false, setBy: null, setBySession: null, setAt: null });
  on("d-akari", { ...director, usedPercent: 96, window: { usedPercent: 61.5, resetAt: iso(185), observedAt: iso(-3), source: "usage", current: true } });
  const paused = on("claude-play", { trip: trip("paused", 133), window: { usedPercent: 98.4, resetAt: iso(133), observedAt: iso(-1), source: "runtime", current: true } });
  if (paused) guardPause(core, "claude-play", paused, false);
  on("demo-velo", { usedPercent: 97, trip: trip("overridden", 74), window: { usedPercent: 99.1, resetAt: iso(74), observedAt: iso(-4), source: "runtime", current: true },
    last: { at: iso(-12), result: "overridden", reason: "owner" } });
  const stacked = on("widgets", { trip: trip("paused", 52), window: { usedPercent: 98.9, resetAt: iso(52), observedAt: iso(-1), source: "runtime", current: true } });
  if (stacked) guardPause(core, "widgets", stacked, true);
  // A plan without a 5-hour window (Claude Ultra): 不适用 with the reason, the switch disabled.
  on("demo-review", { enabled: false, setBy: null, setBySession: null, setAt: null, supported: false, unsupportedReason: "no_five_hour_window", window: null });
}

export function quotaGuardMock(core: MockCore): Partial<DesktopApi> {
  return {
    quotaGuards: async (sessionId) => {
      if (core.legacy) return null;
      if (sessionId) return [structuredClone(viewOf(core, sessionId))];
      return [...views.keys()].map((id) => structuredClone(viewOf(core, id)));
    },
    changeQuotaGuard: async (sessionId, request) => change(core, sessionId, request),
  };
}

export const quotaGuardStart = start;
