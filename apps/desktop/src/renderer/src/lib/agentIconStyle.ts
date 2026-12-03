// 图标风格 (owner 2026-11-28/29, .claude/previews/maid-icons): an easter egg. The row (通用 → 术语) and the maid
// icons exist only while some term the owner set — any role, any language, full or sidebar form — says maid
// (maid / 女仆 / 女僕 / メイド, any case). While it does, the icons follow the words (UiPrefs.agentIconStyle
// "auto" = maid) unless the owner picked a style; once no term says it, the row hides and the icons are the
// default ones again, the saved choice kept for the next time a term matches.
import { useTermOverrides, type TermOverrides } from "./terms";
import { useUiPrefs } from "./prefs";
import type { AgentIconStyle, AgentIconStylePref } from "./agentIconStylePref";

export type { AgentIconStyle, AgentIconStylePref };
export const AGENT_ICON_STYLES: readonly AgentIconStyle[] = ["default", "maid"];

const MAID_WORD = /maid|女仆|女僕|メイド/i;

/** Does any term the owner set (any language, singular / plural / sidebar label) say maid? */
export function termsMentionMaid(overrides: TermOverrides): boolean {
  for (const byTerm of Object.values(overrides)) {
    for (const forms of Object.values(byTerm ?? {})) {
      if (forms && [forms.one, forms.many, forms.sidebar].some((v) => typeof v === "string" && MAID_WORD.test(v))) return true;
    }
  }
  return false;
}

/** The icons in use: the default ones unless the terms say maid; then the saved choice ("auto" = maid). */
export function effectiveAgentIconStyle(pref: AgentIconStylePref, overrides: TermOverrides): AgentIconStyle {
  if (!termsMentionMaid(overrides)) return "default";
  return pref === "auto" ? "maid" : pref;
}

export function useAgentIconStyle(): AgentIconStyle {
  return effectiveAgentIconStyle(useUiPrefs().agentIconStyle, useTermOverrides());
}

/** Whether 通用 → 术语 shows the 图标风格 row. */
export function useAgentIconStyleOffered(): boolean {
  return termsMentionMaid(useTermOverrides());
}
