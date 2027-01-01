// 账号 → Codex 子智能体 → 并行上限: how many native sub-agents one Codex agent may run at once, read from and written to
// the shared CODEX_HOME config.toml through cutex's codex config route (`config/read`, `config/batchWrite`).
//
// cute-codex (core/src/config/mod.rs, edit.rs `SetSubagentLimit`) counts the limit two ways:
// - multi-agent v1 (and models without a version): `[agents] max_concurrent_threads_per_session` (legacy name
//   `max_threads`) is the number of sub-agents; unset means 6.
// - multi-agent v2/v3: `features.multi_agent_v2.max_concurrent_threads_per_session` counts the lead too (sub-agents =
//   value − 1); unset, it is the `[agents]` value + 1, else 4 (3 sub-agents).
// So writing `[agents]` = N gives N sub-agents in both modes. Only an existing v2 key outranks it; that one is written
// N + 1 alongside, the way the runtime's own 「save as default」 does. The owner types the real number either way.
import type { ConfigEdit } from "@cutex-desktop/protocol/codex/v2";

export const SUBAGENT_LIMIT_KEY = "agents.max_concurrent_threads_per_session";
export const SUBAGENT_LIMIT_LEGACY_KEY = "agents.max_threads";
export const SUBAGENT_LIMIT_V2_KEY = "features.multi_agent_v2.max_concurrent_threads_per_session";
/** cute-codex's default for v1 (`DEFAULT_AGENT_MAX_THREADS`); v2 models default to 3. */
export const SUBAGENT_LIMIT_DEFAULT = 6;
export const SUBAGENT_LIMIT_V2_DEFAULT = 3;
/** At least one; the runtime has no upper bound, 32 keeps a typo from starting dozens of sessions. */
export const SUBAGENT_LIMIT_RANGE = [1, 32] as const;

export type SubagentLimit = {
  /** Sub-agents the owner set, as a real count; null = the runtime's default. */
  value: number | null;
  /** The config has the v2 key (it counts the lead): writes keep it in step. */
  v2Key: boolean;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** The limit in a `config/read` result's `config`. */
export function readSubagentLimit(config: unknown): SubagentLimit {
  const root = isObj(config) ? config : {};
  const agents = isObj(root.agents) ? root.agents : {};
  const features = isObj(root.features) ? root.features : {};
  const v2 = isObj(features.multi_agent_v2) ? count(features.multi_agent_v2.max_concurrent_threads_per_session) : null;
  const own = count(agents.max_concurrent_threads_per_session) ?? count(agents.max_threads);
  return { value: own ?? (v2 === null ? null : Math.max(0, v2 - 1)), v2Key: v2 !== null };
}

/** `config/batchWrite` edits that set the limit to `value` sub-agents (null: back to the default). */
export function subagentLimitEdits(current: SubagentLimit, value: number | null): ConfigEdit[] {
  const edits: ConfigEdit[] = [
    { keyPath: SUBAGENT_LIMIT_KEY, value, mergeStrategy: "replace" },
    // Both names in one table would not parse; the canonical one replaces it.
    { keyPath: SUBAGENT_LIMIT_LEGACY_KEY, value: null, mergeStrategy: "replace" },
  ];
  if (current.v2Key) edits.push({ keyPath: SUBAGENT_LIMIT_V2_KEY, value: value === null ? null : value + 1, mergeStrategy: "replace" });
  return edits;
}
