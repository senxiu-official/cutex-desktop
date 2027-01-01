import { record, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import { SubagentIcon } from "../../components/AgentIcons";
import { PlainToolRow } from "../../components/PlainToolRow";
import { useI18n, type MessageKey } from "../../i18n";
import { actionFailureText, historyActionFailure } from "../../lib/actionFailure";
import { EXTERNAL_SUBAGENT_TITLES, externalSubagentHistoryItem, externalSubagentToolName } from "../../lib/externalSubagentTool";
import { taskRowOutcome } from "../../lib/taskRows";
import type { RawItem } from "../../lib/timeline";
import { isRunning } from "../../lib/workGroups";

const states: ReadonlyMap<string, MessageKey> = new Map([
  ["pending", "conversation.externalSubagent.pending"],
  ["queued", "conversation.externalSubagent.queued"],
  ["running", "conversation.externalSubagent.running"],
  ["cancelling", "conversation.externalSubagent.cancelling"],
  ["completed", "conversation.externalSubagent.completed"],
  ["failed", "conversation.externalSubagent.failed"],
  ["blocked", "conversation.externalSubagent.blocked"],
  ["cancelled", "conversation.externalSubagent.cancelled"],
  ["unknown", "conversation.externalSubagent.executionUnknown"],
  ["rejected", "conversation.externalSubagent.rejected"],
  ["expired", "conversation.externalSubagent.expired"],
]);

export function ExternalSubagentToolRow({ item }: { item: RawItem }) {
  const { t } = useI18n();
  const tool = externalSubagentToolName(item);
  const running = isRunning(item);
  const outcome = running ? null : taskRowOutcome(item);
  const feedback = historyActionFailure(item, outcome);
  const receipt = !running && !outcome ? toolResult(item) : null;
  const result = receipt?.ok === true ? record(receipt.result) : null;
  const state = tool !== "external_subagent_list" && typeof result?.state === "string" ? states.get(result.state) : undefined;
  const detail = feedback.reason ? actionFailureText(t, feedback)
    : running || outcome ? ""
      : tool === "external_subagent_list" && Array.isArray(result?.accounts) ? t("conversation.externalSubagent.count", { n: result.accounts.length })
        : t(state ?? "conversation.externalSubagent.receiptUnknown");
  const displayItem = externalSubagentHistoryItem(item);
  if (outcome) displayItem.status = feedback.status;
  return <PlainToolRow item={displayItem} presentation={{
    kind: "externalSubagent", key: tool ? EXTERNAL_SUBAGENT_TITLES[tool] : "conversation.externalSubagent.title", icon: SubagentIcon, detail,
    outcome: feedback.outcome,
    details: detail ? <p className="text-subtle">{detail}</p> : null,
  }} />;
}
