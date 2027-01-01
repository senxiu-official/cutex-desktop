// Queue panel section 待处理委托 (slot 1 of QueuePanel `sections`): delegations to this agent that
// have not started yet (owner review, queued, admitted), plus provider-limit waits. Row: ↙ Lead · #3 title · 排队第 1 位; one
// waiting for the owner's review has 批准 / 拒绝 before its status (components/DelegationReview). The tag
// opens its detail on the right side; right click = the delegation menu (跳到委托卡片). With cutex admission-order the
// rows of delegations in the admission list are rendered in the merged queue list (QueuePanel
// `ordered`, DelegationRow); this section keeps only the pending ones that list does not have.
import { EVENT_ICONS } from "../lib/eventIcons";
import { useRowWithFacts } from "../lib/continuationReads";
import { Icon } from "@cutex-desktop/ui-icons";
import { HoverActions, Rail, RailRow } from "./QueueRail";
import type { AskSummary } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { rowTip, useRowTime } from "../lib/queueRowTime";
import { RowAge } from "./RowFullText";
import { contextMenu } from "../lib/contextMenu";
import { DelegationQuotaRetry } from "./DelegationQuotaRetry";
import { DelegationStallResume } from "./DelegationStallResume";
import { useStallWords } from "../lib/useStallWords";
import { providerLimitWait } from "../lib/continuationWait";
import { delegationMenu } from "../lib/delegationMenu";
import { ownStepOf } from "../lib/activityOpen";
import { ActivityStepChip } from "./ActivityStepChip";
import { delegationStatus, isOwnerRequest, peerSideOf, requesterName, requesterSession } from "../lib/delegations";
import { hasDelegationViews } from "../lib/delegationStore";
import { useAgentHost, useAgentNames } from "../lib/delegationsView";
import { openDelegationDetail } from "../lib/delegationOpen";
import { nextUpDelegationStatus } from "../lib/nextUpDelegation";
import { useApp } from "../store";
import { convFeaturesOf, convViewOf, useConvScope, useConvView, useConvViewHost } from "../lib/conversationScope";
import { ASKS_PAUSE_FEATURE, asksPauseAction } from "../lib/asksPause";
import { asksPausedKeys, STOP_HOLD_FEATURE } from "../lib/stopHold";
import { DelegationStatusMark, DelegationTag } from "./DelegationParts";
import { DelegationReviewActions } from "./DelegationReview";
import { Who } from "./Parties";
import { PeerParty } from "./PeerParty";
import { useProjectPauseBlock } from "../lib/projectPause";
import { requestPrefetch } from "../lib/conversationPrefetch";
import { useEffect } from "react";

export function DelegationRow({ d: row, sessionId, dense = false, children }: { d: AskSummary; sessionId: string; /** 24px row (turn cards). */ dense?: boolean; /** Extra parts before the status mark (e.g. the included-tells chip). */ children?: React.ReactNode }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const conv = useConvScope();
  const views = useApp((s) => hasDelegationViews(convFeaturesOf(conv, s)));
  // The open agent's queue: `d` is its host's record.
  const host = useAgentHost();
  // r357: the tree node's facts (the light ask row lacks them): its words, its condition, 继续 (lib/continuationReads).
  const d = useRowWithFacts(host, row);
  const requester = requesterSession(d.requester);
  // #tag: the detail on the right side; 跳到委托卡片 is in the right-click menu.
  const show = () => openDelegationDetail(host, d.askId, { title: d.title });
  const peer = peerSideOf(d);
  const time = useRowTime(d.createdAt);
  // Registry 2.10: the host's next step when it leads elsewhere (查看结果 / 查看审批 without review buttons here).
  const step = ownStepOf(d);
  const status = nextUpDelegationStatus(delegationStatus(d));
  const quota = providerLimitWait(status.cont);
  // r357 (registry NEXT_UP_DELEGATION_STALL): a stall in plain words and 继续, in place of 等待中.
  const stall = useStallWords(d);
  // 「委托 N」 open: the requesting agent's conversation is read ahead of its open (lib/conversationPrefetch).
  useEffect(() => { if (requester && !peer) requestPrefetch(host, requester, "link"); }, [host, requester, !!peer]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`flex ${dense ? "h-6 pr-1 pl-0.5" : "h-7 px-2"} min-w-0 flex-1 items-center gap-1.5 rounded-lg text-xs text-muted hover:bg-surface-2/60`} onContextMenu={contextMenu(() => delegationMenu(d, t, nameOf, { host, here: sessionId, views }))} data-testid="queue-delegation">
      <EVENT_ICONS.delegation size={13} className="shrink-0 text-accent" data-event-icon="delegation" />
      <span className="inline-flex min-w-0 max-w-[30%] shrink-0">{peer?.side === "requester" ? <PeerParty text={peer.name} label={peer.label} size={16} instanceId={peer.instanceId} peerId={peer.peerId} sessionId={peer.sessionId} hostId={host} /> : isOwnerRequest(d.requester) ? <span className="font-medium text-foreground">{t("delegation.you")}</span> : <Who id={requester} name={requesterName(d.requester) ?? (requester ? nameOf(requester) : null)} size={16} strong />}</span>
      <span className="shrink-0 text-subtle">·</span>
      <DelegationTag askId={d.askId} onJump={show} />
      {/* The title opens the delegation's detail (its whole title and brief), like the #tag; the tip previews it. */}
      <button type="button" onClick={show} className="min-w-0 flex-1 truncate rounded-sm text-left text-sm text-foreground hover:underline focus-visible:outline focus-visible:outline-accent" data-tip={rowTip(d.title, time.exact)} data-tip-overflow="" data-testid="row-text">
        {d.title}
      </button>
      <RowAge age={time.age} exact={time.exact} />
      {children}
      {/* Waiting for this owner's review (local or an incoming cross-host one): 批准 / 拒绝 right here. */}
      <DelegationReviewActions d={d} host={host} variant="row" />
      {step && <ActivityStepChip step={step} hostId={host} askId={d.askId} title={d.title} blocker={false} className="shrink-0" />}
      {/* Registry 1.10: only registered wait words here (自动继续已到期 reads 等待中; lib/nextUpDelegation). */}
      {stall
        ? <span className="min-w-0 max-w-[45%] shrink truncate text-warn-text" data-tip={stall.tip} data-testid="stall-words">{stall.text}</span>
        : <DelegationStatusMark status={status} name={d.targetName ?? nameOf(d.target)} className={quota ? "min-w-0" : "shrink-0"} />}
      {quota && <DelegationQuotaRetry d={d} host={host} />}
      {stall && <DelegationStallResume d={d} host={host} />}
    </div>
  );
}

/** 暂停新委托 (asks-pause-v2): offered while nothing is paused; the paused section has 继续. */
export function PauseAsksButton({ sessionId }: { sessionId: string }) {
  const { t } = useI18n();
  const conv = useConvScope();
  const hostId = useConvViewHost(sessionId);
  const canPause = useApp((s) => convFeaturesOf(conv, s).has(ASKS_PAUSE_FEATURE) && !convViewOf(conv, s, sessionId)?.asksPaused);
  const stopHolds = useApp((s) => convFeaturesOf(conv, s).has(STOP_HOLD_FEATURE));
  if (!canPause) return null;
  return (
    <button onClick={() => void asksPauseAction(() => useApp.getState().pauseAsks(sessionId, hostId))} title={t(stopHolds ? "asksPause.pauseHintStop" : "asksPause.pauseHint")} className="rounded-md px-1.5 py-0.5 text-xs text-muted hover:text-warn" data-testid="asks-pause">
      {t("asksPause.pause")}
    </button>
  );
}

export function DelegationQueueSection({ rows, sessionId, pauseButton = true, railed = false }: { rows: AskSummary[]; sessionId: string; /** false: the merged queue list has 暂停新委托. */ pauseButton?: boolean; /** Turn cards: no header row; ⏳ in the rail, the title as its tooltip. */ railed?: boolean }) {
  const { t } = useI18n();
  if (railed) {
    const title = t("delegation.queueTitle", { n: rows.length });
    return (
      <div role="group" aria-label={title} data-testid="pending-review-section">
        {rows.map((d, i) => (
          <RailRow key={d.askId} rail={<Rail label={title} strip={{ text: t("queue.turn.stripReview"), tone: "muted" }}>{i === 0 && <Icon name="waiting" size="xs" />}</Rail>}>
            <DelegationRow d={d} sessionId={sessionId} dense />
            {i === 0 && pauseButton && (
              <HoverActions>
                <PauseAsksButton sessionId={sessionId} />
              </HoverActions>
            )}
          </RailRow>
        ))}
      </div>
    );
  }
  return (
    <>
      <div className="flex h-6 items-center gap-2 px-2 text-caption/[inherit] text-subtle">
        <span className="flex-1">{t("delegation.queueTitle", { n: rows.length })}</span>
        {pauseButton && <PauseAsksButton sessionId={sessionId} />}
      </div>
      {rows.map((d) => (
        <DelegationRow key={d.askId} d={d} sessionId={sessionId} />
      ))}
    </>
  );
}

/**
 * Section 新委托已暂停 · 继续 (asks-pause-v2): the owner paused new delegations to this agent (暂停新委托).
 * New delegations stay queued until 继续 or the owner's next message. With stop-holds-ridealongs a stop
 * holds them too (`origin: "ownerStop"`, lib/stopHold): 「新委托已随停止暂停 · 继续发送」, the same
 * 继续发送 as the paused queue (queue resume releases the whole stop hold).
 */
export function AsksPausedSection({ sessionId, railed = false }: { sessionId: string; /** Turn cards: ❚❚ in the queue rail column, like the paused divider. */ railed?: boolean }) {
  const { t } = useI18n();
  const pause = useConvView(sessionId, (v) => v?.asksPaused ?? null);
  const hostId = useConvViewHost(sessionId);
  // A project pause shows here as a paused queue too; its resume can't lift it (lib/projectPause: 恢复项目 above).
  const blocked = useProjectPauseBlock(hostId, sessionId);
  if (!pause) return null;
  const keys = asksPausedKeys(pause);
  const resume = keys.resume === "queue" ? () => useApp.getState().resumePaused(sessionId, hostId) : () => useApp.getState().resumeAsks(sessionId, hostId);
  // On the queue's grid: the glyph in the rail column (22px, turn cards) or the heading glyph cell
  // (16px, as QueuePanel's paused heading), the title where every other section's text starts.
  const body = (
    <div className={`flex h-6 min-w-0 flex-1 items-center gap-1.5 pr-1 ${railed ? "pl-0.5" : ""} text-caption/[inherit] text-warn-text`}>
      {!railed && (
        <span className="flex w-4 shrink-0 items-center justify-center self-stretch text-[8px] leading-none" aria-hidden>
          ❚❚
        </span>
      )}
      <span className="min-w-0 flex-1 truncate" title={t(keys.hint)}>
        {t(keys.title)}
      </span>
      <button onClick={() => void asksPauseAction(resume)} disabled={!!blocked} title={blocked ? undefined : t(keys.buttonHint)} data-tip={blocked ?? undefined} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-foreground hover:text-accent disabled:opacity-50 disabled:hover:text-foreground" data-testid="asks-resume">
        {t(keys.button)}
      </button>
    </div>
  );
  return railed ? (
    <RailRow rail={<Rail label={t(keys.title)} className="text-warn-text"><span className="text-[8px] leading-none" aria-hidden>❚❚</span></Rail>} testId="asks-paused" data-origin={pause.origin}>
      {body}
    </RailRow>
  ) : (
    <div className="flex min-w-0 pl-0.5" data-testid="asks-paused" data-origin={pause.origin}>
      {body}
    </div>
  );
}
