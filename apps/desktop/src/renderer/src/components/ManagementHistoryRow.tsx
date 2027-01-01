import { Icon, ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { useConvHost } from "../lib/conversationScope";
import { useResolvedSessionId } from "../lib/delegationsView";
import { managementDisplayItem, managementResultText, type ManagementHistory } from "../lib/managementHistory";
import { useStepNames } from "../lib/stepNames";
import type { RawItem } from "../lib/timeline";
import { ultrafastReceiptText } from "../lib/ultrafastReceipt";
import { EntityMention } from "./EntityIcon";
import { PlainToolRow } from "./PlainToolRow";
import { SelectionActions } from "./SelectionActions";
import { UltrafastReceiptLine } from "./UltrafastReceipt";

export function ManagementHistoryRow({ item, history }: { item: RawItem; history: ManagementHistory }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const names = useStepNames();
  const target = history.target;
  const id = useResolvedSessionId(target?.startsWith("cutex.") ? target : null);
  const name = target ? names.agent(target) : history.pin?.title ?? null;
  const summary = managementResultText(history, t);
  const copy = [t(history.title), name, summary, history.ultrafast && ultrafastReceiptText(t, history.ultrafast)].filter(Boolean).join(" · ");
  const label = id && name ? <EntityMention plain entity={{ kind: "agent", id, name }} hostId={hostId}>{name}</EntityMention> : name;
  const kind = history.status === "approvalRequired" ? "approval" : history.status === "approvalDenied" ? "declined" : history.status === "refused" ? "failed" : null;
  const itemForDisplay = managementDisplayItem(item, history, copy);
  return <>
    <PlainToolRow item={itemForDisplay} presentation={{
      kind: history.kind,
      key: history.title,
      icon: history.kind === "memberRuntime" ? ICONS.runtime : history.kind === "ownerPin" ? ICONS.pin : ICONS.members,
      detail: [name, summary].filter(Boolean).join(" · "),
      detailNode: <>{label}{label && summary ? " · " : ""}{summary}</>,
      outcome: kind ? { kind, code: null, detail: null } : null,
      details: <div className="flex items-start gap-2 rounded-md bg-surface p-2 text-caption/[inherit] text-muted">
        <SelectionActions className="selectable min-w-0 flex-1">{copy}</SelectionActions>
        <button type="button" title={t("reply.copy")} aria-label={t("reply.copy")} onClick={() => void navigator.clipboard.writeText(copy).catch(() => {})}
          className="shrink-0 rounded p-1 hover:bg-hover hover:text-foreground"><Icon name="copy" /></button>
      </div>,
    }} />
    {history.ultrafast && <UltrafastReceiptLine receipt={history.ultrafast} />}
  </>;
}
