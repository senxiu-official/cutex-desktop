// Tool and reasoning steps and their folding (DESIGN §4.14): a work group is one summary line, open (nothing after it
// yet) or closed — while it runs the line carries a spinner and the current step, so it never folds from several rows
// to one when the next message arrives (owner 2026-10-24: rows above the newest jumped). Its steps are one click away.
// One folding rule (owner 2026-11-14): a group is folded unless the owner opened it — finished or running, failed or
// not. Failures show only as the header's 「· N 失败」; a running group shows only its live step on the header line;
// a new step never opens or closes it, and the owner's own toggle stays as they left it.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { approvalSubject, useLiveApprovals } from "../lib/liveApproval";
import { chatWorkLine } from "../lib/paChat";
import { managementHistory, managementResultText } from "../lib/managementHistory";
import { useStepNames } from "../lib/stepNames";
import { usePaChat } from "../lib/paChatContext";
import { useI18n, type MessageKey } from "../i18n";
import { useUiPrefs } from "../lib/prefs";
import { reasoningLastLine, reasoningText, type ReasoningEntry } from "../lib/reasoning";
import { useNow } from "../lib/time";
import { autoReviewOf, type RawItem } from "../lib/timeline";
import { AutoReviewLine } from "./AutoReview";
import { AgyApprovedLine } from "./GeminiAuthority";
import { approvedByAgy } from "../lib/geminiAuthority";
import { failureStatus, workToolStatus, toolDetail, workGroupOutcome, WORK_OUTCOME_WORDS, type StepEntry, type WorkSummary } from "../lib/workGroups";
import { safetyNoteOfItem } from "../lib/ownerNotify";
import { isServiceEnvironmentTool } from "../lib/serviceEnvironmentHistory";
import { reviewedToolHistory } from "../lib/reviewedToolHistory";
import { useHostOwnerNotes } from "../lib/ownerNotifyStore";
import { useConvHost } from "../lib/conversationScope";
import { useHeldBusy } from "../lib/legacyDelivery/busyHold";
import { Markdown } from "./Markdown";
import { ToolOutlet } from "../modules/TimelineOutlet";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";

function formatMs(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * A reasoning step: 推理 (full reasoning or summaries, one label) · how long it took (when seen
 * live), opening to the text in a dim, height-capped box that follows the stream while it grows.
 * Open by default only when Settings → 推理过程 = 展开 (default 折叠, also while streaming); the
 * row's own toggle overrides. A live row shimmers.
 */
export function ReasoningRow({ entry }: { entry: ReasoningEntry }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const { reasoningView } = useUiPrefs();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? reasoningView === "expanded";
  const body = reasoningText(entry);
  const live = entry.streaming;
  const now = useNow(live);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (el && live && stick.current) el.scrollTop = el.scrollHeight;
  }, [body?.text, live, open]);
  if (!body) return null;
  const end = live ? now / 1000 : entry.completedAt;
  const seconds = entry.startedAt !== null && end !== null ? Math.max(0, end - entry.startedAt) : null;
  const label = live ? t("reasoning.live") : t("reasoning.done");
  return (
    <div className="my-0.5 text-xs" data-tool-row="reasoning">
      <button onClick={() => userToggle(() => setToggled(!open))} aria-expanded={open} className="flex max-w-full items-center gap-1.5 text-muted hover:text-foreground">
        {live ? <Icon name="loading" className="shrink-0 animate-spin text-accent" /> : <Icon name="reasoning" className="shrink-0 text-subtle" />}
        {/* While live, one shimmer band sweeps across label · time › current line (styles.css). */}
        <span className={`flex min-w-0 items-center gap-1.5 ${live ? "text-shimmer" : ""}`}>
          <span className="shrink-0 font-medium">{label}</span>
          {seconds !== null && <span className={`shrink-0 tabular-nums ${live ? "" : "text-subtle"}`}>· {formatMs(seconds * 1000)}</span>}
          {open ? <Icon name="expand" className="shrink-0 text-subtle" /> : <Icon name="collapsed" className="shrink-0 text-subtle" />}
          {!open && <span className={`min-w-0 truncate ${live ? "" : "text-subtle"}`}>{reasoningLastLine(entry)}</span>}
        </span>
      </button>
      {open && (
        <div
          ref={box}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
          }}
          className="mt-1 mb-1.5 ml-1.5 max-h-60 overflow-y-auto border-l border-border pl-3 text-subtle"
        >
          <Markdown text={body.text} streaming={live} compact />
        </div>
      )}
    </div>
  );
}

function StepRow({ step, sessionId }: { step: StepEntry; sessionId: string }) {
  return step.kind === "reasoning" ? <ReasoningRow entry={step} /> : <ToolRow item={step.item} sessionId={sessionId} />;
}

export function ToolRow({ item, sessionId, items }: { item: RawItem; sessionId: string; /** A gathered row's items (timeline.tool `gather`). */ items?: readonly RawItem[] }) {
  const review = autoReviewOf(item);
  // Gemini 「agy 原生」: a tool agy allowed by itself carries approvedBy "agy" (owner 2026-12-10).
  const agy = approvedByAgy(item);
  if (!review && !agy) return <ToolOutlet item={item} sessionId={sessionId} items={items} />;
  return (
    <>
      <ToolOutlet item={item} sessionId={sessionId} items={items} />
      {review && <AutoReviewLine review={isServiceEnvironmentTool(item) ? { ...review, rationale: null, action: null } : review} />}
      {agy && <AgyApprovedLine />}
    </>
  );
}

function summaryText(s: WorkSummary, t: (k: MessageKey, v?: Record<string, string | number>) => string): string {
  const parts = [
    s.commands && t("work.commands", { n: s.commands }),
    s.files && t("work.files", { n: s.files }),
    s.tools && t("work.tools", { n: s.tools }),
    s.agents && t("work.agents", { n: s.agents }),
  ].filter(Boolean);
  // Reasoning folds with the tools but is only named when there is nothing else to name.
  return (parts.length ? parts : [s.reasoning && t("work.reasoning", { n: s.reasoning })].filter(Boolean)).join(" · ");
}

/**
 * A personal assistant's chat (lib/paChat, owner 2026-12-05): the work between two bubbles as one faint line —
 * 「查了日程、查了天气 · 3 步 ›」, 「正在订座…」 while a step runs — that opens to the usual step rows. Even one step is
 * a line (a tool call never sits in a bubble's place).
 */
function ChatWorkLine({ steps, sessionId, live, failed, failedCount, lastBlocked, blocked, statusText, attentionText, attentionIcon, deliveryIssue }: {
  steps: StepEntry[]; sessionId: string; live: boolean; failed: boolean; failedCount: number;
  lastBlocked: boolean; blocked: number; statusText: string | null; attentionText: string; attentionIcon: "pending" | "insecure" | null;
  deliveryIssue: boolean;
}) {
  const { t } = useI18n();
  const names = useStepNames();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const line = chatWorkLine(steps, t, live, names);
  const failureText = failedCount > 0 ? t("work.failed", { n: failedCount }) : null;
  const blockedText = blocked > 0 ? t("work.safetyBlocked", { n: blocked }) : null;
  return (
    <div data-pa-work="" className="my-1.5 min-w-0 max-w-full">
      <button onClick={() => userToggle(() => setOpen(!open))} aria-expanded={open} aria-label={[line, attentionText, statusText, failureText, blockedText, t(open ? "paChat.collapse" : "paChat.expand")].filter(Boolean).join(" · ")}
        className="flex min-w-0 max-w-full items-center gap-1 text-xs text-subtle hover:text-muted">
        {live ? <Icon name="loading" size="xs" className="shrink-0 animate-spin text-accent" /> : attentionIcon ? <Icon name={attentionIcon} size="xs" className="shrink-0 text-warn-text" /> : failed ? <Icon name="close" size="xs" className="shrink-0 text-danger" /> : lastBlocked ? <Icon name="insecure" size="xs" className="shrink-0 text-warn-text" /> : deliveryIssue ? <Icon name="help" size="xs" className="shrink-0 text-muted" /> : null}
        <span data-pa-work-text="" className="truncate">{line}</span>
        {attentionText && <span data-work-attention="" className="shrink-0 text-warn-text">· {attentionText}</span>}
        {statusText && <span className="min-w-0 truncate">· {statusText}</span>}
        {failureText && <span className="shrink-0 text-danger/80">· {failureText}</span>}
        {blockedText && <span className="shrink-0 text-muted">· {blockedText}</span>}
        {open ? <Icon name="expand" size="xs" className="shrink-0" /> : <Icon name="collapsed" size="xs" className="shrink-0" />}
      </button>
      {open && (
        <div className="mt-0.5 ml-1 min-w-0 border-l border-border pl-2.5">
          {steps.map((e) => (
            <StepRow sessionId={sessionId} key={e.id} step={e} />
          ))}
        </div>
      )}
    </div>
  );
}

/** How long a running turn's work group keeps its working look after a step ends (the next one usually follows). */
const STEP_GAP_HOLD_MS = 1000;
const REVIEW_STATUS = { approved: "approvalGranted", denied: "approvalDenied", expired: "approvalExpired", decided: "completed" } as const;

// Steps are replaced, never mutated. The summary also depends on the caller's status selector.
export const WorkGroup = memo(WorkGroupView, (a, b) => a.sessionId === b.sessionId && a.open === b.open
  && a.statusOf === b.statusOf && a.steps.length === b.steps.length && a.steps.every((s, i) => s === b.steps[i]));

function WorkGroupView({ steps, open: openGroup, summary, sessionId, statusOf = workToolStatus }: { statusOf?: typeof workToolStatus; steps: StepEntry[]; open: boolean; summary: WorkSummary; sessionId: string }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const [expanded, setExpanded] = useState<boolean | null>(null);
  const hostId = useConvHost();
  const notes = useHostOwnerNotes(hostId);
  // Still working (the group is open and its newest step runs): the spinner and that step on the summary line.
  // Between two steps of a running turn (the group still open) it stays 「working」 for up to a second: the
  // done look (✓ · 1s) flashed for ~0.17 s before the next step started (flicker recorder 2026-10-26).
  const last = steps[steps.length - 1]!;
  const { outcome, subjects } = useMemo(() => {
    const outcome = workGroupOutcome(steps, statusOf);
    return { outcome, subjects: outcome.approvalTools.map((step) => approvalSubject(step.item)) };
  }, [steps, statusOf]);
  const approvals = useLiveApprovals(hostId, subjects);
  const needsApproval = approvals.includes("pending");
  const attentionIcon = outcome.ownerAction ? "pending" : needsApproval ? "insecure" : null;
  const lastApproval = outcome.status === "approvalRequired" ? approvals.at(-1) ?? null : null;
  // The row can quote its original reply, but a group header needs evidence of the current state.
  const unverifiedApproval = outcome.status === "approvalRequired" && lastApproval === null;
  const settled = lastApproval && lastApproval !== "pending" ? lastApproval : null;
  const status = settled ? REVIEW_STATUS[settled] : outcome.status;
  const live = useHeldBusy(openGroup && status === "running", openGroup, STEP_GAP_HOLD_MS);
  const statusKey = settled === "decided" ? "taskrow.outcome.decided" : outcome.runtimeLabel ?? WORK_OUTCOME_WORDS[status];
  const statusText = !live && !unverifiedApproval && statusKey ? t(statusKey) : null;
  const chat = usePaChat();
  const management = !live && !unverifiedApproval && !settled && outcome.lastTool ? managementHistory(outcome.lastTool.item) : null;
  const foldedResult = management ? managementResultText(management, t) || statusText : statusText;
  const attentionText = [
    outcome.ownerAction && ((status === "ownerActionRequired" && foldedResult) || t("taskrow.paRuntime.owner")),
    needsApproval && ((status === "approvalRequired" && foldedResult) || t("tool.approvalRequired")),
  ].filter(Boolean).join(" · ");
  const lastResult = status === "ownerActionRequired" || status === "approvalRequired" ? null : foldedResult;
  // A single step in an ordinary timeline renders directly; its own row handles the safety notice.
  if (!chat && steps.length === 1) return <StepRow sessionId={sessionId} step={steps[0]!} />;
  // A host safety notice can prove a stop even when a reviewed call has no business receipt.
  let blocked = 0;
  let blockedFailures = 0;
  let lastBlocked = false;
  const lastFailed = failureStatus(status);
  for (const step of steps) {
    if (step.kind !== "tool" || !safetyNoteOfItem(notes, sessionId, step.item.id)?.safetyBlock) continue;
    const countsAsFailed = summary.failed > 0 && failureStatus(statusOf(step.item));
    if (!countsAsFailed && (step.item.status !== "failed" || !reviewedToolHistory(step.item))) continue;
    blocked += 1;
    if (countsAsFailed) blockedFailures += 1;
    if (step === outcome.lastTool) lastBlocked = true;
  }
  const failedCount = Math.max(0, summary.failed - blockedFailures);
  const failed = lastFailed && !lastBlocked;
  const result = lastBlocked && status === "unknown" ? null : lastResult;
  const deliveryIssue = statusKey === "r4tool.review.undelivered" || statusKey === "r4tool.review.deliveryUnknown";
  if (chat) return <ChatWorkLine steps={steps} sessionId={sessionId} live={live} failed={failed} failedCount={failedCount} lastBlocked={lastBlocked} blocked={blocked} statusText={result} attentionText={attentionText} attentionIcon={attentionIcon} deliveryIssue={deliveryIssue} />;
  const open = expanded === true;
  const current = live ? (last.kind === "tool" ? toolDetail(last.item) : t("reasoning.live")) : null;
  const pending = status === "approvalDenied" || status === "processing";
  const unconfirmed = deliveryIssue || unverifiedApproval || status === "unknown" || status === "creationTaskUnknown" || status === "receiptNotFound";
  return (
    <div className="my-1 min-w-0 max-w-full">
      <button onClick={() => userToggle(() => setExpanded(!open))} className="my-0.5 flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted hover:text-foreground">
        {open ? <Icon name="expand" /> : <Icon name="collapsed" />}
        {live ? <Icon name="loading" className="shrink-0 animate-spin text-accent" /> : attentionIcon ? <Icon name={attentionIcon} className="shrink-0 text-warn-text" /> : failed ? <Icon name="close" className="text-danger" /> : lastBlocked ? <Icon name="insecure" className="text-warn-text" /> : unconfirmed ? <Icon name="help" className="text-muted" /> : pending ? <Icon name="pending" className="text-muted" /> : <Icon name="checked" className="text-ok" />}
        <span className="truncate">{summaryText(summary, t)}</span>
        {attentionText && <span data-work-attention="" className="shrink-0 text-warn-text">· {attentionText}</span>}
        {result && <span className="min-w-0 truncate">· {result}</span>}
        {current && <span data-work-current="" className="min-w-0 truncate font-mono text-subtle">· {current}</span>}
        {failedCount > 0 && <span className={`shrink-0 ${failed || live ? "text-danger" : "text-danger/70"}`}>· {t("work.failed", { n: failedCount })}</span>}
        {blocked > 0 && <span className="shrink-0 text-muted">· {t("work.safetyBlocked", { n: blocked })}</span>}
        {summary.durationMs !== null && !live && <span className="shrink-0 text-subtle">· {formatMs(summary.durationMs)}</span>}
      </button>
      {open && (
        <div className="ml-2 min-w-0 border-l border-border pl-2.5">
          {steps.map((e) => (
            <StepRow sessionId={sessionId} key={e.id} step={e} />
          ))}
        </div>
      )}
    </div>
  );
}
