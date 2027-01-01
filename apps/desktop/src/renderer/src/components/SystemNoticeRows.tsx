// Agent-language contract batch 2 (owner 2026-12-14): a one-time safety grant and a member operation notice in the owner's
// interface language, from their fields (@cutex-desktop/cutex-client/systemEvents safetyGrant / operationNotice). The
// command, names and ids stay as written; the text the agent received stays behind 显示原文 (SystemTipShell).
import type { OperationNotice, SafetyGrant, ServiceChangeNotice } from "@cutex-desktop/cutex-client/systemEvents";
import type { MemberRequestReply } from "@cutex-desktop/cutex-client/memberRequests";
import { useAgentNames } from "../lib/delegationsView";
import { useI18n, type MessageKey } from "../i18n";
import { SystemTipShell } from "./SystemEventRow";
import { approvalDecisionLine, type ApprovalDecision } from "../lib/systemInputLine";
import { operationNoticeTexts, safetyGrantTexts } from "../lib/systemNoticeTexts";
import { serviceNoticeTexts } from "../lib/serviceNoticeTexts";
import { useConvHost, useConvSession } from "../lib/conversationScope";
import { viewRow } from "../lib/viewHost";
import { hostPageParam } from "../lib/targetHost";
import { sidebarOf, useApp } from "../store";

/** 项目 › 委托 › 成员请示 (lib/projectPages LANDS `member-requests`; modules/member-requests MEMBER_REQUESTS_TAB). */
const MEMBER_REQUESTS_PAGE_TAB = "member-requests";
import { chatLabelAt, useChatTimeOptions } from "../lib/chatTimes";

type T = ReturnType<typeof useI18n>["t"];


/** An owner approval decision cutex sent the requester (lib/systemInputLine approvalDecision). */
export function ApprovalDecisionRow({ decision, raw, onContextMenu }: { decision: ApprovalDecision; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const details = [decision.summary, decision.note ? t("approvalNotice.note", { note: decision.note }) : null, decision.approvalId].filter(Boolean).join("\n");
  return <SystemTipShell kind="approvalDecision" label={t("approvalNotice.kind")} icon="systemNotice" summary={approvalDecisionLine(t, decision)} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}

export function SafetyGrantRow({ grant, raw, onContextMenu }: { grant: SafetyGrant; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const { summary, details } = safetyGrantTexts(t, grant);
  return <SystemTipShell kind="safetyGrant" label={t("safetyGrant.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}


export function OperationNoticeRow({ notice, raw, onContextMenu }: { notice: OperationNotice; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const { summary, details } = operationNoticeTexts(t, notice);
  return <SystemTipShell kind="operation" label={t("operation.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}

/** A service-management notice (cutex SERVICE_CHANGED from cutex-services; owner 2026-12-28): one line, the changes
 *  on opening, the JSON the agent received behind 显示原文. */
export function ServiceChangeRow({ notice, raw, onContextMenu }: { notice: ServiceChangeNotice; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const host = useConvHost();
  const options = useChatTimeOptions();
  const { summary, details } = serviceNoticeTexts(t, {
    nameOf: (id) => viewRow(useApp.getState(), host, id)?.displayName ?? id,
    labelAt: (iso) => { const at = Date.parse(iso); return Number.isFinite(at) ? chatLabelAt(at / 1000, options) : null; },
  }, notice);
  return <SystemTipShell kind="serviceChange" label={t("serviceNotice.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}

/** A cutex system body that is JSON with a `type` this desktop does not read (owner 2026-12-28): the type name, the JSON
 *  pretty-printed on opening — never a raw JSON line. */
export function TypedSystemRow({ type, payload, raw, onContextMenu }: { type: string; payload: Readonly<Record<string, unknown>>; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const details = JSON.stringify(payload, null, 2);
  return <SystemTipShell kind="typed" label={t("systemTip.notice")} icon="systemNotice" summary={t("systemTip.typed", { type })} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}

// ── 成员请示: the Director's reply a member receives (cutex project-member-requests; a system notice with fixed English
// text, @cutex-desktop/cutex-client/memberRequests memberRequestReply). The state names what the Director did; the reply
// itself is the Director's words, never translated. Another state shows its code.
const REPLY_STATE: Readonly<Record<string, MessageKey>> = {
  answered: "memberRequestReply.answered",
  declined: "memberRequestReply.declined",
  needsDetails: "memberRequestReply.needsDetails",
  coordinating: "memberRequestReply.coordinating",
};

export function memberRequestReplyTexts(t: T, reply: MemberRequestReply, director: string): { summary: string; details: string } {
  const did = REPLY_STATE[reply.state] ? t(REPLY_STATE[reply.state]!) : t("memberRequestReply.other", { code: reply.state });
  const firstLine = reply.text.split("\n").find((l) => l.trim())?.trim() ?? "";
  const summary = [t("memberRequestReply.kind"), did, firstLine].filter(Boolean).join(" · ");
  const details = [
    t("memberRequestReply.by", { name: director, epoch: reply.directorEpoch }),
    t("memberRequestReply.request", { id: reply.requestId, n: reply.revision }),
    "",
    reply.text,
  ].join("\n");
  return { summary, details };
}

export function MemberRequestReplyRow({ reply, raw, onContextMenu }: { reply: MemberRequestReply; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const { summary, details } = memberRequestReplyTexts(t, reply, nameOf(reply.directorSessionId));
  return <SystemTipShell kind="memberRequestReply" label={t("memberRequestReply.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}

// ── Two more of cutex's alarm notices with fields (cutex.alarm.v1, agent_bus/notice_view.rs alarm_view) that read as
// 「闹钟 · <English text>」 before: 「接下来」 already named them (lib/systemInputLine noticeLine); 历史 now does the same.
const fieldStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** A message the agent sent is held because its recipient is paused (kind runtimeGate: sourceId → targetId). */
export function RuntimeGateRow({ data, raw, onContextMenu }: { data: Readonly<Record<string, unknown>>; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const from = fieldStr(data.sourceId), to = fieldStr(data.targetId);
  const summary = [t("systemNotice.runtimeGate"), from && to ? `${nameOf(from)} → ${nameOf(to)}` : null].filter(Boolean).join(" · ");
  return <SystemTipShell kind="runtimeGate" label={t("systemNotice.runtimeGate")} icon="systemNotice" summary={summary} details={summary} detailsText={summary} raw={raw} onContextMenu={onContextMenu} />;
}

/** A personal assistant's scheduled brief (kind paBrief): the brief's own words (author text, as written). */
export function PaBriefRow({ data, raw, onContextMenu }: { data: Readonly<Record<string, unknown>>; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const body = fieldStr(data.body)?.trim() ?? "";
  const first = body.split("\n").find((l) => l.trim())?.trim() ?? null;
  const summary = [t("systemNotice.paBrief"), first].filter(Boolean).join(" · ");
  return <SystemTipShell kind="paBrief" label={t("systemNotice.paBrief")} icon="systemNotice" summary={summary} details={body || summary} detailsText={body || summary} raw={raw} onContextMenu={onContextMenu} />;
}

// ── 成员请示: the Director's 「new member requests」 notice (owner 2026-12-31: it read 「闹钟 · Project member requests in …」).
// Known by its message id only (@cutex-desktop/cutex-client/memberRequests isMemberRequestInbox); the English text, with
// the project, the count and the members' summaries, stays behind 显示原文. The project is the conversation's own: cutex
// sends this notice to the project's Director.
export function memberRequestInboxTexts(t: T, project: string | null): { summary: string; details: string } {
  return {
    summary: [t("memberRequestInbox.kind"), project, t("memberRequestInbox.pending")].filter(Boolean).join(" · "),
    details: t("memberRequestInbox.details"),
  };
}

export function MemberRequestInboxRow({ raw, onContextMenu }: { raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const sessionId = useConvSession();
  const projectId = useApp((s) => (sessionId ? sidebarOf(s, hostId)?.hostRows[sessionId]?.projectId ?? null : null));
  const projectName = useApp((s) => projectId ? sidebarOf(s, hostId)?.projects?.projects.find((p) => p.project_id === projectId)?.presentation.display_name || projectId : null);
  const { summary, details } = memberRequestInboxTexts(t, projectName);
  const open = projectId ? () => useApp.getState().openPage("projects.page", { project: projectId, tab: MEMBER_REQUESTS_PAGE_TAB, ...hostPageParam(hostId) }) : null;
  const body = <>
    {details}
    {open && <div className="mt-1.5"><button type="button" onClick={open} className="press rounded text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none" data-testid="member-request-inbox-open">{t("memberRequestInbox.open")}</button></div>}
  </>;
  return <SystemTipShell kind="memberRequestInbox" label={t("memberRequestInbox.kind")} icon="delegation" summary={summary} details={body} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}

// ── 主人变量: the reminder an agent receives when the owner set a variable with 「通知相关{{agent}}」 (cutex ownerVariables;
// fixed English text from cutex's own service, @cutex-desktop/cutex-client/ownerVariables ownerVariableNoticeKey). It
// names the key, never the value; the agent reads the value itself.
export function ownerVariableNoticeTexts(t: T, key: string): { summary: string; details: string } {
  return { summary: `${t("ownerVariableNotice.kind")} · ${t("ownerVariableNotice.set", { key })}`, details: t("ownerVariableNotice.details", { key }) };
}

export function OwnerVariableNoticeRow({ variableKey, raw, onContextMenu }: { variableKey: string; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const { summary, details } = ownerVariableNoticeTexts(t, variableKey);
  return <SystemTipShell kind="ownerVariable" label={t("ownerVariableNotice.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={raw} onContextMenu={onContextMenu} />;
}
