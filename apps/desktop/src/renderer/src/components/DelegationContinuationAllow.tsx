// A delegation whose scheduled continue (定时继续) ran out (`continuationWait.state: "limited"`): it goes on only when
// the owner or the requester allows it (owner 2026-11-25, Remote #47c47e: the card offered no way to continue). The
// same decision as the delegation tree's 允许继续 (lib/continuationResume: the r296 approval's CAS when the host has
// delegation-continuation-approval-v1, else the legacy continuation revision), offered where the owner reads the
// delegation (card body, side detail). r296: whenever the tree gives this view an approval, 允许继续 / 拒绝并停止 are
// offered even while the handler is busy, offline or paused (the decision commits; the continuation starts when the
// handler can run), and cutex says why it cannot run now (resumeContinuationBlockedReason). Older hosts: yes / no only,
// so the desktop names what it can see itself. Nothing here promises that one step (上线) unblocks it.
// delegation-continuation-stall-v1 (owner 2026-11-28): no fixed cap any more; a delegation pauses after wakes without
// new progress or a legacy usage pause (`state: "paused"`) and reads 继续 / 停止 with the same approval card. A leftover
// `limited` row on such a host cannot be allowed from here (the host no longer resumes it); it says so, without buttons.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { AskSummary } from "../../../shared/ipc";
import type { ContinuationResumeRead } from "../../../shared/delegationUpgradePreview";
import { useI18n, type MessageKey } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import { useHostAccess } from "../lib/hostAccess";
import { openContinuationWait } from "../lib/delegations";
import { useAgentNames } from "../lib/delegationsView";
import { delegationApi, onContinuationGate, refreshDelegation } from "../lib/delegationStore";
import { noteContinuationRead, reserveContinuationRead } from "../lib/continuationReads";
import { checkContinuationResume, isApprovedWaiting, noteApprovedWaiting, pendingResume, submitContinuationResume, subscribeApprovedWaiting, subscribePendingResume, type ContinuationDecision, type ResumeOutcome } from "../lib/continuationResume";
import { runtimeStartView } from "../lib/runtimeStart";
import { blockedReasonKey, pauseReasonOf, providerLimitWait, STALL_WAKES } from "../lib/continuationWait";
import { DELEGATION_CAPABILITIES } from "@cutex-desktop/protocol";
import { CONTINUATION_BLOCKED } from "../lib/continuationBlocked";
import { continuationFacts } from "../../../shared/continuationFacts";
import { pausedStory } from "../lib/continuationStory";
import { useClock } from "../lib/time";

const BUTTON = "rounded-md px-2 py-0.5 text-xs disabled:opacity-50";
const PRIMARY = `${BUTTON} bg-accent text-on-accent hover:opacity-90`;
const SECONDARY = `${BUTTON} border border-border text-foreground hover:bg-hover`;
const OUTCOME: Record<ResumeOutcome, MessageKey> = {
  allowed: "delegation.cont.allowed", denied: "delegation.cont.denied", confirmed: "delegation.cont.confirmed", notApplied: "delegation.cont.notApplied",
  changed: "delegation.cont.allowChanged", unknown: "delegation.cont.allowUnknown",
};
/** The same outcomes in a paused continuation's words (继续 / 停止). */
const PAUSED_OUTCOME: Record<ResumeOutcome, MessageKey> = { ...OUTCOME, allowed: "delegation.cont.resumed", denied: "delegation.cont.stopped" };
const GOOD: ReadonlySet<MessageKey> = new Set(["delegation.cont.allowed", "delegation.cont.allowedWaiting", "delegation.cont.denied", "delegation.cont.confirmed", "delegation.cont.resumed", "delegation.cont.resumedWaiting", "delegation.cont.stopped"]);
/** A host that pauses (stall / quota) instead of the fixed cap. */
const useStallHost = (host: string) => useApp((s) => featuresOf(s, host).has(DELEGATION_CAPABILITIES.continuationStall));
const BLOCKED = CONTINUATION_BLOCKED;

export function DelegationContinuationAllow({ d, host }: { d: AskSummary; host: string }) {
  // Hook-free gate: only a limited, local delegation reaches the reads below (r296 ddd0f067: a project-less one too,
  // from its owner detail). Right after an approval this window made, a still-open wait says it continues once the
  // handler is free (and why it is held now); a wait the host cancelled because the handler was archived says so.
  if (d.remote) return null;
  const wait = openContinuationWait(d);
  if (!wait) return !d.closed && isApprovedWaiting(host, d.askId) ? <ApprovedArchived d={d} host={host} /> : null;
  // Actual provider limits use ask/resume, without a continuation approval.
  if (providerLimitWait(wait)) return null;
  if (wait.state !== "limited" && wait.state !== "paused") return <ApprovedWaiting d={d} host={host} />;
  if (wait.state === "limited") return <LimitedOnStallHost d={d} host={host} />;
  return <AllowContinue d={d} host={host} projectId={d.projectId ?? null} />;
}

/** A `limited` row: the r296 card on an older host; on a stall host only what it is (no 允许继续 the host would refuse). */
function LimitedOnStallHost({ d, host }: { d: AskSummary; host: string }) {
  const { t } = useI18n();
  const stall = useStallHost(host);
  if (!stall) return <AllowContinue d={d} host={host} projectId={d.projectId ?? null} />;
  return <div data-continuation-legacy-limited="" className="mb-1.5 flex flex-col gap-1 rounded-lg bg-surface px-2.5 py-1.5 text-xs text-muted">
    <p className="font-medium text-warn-text">{t("delegation.status.continuationLimited")}</p>
    <p>{t("delegation.cont.legacyLimited")}</p>
  </div>;
}

function ApprovedWaiting({ d, host }: { d: AskSummary; host: string }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const approved = useSyncExternalStore(subscribeApprovedWaiting, () => isApprovedWaiting(host, d.askId));
  const stall = useStallHost(host);
  if (!approved) return null;
  // r296 ddd0f067: the scheduler's hold after an approval (continuationWait.blockedReason); it changes as the handler frees up.
  const held = blockedReasonKey(d.continuationWait?.blockedReason);
  return <p data-continuation-approved="" className="mb-1.5 text-xs text-ok-text">
    {t(stall ? "delegation.cont.resumedWaiting" : "delegation.cont.allowedWaiting", { name: d.targetName ?? nameOf(d.target) })}
    {held && <span data-continuation-waiting-reason="" className="text-warn-text"> · {t("delegation.cont.waitingNow", { reason: t(held) })}</span>}
  </p>;
}

/** After an approval the host cancels the continuation once the handler is archived (cutex `stop_or_archive`): it does
 *  not continue, and restoring the agent does not bring this stretch back. Said only for an archived handler. */
function ApprovedArchived({ d, host }: { d: AskSummary; host: string }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const archived = useApp((s) => {
    const sidebar = sidebarOf(s, host);
    return !!sidebar && !sidebar.active.some((r) => r.cutexSessionId === d.target) && sidebar.retired.some((r) => r.cutexSessionId === d.target);
  });
  if (!archived) return null;
  return <p data-continuation-archived="" className="mb-1.5 text-xs text-warn-text">{t("delegation.cont.archivedAfterApproval", { name: d.targetName ?? nameOf(d.target) })}</p>;
}

function AllowContinue({ d, host, projectId }: { d: AskSummary; host: string; projectId: string | null }) {
  const { t } = useI18n();
  const access = useHostAccess(host);
  const nameOf = useAgentNames();
  // undefined: the roster is not loaded (not "offline").
  const row = useApp((s) => sidebarOf(s, host)?.active.find((r) => r.cutexSessionId === d.target));
  const runtime = row?.runtime;
  const pending = useSyncExternalStore(subscribePendingResume, () => pendingKey(host, projectId, d.askId));
  const [gate, setGate] = useState(0);
  // Re-read on what can change cutex's answer: the delegation, the handler's runtime (status, turn, generation), the
  // project's run control / continuation events, a settled operation, or 重新检查.
  const readKey = [host, d.askId, d.revision, runtime?.status, runtime?.activeTurnId ?? "", runtime?.runtimeGeneration, pending, gate].join("\u0000");
  const [read, setRead] = useState<{ key: string; value: ContinuationResumeRead | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<MessageKey | null>(null);
  const [denying, setDenying] = useState(false);
  const [denyReason, setDenyReason] = useState("");
  const shown = access.isOwner;
  // Paused (stall / quota): 继续 / 停止 and the reason; limited (older hosts): 允许继续 / 拒绝并停止 and the cap.
  const paused = d.continuationWait?.state === "paused";
  const why = pauseReasonOf(d.continuationWait);
  const outcomes = paused ? PAUSED_OUTCOME : OUTCOME;
  // r357: the row's facts (plain words for everyone who sees the card), then the tree's when read (owner).
  const now = useClock(paused);
  const rowFacts = paused ? continuationFacts(d.continuationWait) : null;
  useEffect(() => shown ? onContinuationGate(host, projectId, () => setGate((n) => n + 1)) : undefined, [shown, host, projectId]);
  useEffect(() => {
    if (!shown) return;
    let alive = true;
    // Its generation is taken now: an older read that answers late never replaces a newer one in the shared cache.
    const gen = reserveContinuationRead();
    delegationApi(host).delegationContinuationResume(projectId, d.askId).then(
      (value) => { if (!alive) return; setRead({ key: readKey, value }); noteContinuationRead(host, d, value, gen); },
      () => { if (alive) setRead({ key: readKey, value: null }); },
    );
    return () => { alive = false; };
  }, [shown, projectId, host, d.askId, readKey]);
  const name = d.targetName ?? nameOf(d.target);
  // Without the right to decide: what happened, in words, and 继续 that says why it is not offered here (contract: show only).
  if (!shown) {
    if (!rowFacts) return null;
    const story = pausedStory(t as never, rowFacts, now, STALL_WAKES);
    return (
      <div data-continuation-allow="" data-continuation-readonly="" className="mb-1.5 flex flex-col gap-1 rounded-lg bg-attention-soft px-2.5 py-1.5 text-xs text-muted">
        <p className="flex items-center gap-1.5 font-medium text-warn-text"><Icon name="error" size="xs" className="shrink-0" />{story.full}</p>
        {story.notice && <p data-continuation-notice="">{story.notice}</p>}
        <div className="flex items-center gap-2">
          <span data-tip={t("delegation.cont.resumeNoAuthority")}><button type="button" disabled className={PRIMARY}>{t("delegation.cont.resume")}</button></span>
          <span className="text-subtle">{t("delegation.cont.resumeNoAuthority")}</span>
        </div>
      </div>
    );
  }
  const r = read?.key === readKey ? read.value : undefined;
  const tracked = pending ? pendingResume(host, projectId, d.askId) : null;
  const settle = (outcome: ResumeOutcome, waiting = false) => {
    // r296: approved while the handler cannot run yet: it continues once it can (「已允许，等 X 空闲后继续」).
    setNote(outcome === "allowed" && waiting ? (paused ? "delegation.cont.resumedWaiting" : "delegation.cont.allowedWaiting") : outcomes[outcome]);
    if (outcome !== "unknown") setDenying(false);
    void refreshDelegation(host, d.askId);
  };
  const decide = async (decision: ContinuationDecision) => {
    if (!r) return;
    const waiting = !!r.approval && !r.allowed;
    setBusy(true); setNote(null);
    try {
      const outcome = await submitContinuationResume(host, projectId, d.askId, r, decision, decision === "deny" ? denyReason.trim() : null);
      if (outcome === "allowed" && waiting) noteApprovedWaiting(host, d.askId);
      settle(outcome, waiting);
    }
    finally { setBusy(false); setGate((n) => n + 1); }
  };
  // The agent menu's own start action (owner check, start-in-progress fence, error notice); loaded on click because
  // lib/menus pulls in the whole menu graph.
  const bringOnline = async () => {
    if (!row) return;
    const { runtimeItem } = await import("../lib/menus");
    const item = runtimeItem(row, t, host);
    if (item && !item.disabled) await item.onSelect();
  };
  const check = async () => {
    if (!tracked) return;
    setBusy(true);
    try { settle(await checkContinuationResume(host, tracked)); } finally { setBusy(false); setGate((n) => n + 1); }
  };

  // Older hosts give no reason: what the desktop itself sees about the handler.
  const start = runtime ? runtimeStartView(host, d.target, runtime) : null;
  const offline = !!runtime && runtime.status !== "online" && runtime.status !== "starting" && !start;
  const handler: { text: string; hint?: string } | null = !runtime ? null
    : start?.phase === "unconfirmed" ? { text: t("runtime.startUnconfirmed") }
    : start || runtime.status === "starting" ? { text: t("delegation.cont.starting", { name }) }
    : offline ? { text: t("delegation.cont.needOnline", { name }), hint: t("delegation.cont.offlineHint") }
    : runtime.activeTurnId ? { text: t("delegation.cont.working", { name }) }
    : null;
  // r296: an approval card means this view decides now (its own allowedActions); otherwise the legacy permission and revision.
  // r357 hosts (the tree carries the continuation's facts): only while the node allows it AND the card allows approve.
  const decidable = !!r && (r.facts ? r.allowed && !!r.approval?.allowedActions.approve
    : r.approval ? r.approval.allowedActions.approve : r.allowed && r.expectedRevision !== null);
  const blocked = r?.blockedReason ? BLOCKED[r.blockedReason] : undefined;
  const reason: { text: string; hint?: string } | null = tracked ? null
    : r === null ? { text: t("delegation.cont.olderHost") }
    : !r || (r.allowed && decidable) ? null
    : blocked ? { text: t(blocked.text, { name }), hint: blocked.hint && t(blocked.hint) }
    : r.projectPaused ? { text: t("delegation.cont.projectPaused") }
    // Decidable without a cutex reason (a project-less card has none): what the desktop sees, as information.
    : decidable ? (r.blockedReason ? null : handler)
    : (!r.blockedReason && handler) || { text: t("delegation.cont.notNow"), hint: t("delegation.cont.notNowHint") };
  // 上线 only when cutex says the handler is offline (or, on a host without reasons, the desktop sees it offline).
  const offerOnline = !!row && !tracked && !r?.allowed && (r?.blockedReason ? r.blockedReason === "handlerOffline" && !start && runtime?.status !== "starting" : !decidable && offline);
  const canDecide = decidable && !tracked && !busy;
  const canDeny = !!r?.approval?.allowedActions.deny && !tracked;
  const allowHint = t(paused ? "delegation.cont.resumeHint" : "delegation.cont.allowHint");
  const allowTitle = !decidable ? reason?.text ?? allowHint : r?.approval && !r.allowed ? t(paused ? "delegation.cont.resumeWhenReady" : "delegation.cont.allowWhenReady", { name }) : allowHint;
  // The tree's own threshold when read, else the owner's 8.
  const stallN = r?.stall?.threshold ?? STALL_WAKES;
  const heading = t(paused ? "delegation.status.continuationPaused" : "delegation.status.continuationLimited");
  // r357: 「这条委托 75 分钟没有进展，已暂停」 and who was told (the tree's facts when read, else the row's).
  const facts = (paused && r?.facts) || rowFacts;
  const story = paused && facts ? pausedStory(t as never, facts, now, stallN) : null;
  const lead = story ? story.full : !paused ? t("delegation.cont.hintLimited") : why === "stall" ? t("delegation.cont.pausedStall", { n: stallN }) : why === "quota" ? t("delegation.cont.pausedQuota") : t("delegation.cont.hintPaused");
  const limit = r?.limit ? (r.limit.reason === "rounds" ? t("delegation.cont.limitRounds", { n: r.limit.maxRounds }) : t("delegation.cont.limitElapsed", { hours: Math.round(r.limit.maxElapsedSeconds / 3600) })) : null;
  const trimmed = denyReason.trim();
  return (
    <div data-continuation-allow="" data-continuation-paused={paused ? why ?? "" : undefined} className="mb-1.5 flex flex-col gap-1 rounded-lg bg-attention-soft px-2.5 py-1.5 text-xs text-muted">
      <p className="flex items-center gap-1.5 font-medium text-warn-text"><Icon name="error" size="xs" className="shrink-0" />{heading}</p>
      <p data-continuation-reason="" data-tip={story?.tip.length ? story.tip.join("\n") : undefined}>{lead}{!paused && limit && <span data-continuation-limit=""> · {limit}</span>}</p>
      {story?.notice && <p data-continuation-notice="">{story.notice}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {r !== null && (
          // A disabled button gets no hover: the wrapper says why (owner: disabled buttons explain themselves).
          <span data-tip={!canDecide ? allowTitle : undefined} className="inline-flex">
            <button type="button" data-continuation-resume="allow" disabled={!canDecide} title={allowTitle} onClick={() => void decide("approve")} className={PRIMARY}>
              {t(paused ? "delegation.cont.resume" : "delegation.cont.allow")}
            </button>
          </span>
        )}
        {canDeny && !denying && (
          <button type="button" data-continuation-resume="deny" disabled={busy} title={t(paused ? "delegation.cont.stopHint" : "delegation.cont.denyHint")} onClick={() => setDenying(true)}
            className={`${BUTTON} border border-border text-muted hover:text-danger`}>
            {t(paused ? "delegation.cont.stop" : "delegation.cont.deny")}
          </button>
        )}
        {reason && <span data-continuation-resume-reason="" title={reason.hint}>{reason.text}</span>}
        {offerOnline && (
          <button type="button" data-continuation-resume="online" className={SECONDARY} title={t("delegation.cont.offlineHint")}
            onClick={() => void bringOnline()}>
            {t("delegation.cont.bringOnline")}
          </button>
        )}
        {tracked && (tracked.action.kind === "resumeContinuation" ? (
          <button type="button" data-continuation-resume="check" disabled={busy} className={SECONDARY} onClick={() => void check()}>
            {t("delegation.cont.checkResult")}
          </button>
        ) : <span data-continuation-resume-reason="">{t("delegation.cont.otherPending")}</span>)}
        {r !== undefined && !tracked && !decidable && (
          <button type="button" data-continuation-resume="recheck" disabled={busy} className={SECONDARY} onClick={() => setGate((n) => n + 1)}>
            {t("delegation.cont.recheck")}
          </button>
        )}
        {tracked && tracked.action.kind === "resumeContinuation" && !note && <span role="status" className="text-warn-text">{t("delegation.cont.allowUnknown")}</span>}
        {note && <span role="status" className={GOOD.has(note) ? "text-ok-text" : "text-warn-text"}>{t(note, { name })}</span>}
      </div>
      {denying && canDeny && (
        <div className="flex flex-col gap-1" data-continuation-deny="">
          <label className="text-subtle" htmlFor={`cont-deny-${d.askId}`}>{t(paused ? "delegation.cont.stopReason" : "delegation.cont.denyReason")}</label>
          <textarea id={`cont-deny-${d.askId}`} value={denyReason} maxLength={200} rows={2} onChange={(e) => setDenyReason(e.target.value)}
            className="w-full resize-none rounded-md border border-border bg-transparent px-2 py-1 text-xs text-foreground" />
          <div className="flex items-center gap-2">
            <button type="button" data-continuation-resume="denyConfirm" disabled={busy || !trimmed} onClick={() => void decide("deny")}
              className={`${BUTTON} bg-danger-solid text-on-accent`}>{t(paused ? "delegation.cont.stopConfirm" : "delegation.cont.denyConfirm")}</button>
            <button type="button" onClick={() => { setDenying(false); setDenyReason(""); }} className={`${BUTTON} text-muted`}>{t("delegation.cont.cancel")}</button>
            <span className="ml-auto text-subtle tabular-nums">{trimmed.length}/200</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** A stable snapshot for useSyncExternalStore: the fencing action id, or "". */
function pendingKey(host: string, projectId: string | null, askId: string): string {
  return pendingResume(host, projectId, askId)?.action.actionId ?? "";
}
