// Settings → 外观 → 运行中智能体 (UI pref `runningAgents`). Running agents that need nothing show as
// compact rows (★, owner 2026-10-12), full rows, or the old 运行中 avatar row. The default was
// "avatars" before, so a stored "avatars" from then switches once to "compact" (runningAgentsRev,
// like sidePreviewRev); a later explicit choice is kept.

export type RunningAgents = "compact" | "full" | "avatars";
export const RUNNING_AGENTS: readonly RunningAgents[] = ["compact", "full", "avatars"];
export const DEFAULT_RUNNING_AGENTS: RunningAgents = "compact";
export const RUNNING_AGENTS_REV = 1;

/**
 * Stored value → setting: missing or unknown is the default; a stored value is kept. A pre-rev-1 "avatars" cannot tell
 * the old default from a choice, so it stays (public-release defaults audit, 2026-12-21; until then it moved once).
 */
export function migrateRunningAgents(v: unknown, _rev: unknown): RunningAgents {
  if (!(RUNNING_AGENTS as readonly unknown[]).includes(v)) return DEFAULT_RUNNING_AGENTS;
  return v as RunningAgents;
}
