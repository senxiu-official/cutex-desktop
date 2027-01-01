// Requester side of a delegation (委托): the `agent_delegate` call rendered as one live line —
// ⇄ 委托 [avatar] Helper · model  #3 title  ● 运行中 · 12s ▸ — plus a second line while it is held
// (queue position / what it waits for). While it runs the title gives way to the target's live
// activity line. Expanded: brief, progress notes, questions, the result, actions. The state comes
// from lib/delegationStore through selectors (MemoEntry only re-renders on entry changes), else
// from what the transcript says (purged delegations).
import { ultrafastReceiptOf } from "../lib/ultrafastReceipt";
import { cardReadsContinuation, useRowWithFacts } from "../lib/continuationReads";
import { useHostAccess } from "../lib/hostAccess";
import { UltrafastReceiptLine } from "./UltrafastReceipt";
import { AgentProfileChip } from "./AgentProfileChip";
import { ClampBox } from "./ClampBox";
import { DelegationMarkdown } from "./DelegationMarkdown";
import { useDelegationTextSource, type DelegationTextSource } from "../lib/delegationTextSource";
import { Icon } from "@cutex-desktop/ui-icons";
import { ForwardedCount, ForwardedRefs } from "./ForwardedImages";
import { statusWords } from "../lib/delegationStatusWords";
import { forwardedRefsOf } from "../lib/taskRows";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AskAnswerPage } from "../../../shared/ipc";
import { asCrossHost } from "../../../shared/crossHost";
import { useI18n } from "../i18n";
import { ARMED_FRAME } from "../lib/armedConfirm";
import { contextMenu, openMenuFrom } from "../lib/contextMenu";
import { ownStepOf } from "../lib/activityOpen";
import { ActivityStepChip } from "./ActivityStepChip";
import { attemptSeconds, delegateCallOf, delegationActions, delegationCanResume, delegationStatus, formatSpan, NO_DELEGATION_ACTIONS, openContinuationWait, peerPartyText, requesterSession, stopPending, waitSeconds, type DelegationStatus } from "../lib/delegations";
import { canEndDelegationFollowUp, delegationMenu, endFollowUpShown, runDelegationCommand, runEndFollowUp } from "../lib/delegationMenu";
import { delegationApi, hasDelegationViews, loadCardDelegation, loadDelegationDetail, useDelegations } from "../lib/delegationStore";
import { deferWithUndo } from "../lib/undoToast";
import { hostKey } from "../lib/hostKeys";
import { useAgentNames, useAgentProfile, useCardDelegation, useDelegationContext, useOwnerSteered, useResolvedAskId } from "../lib/delegationsView";
import { OwnerSteeredBadge } from "./DelegationComposer";
import { focusTurn } from "../lib/focusRequest";
import { useP2Access } from "../lib/p2Access";
import type { RawItem } from "../lib/timeline";
import { useNow } from "../lib/time";
import { featuresOf, useApp } from "../store";
import { useConvHost } from "../lib/conversationScope";
import { providerLimitWait } from "../lib/continuationWait";
import { continueClock } from "../lib/quotaContinue";
import { gateClosed, gateClosedCause, useDelegationQuota } from "../lib/delegationHoldText";
import type { AskQuestion, AskSummary } from "../../../shared/ipc";
import { DelegationHops, DelegationStatusMark, DelegationTag } from "./DelegationParts";
import { DelegationStatusMarkFor } from "./DelegationStatusMarkFor";
import { PeerParty } from "./PeerParty";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { DelegationPeerSection } from "./DelegationPeer";
import { DelegationReviewActions } from "./DelegationReview";
import { ArmedButton } from "./ArmedButton";
import { DelegationContinuationAllow } from "./DelegationContinuationAllow";
import { SelectionActions, SelectionSourceScope } from "./SelectionActions";
import type { SelectionAttribution } from "../lib/selectionMenu";
import { Who } from "./Parties";
import { EntityMention } from "./EntityIcon";
import { tNodes } from "../lib/textNodes";
import { useHoverCard } from "../lib/hoverCard";
import { HoverPreview } from "./HoverCard";
import { rawIdTitle, useModelName } from "../lib/modelDisplay";
import { DelegationEndingSection, EndingBy, mayHaveEnding, useDelegationEnding, useEndingRequest } from "./DelegationEnding";
import { requestPrefetch } from "../lib/conversationPrefetch";
import { DelegationContextLines } from "./DelegationContext";

const NO_NOTES: { text: string; at: string }[] = [];
const NO_QUESTIONS: AskQuestion[] = [];
/** The action row's buttons (the armed face keeps this shape). */
const ACTION_SHAPE = "rounded-md px-2 py-0.5 text-xs";
const ACTION_IDLE = "text-muted hover:bg-surface-2 hover:text-foreground";
const ACTION_IDLE_DANGER = "text-muted hover:bg-surface-2 hover:text-danger";
/** 「放弃这个委托？再左键点击一次确认」 / "Abandon this delegation? Click again to confirm" (no space after full-width marks). */
const armedHint = (question: string, again: string) => `${question}${/[　-〿！-／：-？]$/.test(question) ? "" : " "}${again}`;

/** Running / waiting time after the status word. */
function statusTime(d: AskSummary, status: DelegationStatus, now: number): string | null {
  if (status.key === "running" || status.key === "question" || status.key === "answered" || status.key === "accepted") {
    const s = attemptSeconds(d.attempt, now);
    return s === null ? null : formatSpan(s);
  }
  return null;
}

/** Plain question text out of a cutex question record's `questions` (native request shape). */
function questionText(q: AskQuestion): string {
  const list = Array.isArray(q.questions) ? q.questions : [q.questions];
  return list
    .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? String((x as { question?: unknown }).question ?? (x as { header?: unknown }).header ?? "") : ""))
    .filter(Boolean)
    .join("\n");
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-2 first:mt-0">
      <div className="mb-0.5 text-caption/[inherit] text-subtle">{title}</div>
      {children}
    </div>
  );
}

/** "查看完整": the answer, page by page (8 KiB each), from `hostId` (the card's host). */
function FullAnswer({ askId, hostId, source }: { askId: string; hostId: string; source: DelegationTextSource | null }) {
  const { t } = useI18n();
  const [pages, setPages] = useState<AskAnswerPage[]>([]);
  const [loading, setLoading] = useState(false);
  const next = pages.length ? pages[pages.length - 1]!.nextCursor : 0;
  const load = async () => {
    if (next === null) return;
    setLoading(true);
    try {
      const page = await delegationApi(hostId).askAnswer(askId, next || undefined);
      if (page) setPages((p) => [...p, page]);
    } finally {
      setLoading(false);
    }
  };
  if (!pages.length)
    return (
      <button onClick={() => void load()} disabled={loading} className="mt-1 text-accent hover:underline disabled:opacity-50">
        {t("delegation.viewFull")}
      </button>
    );
  return (
    <div className="mt-1">
      <DelegationMarkdown text={pages.map((p) => p.text).join("")} source={source} />
      {next !== null && (
        <button onClick={() => void load()} disabled={loading} className="mt-1 text-accent hover:underline disabled:opacity-50">
          {t("delegation.loadMore")}
        </button>
      )}
    </div>
  );
}

/** "查看完整" of a brief that cutex stored as an artifact (too long for the call's text). */
function FullBrief({ artifactId, hostId, source }: { artifactId: string; hostId: string; source: DelegationTextSource | null }) {
  const { t } = useI18n();
  const [text, setText] = useState<string | null>(null);
  if (text !== null) return <DelegationMarkdown text={text} source={source} />;
  return (
    <button onClick={() => void delegationApi(hostId).artifact(artifactId).then((a) => setText(a ? (a.encoding === "utf8" ? a.content : "") : ""))} className="mt-1 text-accent hover:underline">
      {t("delegation.viewFull")}
    </button>
  );
}

/**
 * The delegation's body: brief, progress notes, questions, the peer section, the result, actions.
 * `host`: the host whose record `d` is (the timeline card: the open agent's; the side detail: its
 * binding's). `here`: the session whose timeline shows it (its own card jump is left out of ⋯).
 * `layout`: "card" = under the timeline line (indented, capped); "side" = the right-side detail.
 */
export function DelegationDetailBody({ d, brief, here, host, layout = "card", images = [] }: { d: AskSummary; brief: string | null; here: string | null; host: string; layout?: "card" | "side"; /** Owner images the call forwarded (its own card only). */ images?: readonly string[] }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  // The record's host, not the focus host: two hosts may run different cutex releases.
  const views = useApp((s) => hasDelegationViews(featuresOf(s, host)));
  const key = hostKey(host, d.askId);
  const liveNotes = useDelegations((s) => s.progress[key] ?? NO_NOTES);
  const liveQuestions = useDelegations((s) => s.questions[key] ?? NO_QUESTIONS);
  const detail = useDelegations((s) => s.details[key]);
  useEffect(() => {
    if (d.revision >= 0) void loadDelegationDetail(host, d.askId);
  }, [host, d.askId, d.revision]);
  const notes = useMemo(() => {
    const seen = new Set<string>();
    return [...(d.attempt?.progress ?? []), ...liveNotes].filter((n) => (seen.has(n.at + n.text) ? false : (seen.add(n.at + n.text), true)));
  }, [d.attempt?.progress, liveNotes]);
  const questions = useMemo(() => {
    const byId = new Map<string, AskQuestion>();
    for (const q of [...(detail?.questions ?? []), ...liveQuestions]) byId.set(q.questionId, { ...byId.get(q.questionId), ...q });
    return [...byId.values()];
  }, [detail?.questions, liveQuestions]);
  // Reported by the two ArmedButtons: the card frame turns red while one is armed.
  const [stopArmed, setStopArmed] = useState(false);
  const [abandonArmed, setAbandonArmed] = useState(false);
  // users-p2-access: a non-owner sees the commands only with send (lib/p2Access).
  const commands = useP2Access(host).delegations;
  const quotaRetry = providerLimitWait(d.continuationWait);
  const can = commands ? delegationActions(d) : NO_DELEGATION_ACTIONS;
  const followUpOk = useApp((s) => canEndDelegationFollowUp(featuresOf(s, host)));
  const followUpShown = useApp((s) => endFollowUpShown(featuresOf(s, host)));
  // 结束跟进 clicked at this revision: its button is gone until the record changes (or 撤销).
  const [endingAt, setEndingAt] = useState<number | null>(null);
  // owner 2026-12-05 (「二次确认太过分」): one click, 撤销 in the toast. Ending follow-up cannot be taken back, so it is
  // sent only when the toast goes, for the record as it is then: one that settled meanwhile (answered, closed, its stop
  // confirmed) no longer offers it, and nothing is sent.
  const endFollowUp = () => {
    setEndingAt(d.revision);
    deferWithUndo(t("undoToast.endedFollowUp"), async () => {
      const latest = useDelegations.getState().byKey[hostKey(host, d.askId)] ?? d;
      if (delegationActions(latest).endFollowUp) await runEndFollowUp(host, latest, t);
    }, () => setEndingAt(null));
  };
  const targetName = d.remote ? peerPartyText(d.remote.targetName || d.targetName, d.target, d.remote.label) : d.targetName ?? nameOf(d.target);
  const requester = requesterSession(d.requester);
  // Whose words each text is, for its links (lib/delegationTextSource): the brief the requester's, the rest the handler's.
  const askerSource = useDelegationTextSource(d, host, "requester");
  const handlerSource = useDelegationTextSource(d, host, "handler");
  const artifact = detail?.body?.textArtifact ?? null;
  const took = attemptSeconds(d.attempt, Date.now());
  const answerMeta = [detail?.answer?.bytes ? `${Math.max(1, Math.round(detail.answer.bytes / 1024))} KB` : null, took !== null && d.execution === "answered" ? t("delegation.took", { t: formatSpan(took) }) : null].filter(Boolean).join(" · ");
  const armed = stopArmed || abandonArmed;
  // Whose words the selection menu asks about (not the conversation this card sits in, review 2026-11-25 P1): the brief
  // is the requesting agent's (the owner's or a peer's: ambiguous, only 复制); the result is the target's, at the turn it
  // ran in (a mirror of another host: only 复制). Both are agents of the record's host.
  const briefSource: SelectionAttribution = requester ? { hostId: host, sessionId: requester } : "copy";
  const resultSource: SelectionAttribution = d.remote ? "copy" : { hostId: host, sessionId: d.target, turnId: d.attempt?.turnId ?? null };
  // Its target is an agent of the open agent's host (not the focus host's).
  const openTarget = () => (views && d.attempt?.turnId ? focusTurn(d.target, d.attempt.turnId, host) : void useApp.getState().select(d.target, host));
  const button = `${ACTION_SHAPE} ${ACTION_IDLE}`;
  return (
    <div className={`message-body ${layout === "card" ? "mt-1 ml-5 max-w-[85%]" : ""} rounded-xl border px-3 py-2 text-xs transition-colors ${armed ? ARMED_FRAME : "border-transparent bg-surface"}`}>
      {/* The side detail (opened from the 需要你 strip, a queue row, a list): the owner review on top. The card has it under its line. */}
      {layout === "side" && <DelegationReviewActions d={d} host={host} variant="side" />}
      <OwnStep d={d} host={host} />
      <GateClosedHint d={d} />
      {/* 自动继续已到期: why, and 允许继续 when cutex allows it (owner 2026-11-25). */}
      <DelegationContinuationAllow d={d} host={host} />
      {/* No handler-wide quota history here (2026-11-25): QuotaContinueView.last belongs to the handler, not to this
          delegation or its attempt; an undelivered ask once showed the handler's week-old 「已发送」. The ask's own hold
          text (GateClosedHint, the status line) is what applies. */}
      {brief && (
        <Section title={t("delegation.brief")}>
          <SelectionSourceScope source={briefSource}>
            <div className={`${layout === "card" ? "max-h-48 overflow-y-auto" : ""} text-ui/[inherit]`}>
              {/* Written by the requester: its links resolve in the requester's workspace when both are this host's agents, else inert (components/DelegationMarkdown). */}
              <DelegationMarkdown text={brief} source={askerSource} />
            </div>
            {artifact && <FullBrief artifactId={artifact} hostId={host} source={askerSource} />}
          </SelectionSourceScope>
          {here && images.length > 0 && <ForwardedRefs refs={images} hostId={host} sessionId={here} />}
        </Section>
      )}
      {notes.length > 0 && (
        <Section title={t("delegation.progress")}>
          <ul className="flex flex-col gap-0.5 text-muted">
            {notes.map((n) => (
              <li key={n.at + n.text} className="flex gap-2">
                <span className="shrink-0 text-subtle tabular-nums">{n.at.slice(11, 16)}</span>
                <span className="selectable min-w-0 flex-1" data-delegation-progress-text=""><DelegationMarkdown text={n.text} compact preview source={handlerSource} /></span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {questions.length > 0 && (
        <Section title={t("delegation.questions")}>
          {questions.map((q) => (
            <div key={q.questionId} className="flex gap-2">
              <span className="selectable min-w-0 flex-1" data-delegation-question-text=""><DelegationMarkdown text={questionText(q)} compact source={handlerSource} /></span>
              <span className={`min-w-0 max-w-[40%] ${q.state === "open" ? "text-warn" : "text-subtle"}`}>
                {q.state !== "open" ? t("delegation.question.resolved") : q.route === "owner" || q.routedToOwnerAt ? t("delegation.question.owner") : requester ? tNodes(t, "delegation.question.requester", { name: <EntityMention entity={{ kind: "agent", id: requester, name: nameOf(requester) }}>{nameOf(requester)}</EntityMention> }) : t("delegation.question.requester", { name: t("delegation.you") })}
              </span>
            </div>
          ))}
        </Section>
      )}
      <DelegationPeerSection d={d} hostId={host} detail={layout === "side"} />
      {/* r295: how it ended or failed (who / what and why), when the host records it. */}
      <DelegationEndingSection d={d} host={host} />
      {detail?.incomingDispositions?.map(item => (
        <div key={item.deliveryId} className="mt-1 text-caption text-muted" data-incoming-disposition={item.deliveryId}>
          {item.incomingDisposition === "abandoned" ? t("conversation.incoming.abandoned") : item.incomingDisposition}
          <span className="ml-1 select-text break-all">{item.answerId ?? item.deliveryId}</span>
        </div>
      ))}
      {/* Modules' lines beside the result (delegation.context, §34): the agenda it is filed under. */}
      <DelegationContextLines hostId={host} askId={d.askId} projectId={d.projectId ?? null} place={layout === "side" ? "detail" : "card"} />
      {(d.answerPreview || d.answerId) && (
        <div data-delegation-result-section="" className="scroll-mt-2">
        <Section title={t("delegation.result")}>
          <SelectionSourceScope source={resultSource}>
            {/* Markdown like the brief (owner 2026-12-20): only what is whole, nothing fetched (components/DelegationMarkdown), folded by height. */}
            {d.answerPreview && (
              <SelectionActions data-delegation-result="" className="selectable text-ui/[inherit]">
                <ClampBox lines={12} resetKey={d.answerPreview}><DelegationMarkdown text={d.answerPreview} preview source={handlerSource} /></ClampBox>
              </SelectionActions>
            )}
            {answerMeta && <div className="mt-0.5 text-caption/[inherit] text-subtle">{answerMeta}</div>}
            {d.answerId && <FullAnswer askId={d.askId} hostId={host} source={handlerSource} />}
          </SelectionSourceScope>
        </Section>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-border/60 pt-1.5">
        {/* Stop / 放弃 arm in place (ArmedButton: same button, floating hint), so nothing in the row moves. */}
        {!d.remote && (
          <button className={button} onClick={openTarget}>
            {t("delegation.open", { name: targetName })}
          </button>
        )}
        {can.stop && (
          <ArmedButton shape={ACTION_SHAPE} idle={ACTION_IDLE_DANGER} hint={armedHint(t("delegation.stopConfirm"), t("delegation.again"))} onArmedChange={setStopArmed} resetKey={d.revision} testId="delegation-stop" onConfirm={() => void runDelegationCommand(host, d, "cutex/ask/stop", t)}>
            {t("delegation.stop")}
          </ArmedButton>
        )}
        {/* 结束等待并继续 lets the delegated work go on: one click (confirm by risk). */}
        {commands && delegationCanResume(d) && (
          <button className={button} title={t(quotaRetry ? "delegation.cont.retryHint" : "delegation.resumeWaitHint")} data-testid="delegation-resume" onClick={() => void runDelegationCommand(host, d, "cutex/ask/resume", t)}>
            {t(quotaRetry ? "delegation.cont.retryNow" : "delegation.resumeWait")}
          </button>
        )}
        {can.retry && (
          <button className={button} onClick={() => void runDelegationCommand(host, d, "cutex/ask/retry", t)}>
            {t("delegation.retry")}
          </button>
        )}
        {can.accept && (
          <button className={button} onClick={() => void runDelegationCommand(host, d, "cutex/ask/close", t, "accepted")}>
            {t("delegation.accept")}
          </button>
        )}
        {can.abandon && (
          <ArmedButton shape={ACTION_SHAPE} idle={ACTION_IDLE_DANGER} hint={armedHint(t("delegation.abandonConfirm"), t("delegation.again"))} onArmedChange={setAbandonArmed} resetKey={d.revision} testId="delegation-abandon" onConfirm={() => void runDelegationCommand(host, d, "cutex/ask/close", t, "abandoned")}>
            {t("delegation.abandon")}
          </ArmedButton>
        )}
        {/* 结束跟进 (N1/N2): stop waiting; nothing already sent is stopped. Greyed with the reason on an older host. */}
        {can.endFollowUp && followUpShown && endingAt !== d.revision && (
          <button className={button} disabled={!followUpOk} title={followUpOk ? t("followUp.confirm") : t("followUp.oldHost")} data-testid="delegation-end-follow-up" onClick={endFollowUp}>
            {t("followUp.end")}
          </button>
        )}
        <button className={`${button} ml-auto`} title={t("delegation.more")} aria-label={t("delegation.more")} onClick={(e) => openMenuFrom(e.currentTarget, delegationMenu(d, t, nameOf, { host, here, views }))}>
          <Icon name="more" />
        </button>
      </div>
    </div>
  );
}

/** The live activity line of the target (host feed) while the delegation runs. */
function useTargetActivity(targetId: string, running: boolean): string | null {
  return useApp((s) => (running ? (s.activity[targetId]?.text ?? null) : null));
}

export function DelegationCard({ item, sessionId }: { item: RawItem; sessionId: string }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const call = useMemo(() => delegateCallOf(item)!, [item]);
  // The call result may carry the short form (`ask-123456`, cutex task 06): the store's full id when known.
  const askId = useResolvedAskId(call.askId!);
  const { d: row, live } = useCardDelegation(askId, call, sessionId);
  const [open, setOpen] = useState(false);
  const nameOf = useAgentNames();
  const host = useConvHost();
  // r357: the tree node's facts (the light ask row lacks them) for its status line (lib/continuationReads). Opened, a
  // paused row the owner may continue is read by its 允许继续 card, which leaves that read for the status line: no
  // second read (review fd5250142 P3-1; the same rule as the detail header, modules/delegations/DetailView).
  const access = useHostAccess(host);
  const cardReads = open && cardReadsContinuation(row, access.isOwner);
  const d = useRowWithFacts(host, row, !cardReads);
  const views = useApp((s) => hasDelegationViews(featuresOf(s, host)));
  const status = delegationStatus(d, useDelegationContext()(d));
  const running = status.key === "running" || status.key === "question";
  const now = useNow(running || status.glyph === "hollow");
  const activity = useTargetActivity(d.target, running && !d.remote);
  // Opened: its target's conversation is read ahead of 打开对方 (lib/conversationPrefetch); a peer's is not here.
  useEffect(() => { if (open && d.target && !d.remote) requestPrefetch(host, d.target, "link"); }, [open, d.target, d.remote, host]);
  const profile = useAgentProfile(d.remote ? null : d.target || null);
  const modelName = useModelName();
  // The attempt model by the target profile's entry names (lib/modelDisplay); else the profile name.
  const model = d.attempt?.model ? modelName(d.attempt.model, null, profile) : profile;
  const targetName = d.remote ? peerPartyText(d.remote.targetName || d.targetName, d.target, d.remote.label)
    : d.targetName ?? (d.target ? nameOf(d.target) : (call.targetName ?? ""));
  // A yielded wait (r290 P14) is not a hold: its own words (等待中 · 约 14:15 继续) stay.
  const held = !d.closed && !stopPending(d) && !!d.hold && (d.execution === "queued" || d.execution === "admitted") && !openContinuationWait(d);
  // Held: the word on the right says 排队中 / 等待继续 / 需要你处理 (will it clear by itself, W6a); the line says what for.
  const shown: DelegationStatus = held && status.key !== "question" && !gateClosed(d) ? { ...status, key: heldWord(status), n: undefined } : status;
  const time = statusTime(d, status, now);
  const tools = running && typeof d.attempt?.activity?.toolCalls === "number" ? t("delegation.tools", { n: d.attempt.activity.toolCalls }) : null;
  const line = running ? (activity ?? d.attempt?.activity?.line ?? null) : null;
  const title = d.title || call.title || call.brief || "";
  const waited = held && d.createdAt ? formatSpan(waitSeconds(d, now) ) : null;
  const ownerSteered = useOwnerSteered(askId, live && !!d.answerId);
  // Hover (owner 2026-12-02): who · state, the title and the brief's first lines in the app's float, not an OS tooltip
  // holding the whole brief. Off while the card is open (its body shows the brief in full).
  const [hover, hoverCard] = useHoverCard((close) => (
    <HoverPreview
      testId={askId}
      head={<>
        <span className="inline-flex min-w-0 shrink">{d.remote ? <PeerParty text={targetName} label={d.remote.label} size={20} instanceId={asCrossHost(d.crossHost)?.peer.instanceId} peerId={d.remote.peerId} sessionId={d.target} hostId={host} /> : <Who id={d.target || null} name={targetName} size={20} />}</span>
        <span className="ml-auto flex min-w-0 shrink-0 items-center"><DelegationStatusMark status={shown} name={targetName} trailing={time} /></span>
      </>}
      title={title}
      text={call.brief && call.brief !== title ? call.brief : null}
      onOpen={() => { close(); userToggle(() => setOpen(true)); }}
    />
  ), { disabled: open, label: title || t("delegation.label") });
  return (
    <div className="my-0.5 min-w-0 max-w-full" data-ask-id={askId} data-delegation-card="" onContextMenu={contextMenu(() => delegationMenu(d, t, nameOf, { host, here: sessionId, views }))}>
      <button {...hover} onClick={() => userToggle(() => setOpen(!open))} className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md text-left text-xs text-muted hover:text-foreground">
        <Icon name="delegation" className="shrink-0 text-subtle" />
        {/* agent_create with a task (owner 2026-12-18): the card says the agent was created for it. */}
        {call.createdAgent
          ? <span className="shrink-0" data-tip={t("delegation.createdHint", { name: targetName })} data-delegation-created="">{t("delegation.labelCreated")}</span>
          : <span className="shrink-0">{t("delegation.label")}</span>}
        <span className="inline-flex min-w-0 max-w-[30%] shrink-0">{d.remote ? <PeerParty text={targetName} label={d.remote.label} size={16} instanceId={asCrossHost(d.crossHost)?.peer.instanceId} peerId={d.remote.peerId} sessionId={d.target} hostId={host} /> : <Who id={d.target || null} name={targetName} size={16} />}</span>
        {/* The attempt's model as text; without one, the target's profile as its own chip (owner 2026-12-11: never plain text after the name). */}
        {d.attempt?.model && model ? <span className="min-w-0 max-w-[25%] truncate text-subtle" title={rawIdTitle(d.attempt.model, model)}>· {model}</span>
          : profile ? <span className="inline-flex min-w-0 max-w-[25%] shrink-0"><AgentProfileChip profile={profile} hostId={host} /></span> : null}
        <DelegationTag askId={askId} />
        <ForwardedCount item={item} />
        {/* Held (queued, waiting for quota …): why, on the card's one line — a second line under it went again when the
            delegation started and the history above jumped (owner 2026-10-24). The title stays on hover. */}
        {held && status.key !== "question" ? (
          <span data-delegation-hold="" className={`min-w-0 truncate ${status.dangerText ? "text-danger" : "text-subtle"}`}>
            {(status.key === "quota" || gateClosedCause(d) === "quota") && d.target ? <QuotaHoldLine host={host} d={d} waited={waited} /> : <DelegationHoldLine status={status} name={targetName} waited={waited} />}
          </span>
        ) : line ? (
          <span className="min-w-0 truncate text-subtle">
            {line}
            {tools && <span className="ml-1.5">· {tools}</span>}
          </span>
        ) : (
          <span className="min-w-0 truncate text-foreground">
            {title}
          </span>
        )}
        <span className={`ml-auto flex min-w-0 items-center gap-1.5 pl-2 ${status.key === "providerLimit" ? "max-w-[62%] shrink-0" : "max-w-[45%]"}`}>
          <DelegationHops hops={d.hops} />
          {!live && <span className="truncate text-subtle">{t("delegation.snapshot")}</span>}
          {ownerSteered && <OwnerSteeredBadge />}
          {live || d.revision >= 0 || status.key !== "queued" ? <DelegationStatusMarkFor status={shown} name={targetName} trailing={time} error={d.attempt?.lastError ?? d.remote?.lastError} ask={d.remote ? undefined : { hostId: host, askId }} /> : null}
          {/* r295: who or what ended it (closed without an answer, or its attempt failed), beside the status word. */}
          {live && mayHaveEnding(d) && <CardEndingBy d={d} host={host} targetName={targetName} />}
          {open ? <Icon name="expand" className="shrink-0" /> : <Icon name="collapsed" className="shrink-0" />}
        </span>
      </button>
      {/* Delegating to a wider target waits for the owner first (cutex pendingReview): decide it here. */}
      <DelegationReviewActions d={d} host={host} variant="card" />
      {/* agent_create with a task whose account is 总是极速 in the project: whether 极速 went on (lib/ultrafastReceipt). */}
      {call.createdAgent && ultrafastReceiptOf(item) && <UltrafastReceiptLine receipt={ultrafastReceiptOf(item)!} />}
      {!open && d.remote && <DelegationPeerSection d={d} hostId={host} compact />}
      {!open && <div className="ml-5"><GateClosedHint d={d} /></div>}
      {open && !live && <button className="ml-5 text-xs text-muted hover:text-foreground" onClick={() => {
        void loadCardDelegation(host, askId, sessionId, true);
      }}>{t("chat.retry")}</button>}
      {open && <DelegationDetailBody d={d} brief={call.brief} here={sessionId} host={host} images={forwardedRefsOf(item)} />}
      {hoverCard}
    </div>
  );
}

/**
 * blocked(quota), W1: 额度用完 — with a time only when cutex has a pending continuation (预计 HH:MM 尝试继续; an estimate:
 * 重置时间未知，预计 HH:MM 检查). The hover says what happens then: a queued delegation goes back in the queue, a running one's
 * agent gets one 「继续」.
 */
function QuotaHoldLine({ host, d, waited }: { host: string; d: AskSummary; waited: string | null }) {
  const { t, locale } = useI18n();
  const now = useNow(false);
  const pending = useDelegationQuota(host, d)?.pending;
  const clock = pending?.at ? continueClock(pending.at, now, locale) : "";
  const word = !clock ? t("delegation.status.quota") : pending?.estimated ? t("delegation.status.quotaEstimated", { at: clock }) : t("delegation.status.quotaAt", { at: clock });
  return (
    <>
      <span title={clock ? t(d.execution === "queued" ? "delegation.status.quotaHintQueued" : "delegation.status.quotaHintRunning") : undefined}>{word}</span>
      {waited && <span className="text-subtle"> · {t("delegation.waited", { t: waited })}</span>}
    </>
  );
}

/**
 * The next step this delegation's host names (r295 Z3), when it leads elsewhere: 查看结果 (the result, checked against its
 * answer id) or 查看审批 when no review buttons are shown here. The status word already says the blocker.
 */
function OwnStep({ d, host }: { d: AskSummary; host: string }) {
  const step = ownStepOf(d);
  if (!step) return null;
  return <div className="mb-1" data-delegation-own-step=""><ActivityStepChip step={step} hostId={host} askId={d.askId} title={d.title} blocker={false} /></div>;
}

function GateClosedHint({ d }: { d: AskSummary }) {
  const { t } = useI18n();
  if (!gateClosed(d) || stopPending(d)) return null;
  const cause = gateClosedCause(d);
  return (
    <div className="mt-1 text-caption/[inherit] text-subtle" data-delegation-gate-hint="">
      {t("delegation.gateClosedHint" as Parameters<typeof t>[0])}
      {cause ? <> · {t((cause === "quota" ? "delegation.status.quota" : "delegation.gateClosedServerError") as Parameters<typeof t>[0])}</> : null}
    </div>
  );
}

function DelegationHoldLine({ status, name, waited }: { status: DelegationStatus; name: string; waited: string | null }) {
  const { t } = useI18n();
  return (
    <>
      {statusWords(t, status, name)}
      {waited && <span className="text-subtle"> · {t("delegation.waited", { t: waited })}</span>}
    </>
  );
}

/** The card's right-hand word for a held delegation: offline clears by itself, a peer problem or 需要你处理 does not. */
function heldWord(status: DelegationStatus): DelegationStatus["key"] {
  if (status.key === "needsAction" || status.key === "waiting") return status.key;
  if (status.key === "offline") return "waiting";
  return status.dangerText ? "needsAction" : "queued";
}

/** A collapsed card's 「由 X」: its detail is read only while the card is on screen (lib/endingLoader bounds it). */
function CardEndingBy({ d, host, targetName }: { d: AskSummary; host: string; targetName: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEndingRequest(host, d, ref);
  const { notices, ending } = useDelegationEnding(host, d);
  return <span ref={ref} className="inline-flex min-w-0" data-card-ending="">{ending && <EndingBy notice={ending} notices={notices} targetName={targetName} className="max-w-[12em]" />}</span>;
}
