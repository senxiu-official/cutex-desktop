// The 委托 status category of one agent (capsule section / status-row chip): its unfinished
// delegations in two groups, 我发出的 and 发给我的. A row is one full-width button (opens the
// delegation's detail on the right side; 跳到委托卡片 / 跳到处理轮次 in its right-click menu) with a sibling 停止; 已结束 · N expands to
// the recent finished ones (same rows, time = when it ended), then a link to the 委托 page.
import { rowPreview } from "../../lib/rowPreview";
import { useSizeFlags, widthBelow } from "../../lib/sizeFlags";
import { Icon } from "@cutex-desktop/ui-icons";
import { useState } from "react";
import type { AskSummary } from "../../../../shared/ipc";
import { DelegationGlyph, DelegationTag, useContinuationText, useWaitText } from "../../components/DelegationParts";
import { DelegationStatusMarkFor } from "../../components/DelegationStatusMarkFor";
import { FinishedFold } from "../../components/FinishedFold";
import { StatusChip, StatusChipWords } from "../../components/StatusChip";
import { useI18n, type Locale } from "../../i18n";
import { ARMED_BUTTON, useArmed } from "../../lib/armedConfirm";
import { contextMenu } from "../../lib/contextMenu";
import { delegationMenu, runDelegationCommand } from "../../lib/delegationMenu";
import { useP2Access } from "../../lib/p2Access";
import { attemptSeconds, delegationActions, delegationStatus, formatSpan, isDelegationRunning, isOwnerRequest, isUnfinished, requesterName, requesterSession, waitSeconds, type DelegationContext } from "../../lib/delegations";
import { hasDelegationViews, resyncDelegations } from "../../lib/delegationStore";
import { useAgentDelegations, useAgentHost, useAgentNames, useDelegationContext, useStatusWord } from "../../lib/delegationsView";
import { formatWhen, useNow } from "../../lib/time";
import { useApp } from "../../store";
import { convFeaturesOf, useConvScope } from "../../lib/conversationScope";
import { services } from "../app";
import type { StatusBarProps } from "../slots";
import { CAPSULE_LINE, CAPSULE_ROW, CAPSULE_ROW_ACTION, CAPSULE_ROW_MAIN, capsuleRowActions } from "../../lib/capsuleRows";
import type { AgentDelegations } from "./useDelegationsStatus";
import { openDelegationDetailHere } from "./refTarget";
import { HiddenUndo } from "../../components/HiddenUndo";
import { hiddenKey, useHiddenRows, visibleRows } from "../../lib/legacyDelivery/hiddenRows";
import { EntityMention } from "../../components/EntityIcon";
import { tNodes } from "../../lib/textNodes";
import { limitRows, MoreRows, useStatusListLimit } from "../../lib/statusListLimit";

/** Time after a row's status: run time while running, since it stopped when interrupted, else how long it has waited. */
function rowTime(d: AskSummary, ctx: DelegationContext, now: number, locale?: Locale): string | null {
  if (locale && !isUnfinished(d)) {
    const at = d.closedAt ?? d.updatedAt;
    return at ? formatWhen(Date.parse(at) / 1000, now, locale) : null;
  }
  if (isDelegationRunning(d, ctx)) {
    const s = attemptSeconds(d.attempt, now);
    return s === null ? null : formatSpan(s);
  }
  // Stopped (被主人停止, runtime restart): since it stopped, not since it was created (owner 2026-10-23).
  const ended = d.execution === "interrupted" ? Date.parse(d.attempt?.endedAt ?? "") : NaN;
  if (Number.isFinite(ended)) return formatSpan(Math.max(0, Math.floor((now - ended) / 1000)));
  return d.createdAt ? formatSpan(waitSeconds(d, now)) : null;
}

function Row({ d, sessionId, mine, summary }: { d: AskSummary; sessionId: string; mine: boolean; summary?: boolean }) {
  const { t, locale } = useI18n();
  const nameOf = useAgentNames();
  const conv = useConvScope();
  const views = useApp((s) => hasDelegationViews(convFeaturesOf(conv, s)));
  const now = useNow(true);
  const ctx = useDelegationContext()(d);
  const status = delegationStatus(d, ctx);
  const word = useStatusWord();
  const target = d.targetName ?? nameOf(d.target);
  const [armed, setArmed] = useArmed();
  const requester = requesterSession(d.requester);
  const other = mine ? (d.targetName ?? nameOf(d.target)) : isOwnerRequest(d.requester) ? t("delegation.you") : (requesterName(d.requester) ?? (requester ? nameOf(requester) : ""));
  // The other party opens its agent (its own hit area in the capsule row; owner 2026-12-07).
  const otherId = mine ? d.target : isOwnerRequest(d.requester) ? null : requester;
  // The open agent's status: `d` is its host's record.
  const host = useAgentHost();
  // users-p2-access: a non-owner stops a delegation only with send (lib/p2Access).
  const can = useP2Access(host).delegations ? delegationActions(d) : { stop: false };
  // The detail on the right side (owner 2026-10-13: no jump into old history); the menu keeps the
  // jumps (跳到委托卡片 also for this agent's own card: the row no longer goes there).
  const show = () => void openDelegationDetailHere(host, d.askId, d.title);
  // lib/capsuleRows: the other party and the status are the meta; 停止 takes their place on hover / focus.
  const swap = can.stop && !armed ? "group-hover/row:hidden group-focus-within/row:hidden" : "";
  return (
    <li data-capsule-row="" className={`${CAPSULE_ROW} gap-1 hover:bg-hover`}>
      <button
        onClick={show}
        onContextMenu={contextMenu(() => delegationMenu(d, t, nameOf, { host, views }))}
        data-tip={[d.title, other, summary && word(status, target)].filter(Boolean).join("\n")}
        className={`${CAPSULE_ROW_MAIN} gap-1.5 group-data-[narrow]/delegations:flex-wrap group-data-[narrow]/delegations:gap-y-0.5 group-data-[narrow]/delegations:py-1`}
      >
        <DelegationTag askId={d.askId} />
        <span className="min-w-0 flex-1 truncate group-data-[narrow]/delegations:basis-1/2">{rowPreview(d.title)}</span>
        {summary ? (
          <span className="shrink-0" role="img" aria-label={word(status, target)}><DelegationGlyph glyph={status.glyph} tone={status.tone} /></span>
        ) : (
          <>
            <span className={`max-w-[5rem] shrink-0 truncate text-caption/[inherit] text-subtle ${swap}`}>{otherId && other ? <EntityMention plain entity={{ kind: "agent", id: otherId, name: other }} hostId={host}>{other}</EntityMention> : other}</span>
            <DelegationStatusMarkFor status={status} name={target} trailing={rowTime(d, ctx, now, locale)} ask={{ hostId: host, askId: d.askId }} className={`max-w-[40%] shrink-0 text-caption/[inherit] tabular-nums group-data-[narrow]/delegations:max-w-full ${swap}`} />
          </>
        )}
      </button>
      {can.stop && (
        <span className={capsuleRowActions(armed)}>
          {armed ? (
            <button className={`${ARMED_BUTTON} shrink-0`} onClick={() => (setArmed(false), void runDelegationCommand(host, d, "cutex/ask/stop", t))}>
              {t("delegation.stop")}
            </button>
          ) : (
            <button onClick={() => setArmed(true)} data-tip={t("delegation.stopConfirm")} className={`${CAPSULE_ROW_ACTION} hover:text-danger`}>
              {t("delegation.stop")}
            </button>
          )}
        </span>
      )}
    </li>
  );
}

const ROW_FLAGS = { narrow: widthBelow(21) };

/** The two groups + the 已结束 fold (recent finished ones inline, then the page). */
export function DelegationsBody({ sessionId, data }: { sessionId: string; data: AgentDelegations }) {
  const [ref, flags] = useSizeFlags(ROW_FLAGS);
  const { t } = useI18n();
  // 隐藏 (lib/hiddenRows): finished rows the owner cleared leave this list (this desktop only; the 委托 page keeps them).
  const host = useAgentHost();
  const hiddenKeys = useHiddenRows((s) => s.keys);
  const last = useHiddenRows((s) => s.last);
  const keyOf = (d: AskSummary) => hiddenKey("ask", host, d.askId);
  const done = visibleRows(data.done, keyOf, hiddenKeys);
  const finished = Math.max(0, data.finished - (data.done.length - done.length));
  const scope = `asks:${host}`;
  // On the agent page's 进展: the first few across both groups, then 「还有 N 条 · 全部 ›」 (lib/statusListLimit).
  const limit = useStatusListLimit();
  const mine = limitRows(data.mine, limit);
  const toMe = limitRows(data.toMe, limit, mine.shown.length);
  const group = (key: "mine" | "toMe", rows: AskSummary[], total: number) =>
    rows.length > 0 && (
      <div key={key}>
        <div data-capsule-line="" className={`${CAPSULE_LINE} h-6`}>
          {t(`delegations.${key}`)} <span className="tabular-nums">{total}</span>
        </div>
        <ul>
          {rows.map((d) => (
            <Row key={d.askId} d={d} sessionId={sessionId} mine={key === "mine"} summary={flags.narrow && limit?.compact} />
          ))}
        </ul>
      </div>
    );
  return (
    <div ref={ref} className="group/delegations" data-narrow={flags.narrow && !limit?.compact ? "" : undefined}>
      {group("mine", mine.shown, data.mine.length)}
      {group("toMe", toMe.shown, data.toMe.length)}
      <MoreRows n={mine.hidden + toMe.hidden} />
      {!limit?.compact && <FinishedFold label={t("delegations.closed", { n: finished })} viewAll={t("delegations.viewAll")} onViewAll={() => services.ui.openPage("delegations.page", { agent: sessionId })}>
        {done.length > 0 && (
          <>
            <ul>
              {done.map((d) => (
                <Row key={d.askId} d={d} sessionId={sessionId} mine={requesterSession(d.requester) === sessionId} />
              ))}
            </ul>
            <button onClick={() => useHiddenRows.getState().hide(done.map(keyOf), scope)} data-tip={t("hide.finishedHint")} data-capsule-line="" className={`${CAPSULE_LINE} gap-1 pl-[1.625rem] hover:bg-hover hover:text-foreground`} data-testid="hide-finished">
              {t("hide.finished", { n: done.length })}
            </button>
          </>
        )}
        {last?.scope === scope && <HiddenUndo scope={scope} n={last.keys.length} />}
      </FinishedFold>}
    </div>
  );
}

/** Header meta: 最久 12m · 2 运行中. */
export function DelegationsMeta({ data }: { sessionId?: string; data: AgentDelegations }) {
  const { t } = useI18n();
  const now = useNow(true);
  const ctxOf = useDelegationContext();
  const all = [...data.mine, ...data.toMe];
  const running = all.filter((d) => isDelegationRunning(d, ctxOf(d))).length;
  const waiting = all.filter((d) => !isDelegationRunning(d, ctxOf(d)) && d.createdAt);
  const oldest = waiting.length ? Math.max(...waiting.map((d) => waitSeconds(d, now))) : null;
  return (
    <>
      {oldest !== null && <span>{t("delegations.oldest", { t: formatSpan(oldest) })}</span>}
      {oldest !== null && running > 0 && <span>·</span>}
      {running > 0 && <span>{t("delegations.running", { n: running })}</span>}
    </>
  );
}

/**
 * The collapsed line: requester side 委托 · Helper 运行中 12s +1 (the first in display order);
 * handler side only: 承接 · Lead 的委托 #3.
 */
export function DelegationLine({ data }: { data: AgentDelegations }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const word = useStatusWord();
  const waitText = useWaitText();
  const ctxOf = useDelegationContext();
  const [first] = data.mine;
  const now = useNow(!!first);
  const firstStatus = first ? delegationStatus(first, ctxOf(first)) : null;
  const cont = useContinuationText(firstStatus?.cont, firstStatus?.wait);
  if (first) {
    const name = first.targetName ?? nameOf(first.target);
    const ctx = ctxOf(first);
    const status = delegationStatus(first, ctx);
    // delegation_await / a yielded wait: what it waits for, never a run time.
    const time = status.cont ? cont.trailing : status.wait ? waitText(status.wait) : rowTime(first, ctx, now);
    return (
      <>
        <span className="text-subtle">{t("delegations.statusTitle")} ·</span> <EntityMention entity={{ kind: "agent", id: first.target, name }}>{name}</EntityMention>{" "}
        <span className="text-subtle">
          {word(status, name)}
          {time && ` ${time}`}
        </span>
      </>
    );
  }
  const [handled] = data.toMe;
  if (!handled) return null;
  const requester = requesterSession(handled.requester);
  const name = isOwnerRequest(handled.requester) ? t("delegation.you") : (requesterName(handled.requester) ?? (requester ? nameOf(requester) : ""));
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span className="truncate">{tNodes(t, "delegations.handling", { name: requester && !isOwnerRequest(handled.requester) ? <EntityMention entity={{ kind: "agent", id: requester, name }}>{name}</EntityMention> : name })}</span>
      <DelegationTag askId={handled.askId} />
    </span>
  );
}

/** Status-row chip (委托 N ▸) with the groups in a panel floating up (placement 输入栏). */
export function DelegationsStatusBar({ sessionId, inline }: StatusBarProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const data = useAgentDelegations(sessionId);
  const host = useAgentHost();
  // Opening re-reads the host's state: a close the event feed missed no longer shows as 待验收.
  const onOpenChange = (v: boolean) => {
    setOpen(v);
    if (v) resyncDelegations(host, sessionId);
  };
  const ctxOf = useDelegationContext();
  const n = data.mine.length + data.toMe.length;
  if (!inline || n === 0) return null;
  const running = [...data.mine, ...data.toMe].some((d) => isDelegationRunning(d, ctxOf(d)));
  return (
    <StatusChip
      open={open}
      onOpenChange={onOpenChange}
      className={running ? "text-accent" : "text-muted"}
      title={t("delegations.count", { n })}
      label={
        <>
          <Icon name="delegation" />
          {/* A narrow status row (lib/statusRow): icon + count. */}
          <StatusChipWords full={t("delegations.count", { n })} short={n} />
        </>
      }
    >
      <div className="flex h-6 items-center gap-1.5 px-2 text-caption/[inherit] text-subtle tabular-nums">
        <DelegationsMeta data={data} />
      </div>
      <DelegationsBody sessionId={sessionId} data={data} />
    </StatusChip>
  );
}
