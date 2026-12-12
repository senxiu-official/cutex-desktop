// Words for the Gemini approval choice (lib/geminiAuthority): native mode names and "what runs now".
import { useI18n, type MessageKey } from "../i18n";
import { nativeModeKey, type GeminiApprovalState, type GeminiAuthority } from "./geminiAuthority";

/** A native mode's words: known ids translated, any other by agy's published name (its id only when agy gave none). */
export function useNativeModeLabel() {
  const { t } = useI18n();
  return (mode: string, names: Record<string, string>) => { const key = nativeModeKey(mode); return key ? t(key as MessageKey) : names[mode] ?? mode; };
}

/** What runs now, in words: 「Cutex 接管」 or 「agy 原生 · 自动」. */
export function useAuthorityNow() {
  const { t } = useI18n();
  const modeLabel = useNativeModeLabel();
  return (state: GeminiApprovalState, which: { authority: GeminiAuthority; nativeMode: string }) =>
    which.authority === "cutex" ? t("antigravity.authority.cutex") : `${t("antigravity.authority.native")} · ${modeLabel(which.nativeMode, state.nativeModeNames)}`;
}
