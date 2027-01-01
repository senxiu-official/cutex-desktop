// cutex r331 (native model catalog status): a running agent whose Profile model catalog changed since it started
// keeps the old one until its runtime restarts. The conversation says so and offers 重启 (components/
// CatalogRestartNote); the Profile models page lists the running agents it applies to. Older cutex sends no
// `runtime.modelCatalog`: nothing shows. Only `restartRequired === true` counts (null = cutex could not tell).
import type { SessionResource } from "@cutex-desktop/protocol";
import type { SessionActionMethod } from "../../../shared/ipc";
import { runtimeOf } from "./agentList";

/**
 * The running agent's catalog row for its effective model changed since it started: a restart applies it. Native
 * (codex) agents only: cutex's idle-only restart covers them alone (peer-relay r331), so Claude / ACP agents show
 * nothing. `restartRequired` null (row in neither catalog, effective model unknown) shows nothing either.
 */
export function catalogRestartRequired(s: SessionResource | null | undefined): boolean {
  return !!s && s.runtime?.status === "online" && s.runtime.modelCatalog?.restartRequired === true && runtimeOf(s) === "codex";
}

/** Busy for a restart: a turn runs, or background work (subagents, shells) is still going. */
export function restartBlockedBusy(s: Pick<SessionResource, "runtime">): boolean {
  return !!s.runtime.activeTurnId || s.runtime.backgroundWork?.running === true;
}

/**
 * The Profile the restart starts with differs from the one the running catalog came from: cutex's online uses the
 * session's next-launch Profile (`effectiveNextLaunch.profile`, a name) and the catalog names the launched one by id.
 * Compared with the launched Profile's name where the resource has it; unknown = not different.
 */
export function restartChangesProfile(s: Pick<SessionResource, "effectiveNextLaunch" | "launchedProfile" | "runtime">): string | null {
  const next = s.effectiveNextLaunch?.profile ?? null;
  const catalog = s.runtime.modelCatalog?.profileId ?? null;
  if (!next || !catalog || next === catalog) return null;
  const launched = s.launchedProfile ?? null;
  return launched && launched !== next ? next : null;
}

/** The online agents of this Profile (by id) whose catalog needs a restart (Profile models page). */
export function agentsNeedingCatalogRestart(sessions: readonly SessionResource[], profileId: string): SessionResource[] {
  return sessions.filter((s) => catalogRestartRequired(s) && s.runtime.modelCatalog?.profileId === profileId);
}

type Act = (sessionId: string, method: SessionActionMethod, params: Record<string, unknown>, hostId?: string) => Promise<unknown>;

export type CatalogRestartOutcome = { kind: "restarted" } | { kind: "notIdle" } | { kind: "closing" } | { kind: "unexpected"; status: string };

const text = (v: unknown) => (typeof v === "string" ? v : null);

/**
 * The restart cutex offers for this (peer-relay r331): offline only when idle (`requireIdle`, fenced by the
 * generation shown), then online fenced by what offline answered. An agent already offline answers `offline` with the
 * same fields and goes straight online. `runtime_not_idle` (busy, idle probe failed or timed out, or a turn started
 * while waiting) keeps it running; `closing` never starts.
 */
export async function restartForCatalog(act: Act, sessionId: string, runtimeGeneration: number, hostId?: string): Promise<CatalogRestartOutcome> {
  let offline: unknown;
  try {
    offline = await act(sessionId, "cutex/runtime/offline", { expectedRuntimeGeneration: runtimeGeneration, requireIdle: true }, hostId);
  } catch (e) {
    if (/\bruntime_not_idle\b/.test(e instanceof Error ? e.message : String(e))) return { kind: "notIdle" };
    throw e;
  }
  const r = (offline ?? {}) as { status?: unknown; runtimeGeneration?: unknown; runtimeUpdatedAt?: unknown };
  const status = text(r.status) ?? "unknown";
  if (status === "closing") return { kind: "closing" };
  const updatedAt = text(r.runtimeUpdatedAt);
  if (status !== "offline" || !updatedAt || typeof r.runtimeGeneration !== "number") return { kind: "unexpected", status };
  await act(sessionId, "cutex/runtime/online", { expectedRuntimeGeneration: r.runtimeGeneration, expectedRuntimeUpdatedAt: updatedAt, openVisibleTerminal: false }, hostId);
  return { kind: "restarted" };
}
