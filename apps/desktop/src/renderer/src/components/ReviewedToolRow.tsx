import { Fragment } from "react";
import { withCode } from "@cutex-desktop/cutex-client/toolRows";
import { Icon, ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { agentIndex } from "../lib/agentLook";
import { resolveAgentRefCached } from "../lib/agentLink";
import { actionFailure, actionFailureText } from "../lib/actionFailure";
import { useLiveApproval } from "../lib/liveApproval";
import type { ReviewedToolHistory } from "../lib/reviewedToolHistory";
import { resolveId } from "../lib/shortIds";
import { rowsOf } from "../lib/viewHost";
import { sidebarOf, useApp } from "../store";
import type { RawItem } from "../lib/timeline";
import { EntityMention } from "./EntityIcon";
import { PlainToolRow, type ToolSafetyBlock } from "./PlainToolRow";
import { SelectionActions } from "./SelectionActions";
import { UltrafastReceiptLine } from "./UltrafastReceipt";

export function ReviewedToolRow({ item, history, hostId, safetyBlock }: {
  item: RawItem; history: ReviewedToolHistory; hostId: string; safetyBlock?: ToolSafetyBlock;
}) {
  const { t } = useI18n();
  const { status, resultKey, title, code, approvalId } = history;
  const live = useLiveApproval(hostId, status === "approvalRequired" && approvalId ? { approvalId } : null);
  const settled = live && live !== "pending" ? live : null;
  const kind = status === "refused" ? "failed"
    : status === "approvalDenied" || settled === "denied" ? "declined"
    : status === "approvalRequired" && live === "pending" ? "approval"
    : status === "approvalRequired" && live === null ? "uncertain"
    : status === "unknown" && resultKey !== "r4tool.write.blocked" ? "uncertain" : null;
  const refused = kind === "failed" || kind === "declined";
  const key = settled === "approved" ? "taskrow.outcome.approved"
    : settled === "expired" ? "taskrow.outcome.expired" : settled === "decided" ? "taskrow.outcome.decided"
    : refused ? "tool.declined"
    : kind === "approval" ? "tool.approvalRequired"
    : resultKey ?? (kind === "uncertain" ? "taskrow.outcome.uncertain" : null);
  const words = !safetyBlock && key ? t(key) : "";
  const reason = !safetyBlock && code ? actionFailure(code, status === "unknown" ? "uncertain" : status === "refused" ? "refused" : "failed") : null;
  const explanation = reason && reason.reason !== key && code !== "response_uncertain" && code !== "outcome_unknown"
    ? actionFailureText(t, reason) : "";
  const result = !refused && reason?.unknownCode ? withCode(t, "unknownCode.with", words, reason.unknownCode)
    : [words, explanation].filter(Boolean).join(" · ");
  const sidebar = useApp(s => sidebarOf(s, hostId));
  const rows = rowsOf(sidebar);
  const ids = rows.map(row => row.cutexSessionId);
  const namedTarget = useApp(s => history.targetName
    ? resolveAgentRefCached(agentIndex(s, hostId), { name: history.targetName, hostId })?.session.cutexSessionId
    : null);
  const unresolvedName = !history.target && !namedTarget ? history.targetName : undefined;
  const targets = [history.target ?? namedTarget ?? unresolvedName, history.successor].flatMap(ref => {
    if (!ref) return [];
    if (ref === unresolvedName) return [{ ref, id: undefined, name: ref }];
    const id = resolveId(ref, ids);
    const row = rows.find(candidate => candidate.cutexSessionId === id);
    return [{ ref, id: row?.cutexSessionId, name: row?.displayName ?? ref }];
  });
  const notes = history.notes?.map(note => t(note.key, note.values)) ?? [];
  const facts = [targets.map(target => target.name).join(" → "), history.name];
  const textParts = [refused ? explanation : kind ? "" : result, ...notes].filter(Boolean);
  const detail = [...facts, ...textParts].filter(Boolean).join(" · ");
  const targetNode = targets.map(({ ref, id, name }, index) => <Fragment key={ref}>
    {index > 0 && " → "}
    {id || ref === unresolvedName
      ? <EntityMention plain hostId={hostId} entity={{ kind: "agent", id: id ?? "", name }}>{name}</EntityMention>
      : name}
  </Fragment>);
  const detailNode = [
    ...(targets.length ? [<Fragment key="targets">{targetNode}</Fragment>] : []),
    ...(history.name ? [<span key="name" data-task-name="">{history.name}</span>] : []),
    ...textParts,
  ].map((part, index) => <Fragment key={index}>{index > 0 && " · "}{part}</Fragment>);
  const historicalReview = status === "approvalRequired" && live === null ? t("approvals.tool.asked") : null;
  const copy = [t(title), ...(safetyBlock ? [t("tool.safetyBlocked")] : [...facts, result, historicalReview, ...notes])]
    .filter(Boolean).join(" · ");
  const safeItem: RawItem = { type: item.type, id: item.id,
    status: status === "running" ? item.status : kind === "failed" ? "declined" : "completed",
    durationMs: item.durationMs, aggregatedOutput: copy };
  return <><PlainToolRow item={safeItem} safetyBlock={safetyBlock} presentation={{
    kind: "reviewedTool",
    key: title,
    icon: ICONS.task,
    detail,
    detailNode,
    detailStyle: "prose",
    outcome: kind ? { kind, code: null, detail: null } : null,
    outcomeText: kind === "uncertain" ? result : undefined,
    details: <div className="flex items-start gap-2 rounded-md bg-surface p-2 text-muted">
      <SelectionActions className="selectable min-w-0 flex-1">{copy}</SelectionActions>
      <button type="button" aria-label={t("reply.copy")} title={t("reply.copy")} className="shrink-0 rounded p-1 hover:bg-hover hover:text-foreground"
        onClick={() => void navigator.clipboard.writeText(copy).catch(() => {})}><Icon name="copy" /></button>
    </div>,
  }} />{history.ultrafast && <UltrafastReceiptLine receipt={history.ultrafast} />}</>;
}
