// A model / effort switch the runtime defers to the next turn (r324 Claude runtime, SDK 0.2.190): changing both during a
// running turn returns `appliesOn: "nextTurn"` from thread/settings/update — the running turn keeps its pair, the next
// one uses the new pair. The desktop keeps showing the effective pair and records the pending one (TimelineState
// `pendingSettings`) until the next turn starts or thread/settings/updated reports it as effective. A host or runtime
// that returns nothing behaves as before (the change shows at once). Pure; non-component file.
import type { ThreadSettingsUpdateResult } from "../../../shared/ipc";

/** The model / effort a deferred switch will use; `turnId`: the turn that was running when it was asked (it keeps the old pair). */
export interface PendingSettings {
  model?: string | null;
  effort?: string | null;
  turnId: string | null;
}

type Settings = { model?: string | null; effort?: string | null } | null | undefined;

/** The runtime said the switch waits for the next turn. */
export const appliesNextTurn = (result: ThreadSettingsUpdateResult | void | null | undefined): boolean => !!result && result.appliesOn === "nextTurn";

/** The model / effort part of a thread/settings/update patch (null: neither). */
export function pairOf(patch: Record<string, unknown>): Omit<PendingSettings, "turnId"> | null {
  const out: Omit<PendingSettings, "turnId"> = {};
  if ("model" in patch) out.model = (patch.model as string | null | undefined) ?? null;
  if ("effort" in patch) out.effort = (patch.effort as string | null | undefined) ?? null;
  return "model" in out || "effort" in out ? out : null;
}

/** A deferred switch recorded over an earlier one (the newer choice wins per field). */
export function withPending(pending: PendingSettings | null | undefined, pair: Omit<PendingSettings, "turnId">, turnId: string | null): PendingSettings {
  return { ...(pending ?? {}), ...pair, turnId: pending?.turnId ?? turnId };
}

/** A switch that applied now replaces the pending choice of the same fields. */
export function withoutFields(pending: PendingSettings | null | undefined, pair: Omit<PendingSettings, "turnId"> | null): PendingSettings | null {
  if (!pending || !pair) return pending ?? null;
  const next: PendingSettings = { ...pending };
  if ("model" in pair) delete next.model;
  if ("effort" in pair) delete next.effort;
  return "model" in next || "effort" in next ? next : null;
}

/** thread/settings/updated: the pending pair is now the effective one (every pending field matches) — nothing pending. */
export function settledBy(pending: PendingSettings | null | undefined, settings: Settings): PendingSettings | null {
  if (!pending) return null;
  const same = (k: "model" | "effort") => !(k in pending) || (settings?.[k] ?? null) === (pending[k] ?? null);
  return same("model") && same("effort") ? null : pending;
}

/** A turn starts: one other than the turn the switch was asked in uses the new pair. Returns the settings to show and what stays pending. */
export function atTurnStart<S extends Settings>(pending: PendingSettings | null | undefined, settings: S, turnId: string): { settings: S; pending: PendingSettings | null } {
  if (!pending || pending.turnId === turnId) return { settings, pending: pending ?? null };
  const { turnId: _asked, ...pair } = pending;
  return { settings: { ...(settings ?? {}), ...pair } as S, pending: null };
}

/**
 * Claude adapter model status (gemini-runtime-study 8db6e726): `claude/model/status`, and `claude/runtime/statusChanged`
 * `params.modelObservation`. `requested*` = the saved choice, `effective*` = what the running child process uses (null
 * when offline), `appliesToNextTurn` = the saved pair is still pending. The source of truth where an adapter reports it
 * (also after the desktop reopens); the thread/settings/update result is only the immediate optimistic update.
 */
export interface ModelStatusPair {
  requestedModel?: unknown;
  requestedEffort?: unknown;
  effectiveModel?: unknown;
  effectiveEffort?: unknown;
  appliesToNextTurn?: unknown;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** The status says whether a pair is pending (an older adapter: it does not). */
export const statusTellsPending = (status: ModelStatusPair | null | undefined): status is ModelStatusPair & { appliesToNextTurn: boolean } =>
  !!status && typeof status.appliesToNextTurn === "boolean";

/** A live status settles the pending pair: false = none pending; true = the saved pair is pending; no field = unchanged. */
export function pendingFromStatus(status: ModelStatusPair | null | undefined, pending: PendingSettings | null | undefined, turnId: string | null): PendingSettings | null {
  if (!statusTellsPending(status)) return pending ?? null;
  if (!status.appliesToNextTurn) return null;
  return { model: str(status.requestedModel), effort: str(status.requestedEffort), turnId: pending?.turnId ?? turnId };
}

/**
 * What the composer shows: the pending pair (the optimistic record, else a status read on open that says one is
 * pending) and, where the status names it, the pair the running process uses — followed as reported, never guessed.
 */
export function shownPending(pending: PendingSettings | null | undefined, status: ModelStatusPair | null | undefined): { pending: Omit<PendingSettings, "turnId">; effective: { model: string | null; effort: string | null } | null } | null {
  const fromStatus = statusTellsPending(status) && status.appliesToNextTurn ? { model: str(status.requestedModel), effort: str(status.requestedEffort) } : null;
  const effective = statusTellsPending(status) && status.appliesToNextTurn ? { model: str(status.effectiveModel), effort: str(status.effectiveEffort) } : null;
  if (pending) {
    const { turnId: _asked, ...pair } = pending;
    return { pending: pair, effective };
  }
  return fromStatus ? { pending: fromStatus, effective } : null;
}
