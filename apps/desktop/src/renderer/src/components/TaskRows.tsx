// Task rows (DESIGN §4.18): one mechanical line per cutex task action or delivery —
// 📋 verb [avatar] counterpart #N title. Own actions fold with other tools; deliveries don't.
import { ForwardedCount, ForwardedRefs } from "./ForwardedImages";
import { useAttachmentForward } from "../lib/useAttachmentRefs";
import { useMemo, useState } from "react";
import { isServiceEnvironmentTool } from "../lib/serviceEnvironmentHistory";
import { ChevronDown, ChevronRight, CircleQuestionMark, Hourglass, LoaderCircle, ShieldCheck, ShieldX, X } from "lucide-react";
import { EVENT_ICONS, eventIcon, taskVerbEvent } from "../lib/eventIcons";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18n";
import { ATTACHMENT_FORWARD_DENIED, forwardedRefsOf, toolErrorText, unfinishedCreateAction, type TaskRowModel, type TaskRowOutcome } from "../lib/taskRows";
import { CreateAbandonButton } from "./CreateAbandonButton";
import { PeerLimitLine } from "./PeerLimitLine";
import { peerBacklogKey, peerLimitNotice } from "../lib/peerLimits";
import { CrossHostRefusal } from "./CrossHostRefusal";
import { refusalBlocker, refusalPeerInstance } from "../lib/crossHostRefusal";
import { toolErrorReason, toolErrorRoute } from "@cutex-desktop/cutex-client/toolRows";
import { isFailed, isRunning } from "../lib/workGroups";
import type { RawItem } from "../lib/timeline";
import { formatSpan } from "../lib/delegations";
import { TaskTag, Who } from "./Parties";
import { useApp } from "../store";
import { convSessionOf, convSidebarOf, useConvHost, useConvScope, useConvSession } from "../lib/conversationScope";
import { approvalSubject, liveOutcome, useLiveApproval, type ShownOutcome, type ShownOutcomeKind } from "../lib/liveApproval";
import { sessionProfileName } from "../lib/agentLook";
import type { AgentHint } from "../lib/agentHint";
import { ToolErrorText } from "./ToolErrorText";
import { DelegationRowRef } from "./DelegationRowRef";
import { actionNounKey, shortToolError, toolErrorWords } from "../lib/toolErrorWords";
import { splitHostName } from "../lib/hostName";
import { KindTag } from "./AgentMessageParts";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { useHoverCard } from "../lib/hoverCard";
import { HoverPreview } from "./HoverCard";
import { jsonValue } from "./JsonPreview";
import { ToolPhrase } from "./ToolPhrase";
import { UltrafastReceiptLine } from "./UltrafastReceipt";
import { callSummaryKey, callWordsKey } from "../lib/cutexToolRows";
import { toolArgs } from "../lib/taskRows";
import { safeActionCode } from "../lib/actionFailure";
import { withCode } from "../lib/unknownCode";
import { alarmStateKey } from "../lib/alarmState";
import { agentActionHistory, type AgentActionHistory } from "../lib/agentActionHistory";
import { AgentActionHistoryRow } from "./AgentActionHistoryRow";

/**
 * What is known of an agent an agent_create row creates (lib/taskRows counterpartHint): the call's project / Profile /
 * model, else the creating agent's (cutex's defaults: its project, `profile` "Default: yours") — so the chip is the
 * tile the sidebar will draw (owner 2026-11-01: wuwa-db-scout → DS in the model's colour, not a round W on a fill).
 */
function useCreateHint(task: TaskRowModel): AgentHint | null {
  const conv = useConvScope();
  const wanted = !!task.counterpartHint;
  const projectId = useApp((s) => {
    const id = wanted ? convSessionOf(conv, s) : null;
    return id ? (convSidebarOf(conv, s)?.hostRows[id]?.projectId ?? null) : null;
  });
  const profile = useApp((s) => {
    const id = wanted ? convSessionOf(conv, s) : null;
    const snapshot = id ? convSidebarOf(conv, s) : null;
    const session = snapshot ? [...snapshot.active, ...snapshot.retired].find((x) => x.cutexSessionId === id) : null;
    return session ? sessionProfileName(session) : null;
  });
  const hint = task.counterpartHint;
  return hint ? { projectId: hint.projectId ?? projectId, profile: hint.profile ?? profile, model: hint.model } : null;
}

/** The verb template with the counterpart spliced in at `{who}`. `fit`: the row's own width is not definite (the head
 *  of a row with a delegation link sizes to its content), so the name has no percentage cap — it shrinks only once the
 *  row runs out of room (owner 2026-11-28: a 35% cap there clipped 「state-s…」 and left the rest of the head blank). */
function Sentence({ task, fit = false }: { task: TaskRowModel; fit?: boolean }) {
  const { t } = useI18n();
  const hint = useCreateHint(task);
  const self = useConvSession();
  const counterpartId = task.counterpartId;
  // An alarm for the agent itself (no `to`, or its own id): 「设闹钟」, not 「给 设闹钟」 (owner 2026-12-05). One to
  // `director` is the agent's own only when the receipt says it went to it.
  const own = task.verb === "alarmSet" && ((!(counterpartId || task.counterpartName) && !task.director) || (!!self && counterpartId === self));
  // Every other cutex tool (lib/cutexToolRows): its words with the agent, project or name in place.
  if (task.verb === "cutex" && task.cutex) return <ToolPhrase template={t(callWordsKey(task.cutex) as MessageKey)} targets={task.cutex} fit={fit} />;
  const [before, after = ""] = t(own ? "taskrow.alarmSetSelf" : (`taskrow.${task.verb}` as MessageKey)).split("{who}");
  const who = own ? null
    : counterpartId || task.counterpartName ? <Who id={counterpartId} name={task.counterpartName} hint={hint} strong />
    // `director` with no agent in the receipt (lib/directorTarget): the role. A row is history: today's Director may not
    // be the one it went to (review 7dca2508 P2-1), so it never names the sidebar's current one.
    : task.director ? <span className="truncate font-semibold" data-task-director="">{t("taskrow.projectDirector")}</span>
    : null;
  // A revision to a handler the call did not name: the 补充委托 link alone says it.
  if (task.verb === "tellRevision" && !who) return null;
  return (
    <>
      {before && <span className="shrink-0">{before.trim()}</span>}
      {who && <span className={`inline-flex min-w-0 ${fit ? "shrink" : "max-w-[35%] shrink-0"}`} data-task-who="">{who}</span>}
      {after.trim() && <span className="shrink-0">{after.trim()}</span>}
    </>
  );
}

function Tag({ task }: { task: TaskRowModel }) {
  const id = task.taskId ?? task.assignmentId;
  return id ? <TaskTag taskId={id} assignmentId={task.assignmentId ?? undefined} /> : null;
}

// The outcome word only (UI review #13): the reason after it stays muted, the row text too.
// approved / expired / decided: what became of a call that waited for the owner (lib/liveApproval).
const OUTCOME_TONE: Record<ShownOutcomeKind, string> = { failed: "text-danger", uncertain: "text-warn-text", approval: "text-warn-text", declined: "text-muted", approved: "text-ok-text", expired: "text-subtle", decided: "text-subtle" };

const ALARM_DELAY_UNITS = [[86_400, "day"], [3_600, "hour"], [60, "minute"], [1, "second"]] as const;

function formatAlarmDelay(seconds: number, locale: string): string {
  const [divisor, unit] = ALARM_DELAY_UNITS.find(([divisor]) => seconds % divisor === 0) ?? [1, "second"];
  return new Intl.RelativeTimeFormat(locale, { numeric: "always" }).format(seconds / divisor, unit);
}

function RowIcon({ running, outcome, task }: { running: boolean; outcome: ShownOutcome | null; task: TaskRowModel }) {
  if (running) return <LoaderCircle size={13} className="shrink-0 animate-spin text-accent" />;
  // Same failed marker as other tool rows (WorkGroup ToolIcon).
  if (outcome?.kind === "failed") return <X size={13} className="shrink-0 text-danger" />;
  if (outcome?.kind === "uncertain") return <CircleQuestionMark size={13} className="shrink-0 text-warn" />;
  if (outcome?.kind === "approval") return <Hourglass size={13} className="shrink-0 text-warn" />;
  if (outcome?.kind === "declined") return <ShieldX size={13} className="shrink-0 text-subtle" />;
  if (outcome?.kind === "approved") return <ShieldCheck size={13} className="shrink-0 text-ok-text" />;
  // The kind of action (委托, 留言, 闹钟, 通知, 任务 …): the conversation's shared vocabulary (lib/eventIcons).
  // A sent 留言 reads like a received one (owner 2026-12-05): the empty bubble when it does not wake the reader.
  const kind = taskVerbEvent(task.verb) === "message" && !task.wake ? "messageNote" : taskVerbEvent(task.verb, task.cutex?.event);
  const Icon = eventIcon(kind);
  return <Icon size={13} className="shrink-0 text-subtle" data-event-icon={kind} />;
}

export function TaskToolRow(props: { item: RawItem; task: TaskRowModel }) {
  const history = agentActionHistory(props.item);
  return history && !history.legacyOwnerAction ? <AsyncTaskRow {...props} history={history} /> : <TaskToolDetails {...props} ownerHistory={history} />;
}

function AsyncTaskRow({ item, task, history }: { item: RawItem; task: TaskRowModel; history: AgentActionHistory }) {
  const hint = useCreateHint(task);
  return <><AgentActionHistoryRow item={item} history={history} hint={hint} />{task.ultrafast && <UltrafastReceiptLine receipt={task.ultrafast} />}</>;
}

function TaskToolDetails({ item, task, ownerHistory }: { item: RawItem; task: TaskRowModel; ownerHistory: AgentActionHistory | null }) {
  const { t, locale } = useI18n();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const running = isRunning(item);
  const replied: TaskRowOutcome | null = running ? null : (task.outcome ?? (isFailed(item) ? { kind: "failed" as const, code: null, detail: null } : null));
  // A call that waited for the owner (delegation review, profile approval) follows the host's lists, not the first reply.
  const live = useLiveApproval(useConvHost(), replied?.kind === "approval" ? approvalSubject(item) : null);
  const outcome: ShownOutcome | null = ownerHistory && !running ? { kind: "uncertain", code: null, detail: null } : liveOutcome(replied, live);
  const alarmHistory = task.verb === "alarmSet" || task.cutex?.key === "alarmList" || task.cutex?.key === "alarmCancel";
  // The refusal reason ("code: detail") replaces the text on the collapsed line; expanding shows both.
  // A refused image forward reads as what it means (owner-attachment-forward-v1), not cutex's code.
  const denied = outcome?.code === ATTACHMENT_FORWARD_DENIED;
  // A known cutex code reads as one sentence (owner 2026-12-05: 「你拒绝了这次跨主机留言」, not 「approval_denied: The owner
  // declined…」); its code and text are the original, in the details. An unknown code: its short original on the line.
  const words = outcome && !denied ? toolErrorWords(outcome.code, outcome.detail) : null;
  const alarmCode = alarmHistory && !words ? safeActionCode(outcome?.code) : null;
  const ownerStatus = ownerHistory && !running
    ? t(ownerHistory.state === "ownerActionRequired" ? "taskrow.paRuntime.owner" : "taskrow.outcome.uncertain") : null;
  const ownerLabel = ownerStatus && (ownerHistory?.code ? withCode(t, ownerStatus, ownerHistory.code) : ownerStatus);
  const outcomeLabel = ownerLabel ?? (outcome ? t(`taskrow.outcome.${outcome.kind}`) : null);
  const original = outcome && !denied && !alarmHistory ? [outcome.code, outcome.detail].filter(Boolean).join(": ") || null : null;
  const sentence = words ? t(words.key, { ...words.vars, action: t(actionNounKey(task.verb, !!splitHostName(task.counterpartName))) }) : null;
  const backlog = peerBacklogKey(outcome?.code);
  const fallbackReason = alarmHistory
    ? outcome?.detail === "alarm already queued; cannot retract the message" ? t("alarms.alreadySent") : null
    : shortToolError(outcome?.code, outcome?.detail);
  const reason = backlog ? t(backlog) : outcome ? (denied ? t("forwarded.denied") : sentence ?? fallbackReason) : null;
  const images = forwardedRefsOf(item);
  const convHost = useConvHost();
  const convScope = useConvScope();
  const convSession = useApp((s) => (images.length ? convSessionOf(convScope, s) : null));
  const imagesOn = useAttachmentForward(convHost) && images.length > 0;
  // What the call returned, in full, when it says more than the reason (e.g. a Management envelope).
  const returned = !alarmHistory && outcome?.kind === "failed" ? toolErrorText(item) : null;
  // Service argument names stay visible alongside the projected receipt even on failure.
  const raw = !isServiceEnvironmentTool(item) && returned && returned.trim() !== outcome?.detail?.trim() ? returned : null;
  const limit = running || ownerHistory ? null : peerLimitNotice(item, returned);
  const peerLabel = splitHostName(task.counterpartName)?.host ?? null;
  // cutex R6: the setting that stopped a cross-host call, from its own receipt (absent on an older host).
  const blocker = outcome?.kind === "failed" && peerLabel ? refusalBlocker(returned ?? outcome.detail) : null;
  const refusal = backlog ? null : (outcome?.kind === "failed" ? toolErrorRoute(outcome.code, toolErrorReason(returned ?? outcome.detail), !!peerLabel) : null)
    ?? (blocker ? (blocker.side === "destination" ? "receiverPolicy" : "senderPeers") : null);
  // The other host by the call's own receipt (its instance id), never by the label typed (lib/crossHostRefusal).
  const peerInstance = refusal ? refusalPeerInstance(returned ?? outcome?.detail) : null;
  const refusalSession = useConvSession();
  // A cutex tool row (verb "cutex"): its short result after the words; expanding shows the raw arguments and result.
  const cutexSummary = task.cutex?.summary ? t(callSummaryKey(task.cutex.summary) as MessageKey, task.cutex.summary.vars) : null;
  const rawCall = task.verb === "cutex" && !alarmHistory ? rawCallText(item) : null;
  const alarmDetails = task.alarms?.map(alarm => {
    const state = safeActionCode(alarm.state);
    const label = state && state !== "scheduled" ? t(alarmStateKey(state), { state }) : null;
    return [alarm.at, alarm.message ?? alarm.id, label].filter(Boolean).join(" · ");
  }).join("\n\n");
  const delay = task.unconfirmedAlarmDelaySeconds;
  const requestedDelay = delay === undefined ? null : t("taskrow.alarmHistory.delayUnconfirmed", { delay: formatAlarmDelay(delay, locale) });
  const statusLabel = requestedDelay ?? outcomeLabel;
  const summary = task.text ?? cutexSummary;
  const preview = reason && !limit && !requestedDelay ? reason : summary;
  const body = [summary, task.detail, alarmDetails].filter(Boolean).join("\n\n") || null;
  // The original under the sentence when it says more than the line (the sentence, or a cut original).
  const detailOriginal = original && original !== reason ? original : null;
  const full = [body, ownerLabel, reason, detailOriginal, raw ?? rawCall].filter(Boolean).join("\n\n") || null;
  const long = !!ownerLabel || !!rawCall || !!alarmDetails || (!!full && (full.length > 80 || (!!reason && !!task.text) || !!task.detail || !!raw || !!detailOriginal)) || imagesOn;
  const abandonId = ownerHistory?.abandonId ?? (!ownerHistory && outcome?.kind === "failed" ? unfinishedCreateAction(item) : null);
  const took = !running && typeof item.durationMs === "number" ? formatSpan(item.durationMs / 1000) : null;
  const toggle = () => long && userToggle(() => setOpen(!open));
  // Hover (owner 2026-12-02): the counterpart and the text's first lines in the app's float, not an OS tooltip with it all;
  // a short row (nothing to expand) shows nothing more than its own line, so no card.
  // A cutex call's arguments and result as structured parts when they are JSON (owner 2026-12-28), a failure's
  // returned text too; other text stays text.
  // Parsed once per text, not at every render of the row (a large failure text; review P3).
  const sections = useMemo(() => {
    const rawValue = raw ? jsonValue(raw) : undefined;
    return rawValue ? [{ label: "result", value: rawValue as unknown }] : !raw && task.verb === "cutex" && !alarmHistory ? rawCallSections(item) : undefined;
  }, [raw, task.verb, item, alarmHistory]);
  const hoverText = sections ? [body, reason, detailOriginal].filter(Boolean).join("\n\n") || null : full;
  const [hover, hoverCard] = useHoverCard((close) => (
    <HoverPreview head={task.counterpartName ? <span className="min-w-0 truncate font-medium text-foreground">{task.counterpartName}</span> : undefined} text={hoverText} sections={sections} onOpen={() => { close(); userToggle(() => setOpen(true)); }} />
  ), { disabled: open || !long });
  const linked = !!task.delegation?.label;
  const head = (
    <>
      <RowIcon running={running} outcome={outcome} task={task} />
      <Sentence task={task} fit={linked} />
      {/* 唤醒: the same chip a received 留言 that wakes carries (components/AgentMessageParts KindTag). */}
      {/* What cutex delivered (lib/taskRows tellDelivery): 唤醒 only for a wake; a wake sent as a note says 「已降级」 and why. */}
      {task.wake && <KindTag kind="wake" />}
      {!limit && !task.wake && task.wakeDowngraded && <KindTag kind="note" downgraded downgradedHint={task.wakeDowngraded === "rateLimited" ? t("agentMsg.kind.downgradedRateHint") : undefined} />}
      <Tag task={task} />
      {imagesOn && <ForwardedCount item={item} />}
    </>
  );
  const tail = (
    <>
      {outcome && statusLabel && <span className={`shrink-0 ${OUTCOME_TONE[outcome.kind]}`}>· {alarmCode ? withCode(t, statusLabel, alarmCode) : statusLabel}</span>}
      {task.alarmCancelled && <span className="shrink-0 text-ok-text">· {t("taskrow.alarmHistory.cancelled")}</span>}
      {took && !outcome && !task.text && <span className="shrink-0 text-subtle tabular-nums">· {took}</span>}
      {!open && preview && <span className="min-w-0 truncate text-subtle">{preview.replace(/\s+/g, " ")}</span>}
      {long && (open ? <ChevronDown size={13} className="ml-auto shrink-0" /> : <ChevronRight size={13} className="ml-auto shrink-0" />)}
    </>
  );
  const rowClass = "flex min-w-0 items-center gap-1.5 overflow-hidden text-left text-muted hover:text-foreground";
  return (
    <div className="my-0.5 min-w-0 max-w-full text-xs" data-task-tool-row="">
      {task.delegation?.label ? (
        // The delegation link sits BESIDE the expand control, never inside it (no interactive content in a <button>):
        // Tab reaches the expand button, then the link; Enter on each does its own thing. The part after the link
        // toggles too, by mouse only (one keyboard stop for expanding).
        <div className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden">
          {/* The head keeps its content width and gives way only after the link has (the link shrinks first, down to a
              few characters); the link follows the · directly. */}
          <button type="button" {...hover} onClick={toggle} aria-expanded={long ? open : undefined} className={`${rowClass} min-w-0 shrink`} data-task-head="">{head}{!task.delegation.revision && <span className="shrink-0 text-subtle">·</span>}</button>
          <DelegationRowRef delegation={task.delegation} className="min-w-[4em] shrink-[1000]" />
          <button type="button" tabIndex={-1} onClick={toggle} onPointerEnter={hover.onPointerEnter} onPointerLeave={hover.onPointerLeave} className={`${rowClass} flex-1`}>{tail}</button>
        </div>
      ) : (
        <button type="button" {...hover} onClick={toggle} aria-expanded={long ? open : undefined} className={`${rowClass} w-full max-w-full`}>{head}{tail}</button>
      )}
      {hoverCard}
      {task.ultrafast && <UltrafastReceiptLine receipt={task.ultrafast} />}
      {/* Design 028 (d): an unfinished agent_create (its own, or the one still holding the name). */}
      {/* A refused cross-host / assistant call: where to look (multi-host entry, owner 2026-12-16). */}
      {limit ? <PeerLimitLine notice={limit} hostId={convHost} sessionId={refusalSession} label={peerLabel} /> : refusal && <CrossHostRefusal route={refusal} hostId={convHost} sessionId={refusalSession} hostLabel={peerLabel} peerInstance={peerInstance} blocker={blocker} />}
      {abandonId && (
        <div className="mt-0.5 ml-5">
          <CreateAbandonButton actionId={abandonId} />
        </div>
      )}
      {open && full && (
        <div className="selectable message-body mt-1 ml-5 max-w-[75%] rounded-xl border border-dashed border-border px-3 py-1.5 whitespace-pre-wrap text-muted">
          {body}
          {ownerLabel && <ToolErrorText text={ownerLabel} className={body ? "mt-1.5" : ""} />}
          {reason && <div className={body ? "mt-1.5" : ""}>{reason}</div>}
          {detailOriginal && <div className="mt-1 font-mono text-caption/[inherit] break-words text-subtle" data-tool-error-original="">{detailOriginal}</div>}
          {raw && <ToolErrorText text={raw} className={body || reason ? "mt-1.5" : ""} />}
          {rawCall && !raw && <ToolErrorText text={rawCall} className={body || reason ? "mt-1.5" : ""} />}
        </div>
      )}
      {open && imagesOn && convSession && <div className="ml-5"><ForwardedRefs refs={images} hostId={convHost} sessionId={convSession} /></div>}
    </div>
  );
}

/** A cutex tool call's raw arguments and result, for the expanded row (verb "cutex"). */
function rawCallText(item: RawItem): string {
  const args = toolArgs(item);
  const result = toolErrorText(item);
  return [Object.keys(args).length ? `arguments ${JSON.stringify(args, null, 2)}` : null, result ? `result ${result}` : null].filter(Boolean).join("\n\n");
}

/** A cutex tool call's arguments and result as hover-card parts: JSON values where they parse, else their text. */
function rawCallSections(item: RawItem): { label: string; value: unknown }[] {
  const args = toolArgs(item);
  const result = toolErrorText(item);
  return [
    ...(Object.keys(args).length ? [{ label: "arguments", value: args as unknown }] : []),
    ...(result ? [{ label: "result", value: jsonValue(result) ?? result }] : []),
  ];
}

/** An assignment or change request delivered to this agent; never folded. */
export function TaskDeliveryRow({ task, body }: { task: TaskRowModel; body: string }) {
  const [open, setOpen] = useState(false);
  const userToggle = useUserLayoutToggle();
  const tone = task.verb === "changesRequested" ? "text-warn" : "text-accent";
  const [hover, hoverCard] = useHoverCard((close) => (
    <HoverPreview head={task.counterpartName ? <span className="min-w-0 truncate font-medium text-foreground">{task.counterpartName}</span> : undefined} text={body} onOpen={() => { close(); userToggle(() => setOpen(true)); }} />
  ), { disabled: open });
  return (
    <div className="my-0.5 min-w-0 max-w-full text-xs">
      <button {...hover} onClick={() => userToggle(() => setOpen(!open))} className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden text-left text-muted hover:text-foreground">
        <EVENT_ICONS.delegation size={13} className={`shrink-0 ${tone}`} data-event-icon="delegation" />
        <Sentence task={task} />
        <Tag task={task} />
        {task.text && <span className="min-w-0 truncate text-foreground">{task.text.replace(/\s+/g, " ")}</span>}
        {open ? <ChevronDown size={13} className="ml-auto shrink-0" /> : <ChevronRight size={13} className="ml-auto shrink-0" />}
      </button>
      {open && <div className="selectable message-body mt-1 ml-5 max-w-[75%] rounded-xl border border-border bg-peer px-3 py-1.5 text-caption/[inherit] whitespace-pre-wrap">{body}</div>}
      {hoverCard}
    </div>
  );
}
