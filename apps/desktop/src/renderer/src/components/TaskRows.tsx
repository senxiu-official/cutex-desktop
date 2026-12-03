// Task rows (DESIGN §4.18): one mechanical line per cutex task action or delivery —
// 📋 verb [avatar] counterpart #N title. Own actions fold with other tools; deliveries don't.
import { ForwardedCount, ForwardedRefs } from "./ForwardedImages";
import { useAttachmentForward } from "../lib/useAttachmentRefs";
import { useState } from "react";
import { ChevronDown, ChevronRight, CircleQuestionMark, Hourglass, LoaderCircle, ShieldCheck, ShieldX, X } from "lucide-react";
import { EVENT_ICONS, eventIcon, taskVerbEvent } from "../lib/eventIcons";
import type { MessageKey } from "../i18n";
import { useI18n } from "../i18n";
import { ATTACHMENT_FORWARD_DENIED, forwardedRefsOf, toolErrorText, unfinishedCreateAction, type TaskRowModel, type TaskRowOutcome } from "../lib/taskRows";
import { CreateAbandonButton } from "./CreateAbandonButton";
import { isFailed, isRunning } from "../lib/workGroups";
import type { RawItem } from "../lib/timeline";
import { formatSpan } from "../lib/delegations";
import { TaskTag, Who } from "./Parties";
import { useApp } from "../store";
import { convSessionOf, convSidebarOf, useConvHost, useConvScope } from "../lib/conversationScope";
import { approvalSubject, liveOutcome, useLiveApproval, type ShownOutcome, type ShownOutcomeKind } from "../lib/liveApproval";
import { sessionProfileName } from "../lib/agentLook";
import type { AgentHint } from "../lib/agentHint";
import { ToolErrorText } from "./ToolErrorText";
import { DelegationRowRef } from "./DelegationRowRef";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { useHoverCard } from "../lib/hoverCard";
import { HoverPreview } from "./HoverCard";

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
  const [before, after = ""] = t(`taskrow.${task.verb}` as MessageKey).split("{who}");
  const who = task.counterpartId || task.counterpartName ? <Who id={task.counterpartId} name={task.counterpartName} hint={hint} strong /> : null;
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

function RowIcon({ running, outcome, task }: { running: boolean; outcome: ShownOutcome | null; task: TaskRowModel }) {
  if (running) return <LoaderCircle size={13} className="shrink-0 animate-spin text-accent" />;
  // Same failed marker as other tool rows (WorkGroup ToolIcon).
  if (outcome?.kind === "failed") return <X size={13} className="shrink-0 text-danger" />;
  if (outcome?.kind === "uncertain") return <CircleQuestionMark size={13} className="shrink-0 text-warn" />;
  if (outcome?.kind === "approval") return <Hourglass size={13} className="shrink-0 text-warn" />;
  if (outcome?.kind === "declined") return <ShieldX size={13} className="shrink-0 text-subtle" />;
  if (outcome?.kind === "approved") return <ShieldCheck size={13} className="shrink-0 text-ok-text" />;
  // The kind of action (委托, 留言, 闹钟, 通知, 任务 …): the conversation's shared vocabulary (lib/eventIcons).
  const Icon = eventIcon(taskVerbEvent(task.verb));
  return <Icon size={13} className="shrink-0 text-subtle" data-event-icon={taskVerbEvent(task.verb)} />;
}

export function TaskToolRow({ item, task }: { item: RawItem; task: TaskRowModel }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const running = isRunning(item);
  const replied: TaskRowOutcome | null = running ? null : (task.outcome ?? (isFailed(item) ? { kind: "failed" as const, code: null, detail: null } : null));
  // A call that waited for the owner (delegation review, profile approval) follows the host's lists, not the first reply.
  const live = useLiveApproval(useConvHost(), replied?.kind === "approval" ? approvalSubject(item) : null);
  const outcome = liveOutcome(replied, live);
  // The refusal reason ("code: detail") replaces the text on the collapsed line; expanding shows both.
  // A refused image forward reads as what it means (owner-attachment-forward-v1), not cutex's code.
  const denied = outcome?.code === ATTACHMENT_FORWARD_DENIED;
  const reason = outcome ? (denied ? t("forwarded.denied") : [outcome.code, outcome.detail].filter(Boolean).join(": ") || null) : null;
  const images = forwardedRefsOf(item);
  const convHost = useConvHost();
  const convScope = useConvScope();
  const convSession = useApp((s) => (images.length ? convSessionOf(convScope, s) : null));
  const imagesOn = useAttachmentForward(convHost) && images.length > 0;
  // What the call returned, in full, when it says more than the reason (e.g. a Management envelope).
  const returned = outcome?.kind === "failed" ? toolErrorText(item) : null;
  const raw = returned && returned.trim() !== outcome?.detail?.trim() ? returned : null;
  const body = [task.text, task.detail].filter(Boolean).join("\n\n") || null;
  const full = [body, reason, raw].filter(Boolean).join("\n\n") || null;
  const long = (!!full && (full.length > 80 || (!!reason && !!task.text) || !!task.detail || !!raw)) || imagesOn;
  const took = !running && typeof item.durationMs === "number" ? formatSpan(item.durationMs / 1000) : null;
  const toggle = () => long && userToggle(() => setOpen(!open));
  // Hover (owner 2026-12-02): the counterpart and the text's first lines in the app's float, not an OS tooltip with it all;
  // a short row (nothing to expand) shows nothing more than its own line, so no card.
  const [hover, hoverCard] = useHoverCard((close) => (
    <HoverPreview head={task.counterpartName ? <span className="min-w-0 truncate font-medium text-foreground">{task.counterpartName}</span> : undefined} text={full} onOpen={() => { close(); userToggle(() => setOpen(true)); }} />
  ), { disabled: open || !long });
  const linked = !!task.delegation?.label;
  const head = (
    <>
      <RowIcon running={running} outcome={outcome} task={task} />
      <Sentence task={task} fit={linked} />
      <Tag task={task} />
      {imagesOn && <ForwardedCount item={item} />}
    </>
  );
  const tail = (
    <>
      {outcome && <span className={`shrink-0 ${OUTCOME_TONE[outcome.kind]}`}>· {t(`taskrow.outcome.${outcome.kind}`)}</span>}
      {took && !outcome && !task.text && <span className="shrink-0 text-subtle tabular-nums">· {took}</span>}
      {!open && (reason ? <span className="min-w-0 truncate text-subtle">{reason.replace(/\s+/g, " ")}</span> : task.text && <span className="min-w-0 truncate text-subtle">{task.text.replace(/\s+/g, " ")}</span>)}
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
          <button type="button" {...hover} onClick={toggle} aria-expanded={long ? open : undefined} className={`${rowClass} min-w-0 shrink`} data-task-head="">{head}<span className="shrink-0 text-subtle">·</span></button>
          <DelegationRowRef delegation={task.delegation} className="min-w-[4em] shrink-[1000]" />
          <button type="button" tabIndex={-1} onClick={toggle} onPointerEnter={hover.onPointerEnter} onPointerLeave={hover.onPointerLeave} className={`${rowClass} flex-1`}>{tail}</button>
        </div>
      ) : (
        <button type="button" {...hover} onClick={toggle} className={`${rowClass} w-full max-w-full`}>{head}{tail}</button>
      )}
      {hoverCard}
      {/* Design 028 (d): an unfinished agent_create (its own, or the one still holding the name). */}
      {outcome?.kind === "failed" && unfinishedCreateAction(item) && (
        <div className="mt-0.5 ml-5">
          <CreateAbandonButton actionId={unfinishedCreateAction(item)!} />
        </div>
      )}
      {open && full && (
        <div className="selectable message-body mt-1 ml-5 max-w-[75%] rounded-xl border border-dashed border-border px-3 py-1.5 whitespace-pre-wrap text-muted">
          {body}
          {reason && <div className={body ? "mt-1.5" : ""}>{reason}</div>}
          {raw && <ToolErrorText text={raw} className={body || reason ? "mt-1.5" : ""} />}
        </div>
      )}
      {open && imagesOn && convSession && <div className="ml-5"><ForwardedRefs refs={images} hostId={convHost} sessionId={convSession} /></div>}
    </div>
  );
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
        <EVENT_ICONS.task size={13} className={`shrink-0 ${tone}`} data-event-icon="task" />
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
