// A sub-agent's model and reasoning effort as shown on its card and its spawn row (owner 2026-12-12: no
// sub-agent showed either). Values come from lib/subagents `subAgentModel`.
import type { MessageKey } from "../i18n";
import { effortName } from "./effortDisplay";
import { modelLabel } from "./modelDisplay";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** 「gpt-5.4 · 中」, 「gpt-5.4」 or 「中」; null when neither is known. */
export function subAgentModelText(t: T, shown: { model: string | null; effort: string | null }): string | null {
  const parts = [shown.model ? modelLabel(shown.model, null) || shown.model : null, shown.effort ? effortName(t, shown.effort) : null].filter((x): x is string => !!x);
  return parts.length ? parts.join(" · ") : null;
}

/** The hover text: 「模型：gpt-5.4」「推理档位：中」 on separate lines. */
export function subAgentModelTip(t: T, shown: { model: string | null; effort: string | null }): string | undefined {
  const lines = [
    shown.model ? t("subagents.card.modelTip", { model: shown.model }) : null,
    shown.effort ? t("subagents.card.effortTip", { effort: effortName(t, shown.effort) }) : null,
  ].filter((x): x is string => !!x);
  return lines.length ? lines.join("\n") : undefined;
}
