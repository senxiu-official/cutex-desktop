// UiPrefs.agentIconStyle (图标风格, lib/agentIconStyle): the saved choice, kept apart so lib/prefs has no cycle.
export type AgentIconStyle = "default" | "maid";
/** The saved choice: "auto" follows the terms (maid while they say maid). */
export type AgentIconStylePref = "auto" | AgentIconStyle;

export function migrateAgentIconStyle(v: unknown): AgentIconStylePref {
  return v === "default" || v === "maid" ? v : "auto";
}
