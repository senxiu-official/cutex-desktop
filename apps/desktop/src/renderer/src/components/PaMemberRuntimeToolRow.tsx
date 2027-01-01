import { ICONS } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../i18n";
import { callWordsKey, fillToolPhrase } from "../lib/cutexToolRows";
import type { DirectorRuntimeHistory } from "../lib/paDirectorRuntimeHistory";
import { ToolPhrase } from "./ToolPhrase";
import { actionFailure, actionFailureText } from "../lib/actionFailure";
import type { PaMemberRuntimeHistory } from "../lib/paMemberRuntimeHistory";
import { useStepNames } from "../lib/stepNames";
import { runtimeOutcome } from "../lib/paRuntimeResult";
import type { RawItem } from "../lib/timeline";
import { PlainToolRow } from "./PlainToolRow";

export function PaMemberRuntimeToolRow({ item, history }: { item: RawItem; history: PaMemberRuntimeHistory | DirectorRuntimeHistory }) {
  const { t } = useI18n();
  const names = useStepNames();
  const { status, code } = history;
  const call = "call" in history ? history.call : null;
  const title = "title" in history ? history.title : callWordsKey(history.call) as MessageKey;
  const target = "target" in history ? history.target : null;
  const outcome = runtimeOutcome(history);
  const owner = status === "unknown" && history.resultKey;
  const failure = status === "unknown" || status === "refused"
    ? actionFailure(code, status === "unknown" ? "uncertain" : "refused") : null;
  const reason = owner ? (failure?.unknownCode ?? (failure && code ? actionFailureText(t, failure) : null))
    : call && status === "refused" && code === "invalid_model" ? t("taskrow.cutex.directorRuntime.invalidModel")
    : failure && (status === "refused" || failure.unknownCode) ? actionFailureText(t, failure) : null;
  const member = target ? names.agent(target) : null;
  const detail = [status === "completed" && history.resultKey ? t(history.resultKey) : reason, member].filter(Boolean).join(" · ");
  const safeItem: RawItem = {
    type: item.type,
    id: item.id,
    status: status === "running" ? item.status : status === "refused" ? "declined" : "completed",
    durationMs: item.durationMs,
  };
  return <PlainToolRow item={safeItem} presentation={{
    kind: call ? "paDirectorRuntime" : "paMemberRuntime",
    key: title,
    labelNode: call ? <ToolPhrase template={t(title)} targets={call} fit /> : undefined,
    detail,
    outcome: outcome && { ...outcome, code: null },
    uncertainLabel: history.resultKey,
    icon: ICONS.runtime,
    details: detail || (call ? fillToolPhrase(t(title), { project: call.project ? names.project(call.project) : "" }) : t(title)),
  }} />;
}
