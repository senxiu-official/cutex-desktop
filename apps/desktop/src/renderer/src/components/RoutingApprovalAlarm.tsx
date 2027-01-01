// A routing-approval alarm (lib/alarmText routingApprovalAlarm) as one compact row: 复审路由待批 · requester → target ·
// the brief's first sentence. Opened: the whole brief preview, the decision (components/RoutingReview RoutingDecision,
// when this host offers routing reviews) and links to the delegation and the approvals page. Names come from this
// host's sidebar; an id on another host stays an id.
// Owner 2026-12-05: the row read 「复审路由待批 · Director 指派且主人已批准实施」 as one sentence after the Director had
// approved it. The row now says the review's state from its record (decided: by whom — the Director by name, or you;
// pending in a project with a Director seated: grey 「等 Director 处理」, lib/approvalTier), and the requester's brief
// is quoted as theirs (「…」 on the row; 「X 写道：」 and a quote block opened).
import { useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import type { UpgradeApprovalRead } from "../../../shared/delegationUpgradePreview";
import { routingForDirector, directorProjects } from "../lib/approvalTier";
import { useConvHost } from "../lib/conversationScope";
import { viewRow } from "../lib/viewHost";
import { firstSentence, askIdOf, type RoutingApprovalAlarm as Alarm } from "../lib/alarmText";
import { ROUTING_REVIEW_FEATURE, useRoutingReview } from "../lib/routingReviews";
import { openDelegationDetail } from "../lib/delegationOpen";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { RoutingDecision } from "./RoutingReview";
import { MESSAGE_BUBBLE_WIDTH } from "../lib/bubbleStyle";
import { Icon } from "@cutex-desktop/ui-icons";

function useParty(party: Alarm["requester"], host: string): string {
  // The record names hosts by identity, not by this desktop's host key: the session id is looked up on this conversation's host.
  return useApp((s) => viewRow(s, host, party.id)?.displayName) ?? party.id;
}

type Look = { key: MessageKey; vars?: Record<string, string>; tone: "owner" | "director" | "approved" | "denied" | "closed" };

/** What the row says: the decision and who made it once decided; who it waits for while pending. */
export function routingAlarmLook(record: Pick<UpgradeApprovalRead, "state" | "decidedBy" | "decisionAuthority"> | null, forDirector: boolean, deciderName: string | null): Look {
  const state = record?.state ?? "pending";
  if (state === "approved" || state === "denied") {
    const by = record!.decidedBy;
    const approved = state === "approved";
    if (record!.decisionAuthority === "director" && by?.kind === "agent" && !by.redacted) {
      const name = deciderName ?? by.name ?? by.sessionId;
      return { key: approved ? "alarm.routing.approvedBy" : "alarm.routing.deniedBy", vars: { name }, tone: approved ? "approved" : "denied" };
    }
    if (record!.decisionAuthority === "owner") return { key: approved ? "alarm.routing.approvedByYou" : "alarm.routing.deniedByYou", tone: approved ? "approved" : "denied" };
    return { key: approved ? "delegation.routing.approved" : "delegation.routing.denied", tone: approved ? "approved" : "denied" };
  }
  if (state === "stale") return { key: "alarm.routing.stale", tone: "closed" };
  if (state === "cancelled") return { key: "alarm.routing.cancelled", tone: "closed" };
  return forDirector ? { key: "alarm.routing.forDirector", tone: "director" } : { key: "alarm.routing.title", tone: "owner" };
}

export function RoutingApprovalAlarm({ alarm, raw = null, onContextMenu }: { alarm: Alarm; /** The text as delivered, behind 显示原文. */ raw?: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const [original, setOriginal] = useState(false);
  const host = useConvHost();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const requester = useParty(alarm.requester, host);
  const target = useParty(alarm.target, host);
  const supported = useApp((s) => featuresOf(s, host).has(ROUTING_REVIEW_FEATURE));
  // Read while shown (cached per host, refreshed on cutex/delegation/routingApprovalChanged): the row says the state.
  const review = useRoutingReview(host, { kind: "routing", approvalId: alarm.approvalId, projectId: alarm.projectId }, supported);
  const forDirector = useApp((s) => routingForDirector(alarm.projectId, directorProjects(sidebarOf(s, host))));
  const decider = review.record?.decidedBy?.sessionId ?? null;
  const deciderName = useApp((s) => (decider ? viewRow(s, host, decider)?.displayName ?? null : null));
  const look = routingAlarmLook(review.record, forDirector, deciderName);
  const quiet = look.tone !== "owner";
  const summary = firstSentence(alarm.briefPreview);
  const openPage = useApp((s) => s.openPage);
  const link = "text-accent hover:underline";
  return (
    <div className="group/msg my-2 min-w-0 max-w-full" onContextMenu={onContextMenu} data-testid="routing-approval-alarm" data-approval-id={alarm.approvalId}>
      <button type="button" onClick={() => userToggle(() => setOpen(!open))} className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md py-0.5 text-left text-xs text-muted hover:text-foreground">
        {look.tone === "approved" ? <Icon name="ok" size="xs" className="shrink-0 text-ok" /> : look.tone === "denied" || look.tone === "closed" ? <Icon name="rejected" size="xs" className="shrink-0 text-subtle" /> : <Icon name="approvalPending" className={`shrink-0 ${quiet ? "text-subtle" : "text-warn"}`} />}
        <span className={`shrink-0 ${quiet ? "" : "font-medium text-foreground"}`} data-routing-alarm-state={review.record?.state ?? "pending"} data-routing-alarm-tone={look.tone}>{t(look.key, look.vars)}</span>
        <span className="shrink-0 text-subtle">·</span>
        <span className="min-w-0 max-w-[14em] shrink-0 truncate" title={[alarm.requester.id, alarm.requester.hostId].filter(Boolean).join(" @ ")}>{requester}</span>
        <Icon name="to" size="xs" className="text-subtle" />
        <span className="min-w-0 max-w-[14em] shrink-0 truncate" title={[alarm.target.id, alarm.target.hostId].filter(Boolean).join(" @ ")}>{target}</span>
        {summary && <><span className="shrink-0 text-subtle">·</span><span className="min-w-0 flex-1 truncate text-subtle" data-testid="routing-alarm-summary" title={t("alarm.routing.wrote", { name: requester })}>{t("alarm.routing.quote", { text: summary })}</span></>}
        {open ? <Icon name="expand" className="ml-auto shrink-0" /> : <Icon name="collapsed" className="ml-auto shrink-0" />}
      </button>
      {open && (
        <div className={`selectable mt-1 ml-6 ${MESSAGE_BUBBLE_WIDTH} flex flex-col gap-1.5 rounded-2xl bg-peer px-4 py-2 text-sm`} data-testid="routing-alarm-detail">
          {/* Who it waits for — only while it waits (decided, the row says by whom). */}
          {(look.tone === "owner" || look.tone === "director") && <div className="text-xs text-subtle">{t(look.tone === "director" ? "alarm.routing.explainDirector" : "alarm.routing.explain", { requester, target })}</div>}
          {alarm.briefPreview && <figure className="m-0" data-testid="routing-alarm-brief">
            <figcaption className="text-xs text-subtle">{t("alarm.routing.wrote", { name: requester })}</figcaption>
            <blockquote className="mt-0.5 whitespace-pre-wrap border-l-2 border-border pl-3 text-muted">{alarm.briefPreview}</blockquote>
          </figure>}
          {supported && review.record && <RoutingDecision record={review.record} host={host} />}
          {supported && !review.record && !review.error && <span className="text-xs text-subtle">{t("delegation.routing.loading")}</span>}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button type="button" className={link} onClick={() => openDelegationDetail(host, askIdOf(alarm.delegationId))} data-testid="routing-alarm-open-delegation">{t("alarm.routing.openDelegation")}</button>
            <button type="button" className={link} onClick={() => openPage("approvals.page")} data-testid="routing-alarm-open-approvals">{t("alarm.routing.openApprovals")}</button>
            {raw && <button type="button" onClick={() => setOriginal(!original)} aria-expanded={original} className="text-subtle underline-offset-2 hover:text-foreground hover:underline" data-testid="routing-alarm-original">{t(original ? "systemTip.hideRaw" : "systemTip.showRaw")}</button>}
          </div>
          {raw && original && <div className="whitespace-pre-wrap break-words rounded-md border border-dashed border-border px-3 py-1.5 text-xs text-muted" data-testid="routing-alarm-raw">{raw}</div>}
        </div>
      )}
    </div>
  );
}
