// A personal assistant's request in its Director's conversation (cutex `cutex.personal-assistant-request.v1`; owner
// 2026-11-30 preview v3): on the left like every agent's bubble, the header line above it (assistant · 代你 / 代你·规则 ·
// 请求 #id vN · state · time), the bubble holding only the request (goal, constraints, acceptance, evidence to
// return, source), the width and fold of the owner's own bubble. A stop asked of this request leads the bubble.
import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import type { ExternalMessage } from "../../lib/timeline";
import { paRequestNotice, type PaRequestNotice } from "../../lib/paRequestNotice";
import { MESSAGE_BUBBLE_WIDTH } from "../../lib/bubbleStyle";
import { useMessageFold } from "../../lib/foldView";
import { useConvHost } from "../../lib/conversationScope";
import { contextMenu } from "../../lib/contextMenu";
import { copyText } from "../../lib/menus";
import { taskTag } from "../../lib/tasks";
import { stopPending } from "../../lib/personalAssistants";
import { BubbleHead } from "../../components/BubbleHead";
import { Foldable } from "../../components/Foldable";
import { Who } from "../../components/Parties";
import { Tag } from "../../components/Tag";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { usePaAssistantName, usePaChangeEvents, usePaRequestRecord } from "./paHooks";
import { noticeTime, REQUEST_STATE_TAG } from "./requestNoticeModel";

/** The request's state now (the PA data, live with its change events); nothing when this app cannot read it. */
function StateTag({ notice }: { notice: PaRequestNotice }) {
  const { t } = useI18n();
  const host = useConvHost();
  usePaChangeEvents();
  const record = usePaRequestRecord(host, notice.assistantId, notice.requestId);
  if (!record) return null;
  if (stopPending(record)) return <Tag tone="danger" data-notice-state="stopping">{t("personal-assistants.notice.state.stopping")}</Tag>;
  const known = REQUEST_STATE_TAG[record.state];
  if (!known) return null;
  return <Tag tone={known[1]} data-notice-state={record.state}>{t(known[0])}</Tag>;
}

function Section({ label, text }: { label: string; text: string }) {
  if (!text.trim()) return null;
  return (
    <div>
      <div className="text-caption text-subtle">{label}</div>
      <div className="whitespace-pre-wrap">{text.trim()}</div>
    </div>
  );
}

export function RequestNoticeView({ notice, sessionId, fallback }: { notice: PaRequestNotice; sessionId: string; fallback?: ReactNode }) {
  const { t } = useI18n();
  const fold = useMessageFold(sessionId, `pa-request:${notice.requestId}:${notice.revision}`, "user");
  // The assistant's configured name (its PA data, else the view's copy); the session's name only when neither is known.
  const hostId = useConvHost();
  const configured = usePaAssistantName(hostId, notice.assistantId);
  const s = notice.sections;
  const empty = !s.outcome.trim() && !s.constraints.trim() && !s.acceptanceCriteria.trim() && !s.evidenceToReturn.trim();
  if (empty && fallback) return <>{fallback}</>;
  const rule = notice.confirmedVia === "rule";
  const time = noticeTime(notice.confirmedAt);
  const menu = contextMenu(() => [{ label: t("personal-assistants.notice.copyId"), onSelect: () => copyText(notice.requestId) }]);
  return (
    <div className="group mt-3 flex flex-col items-start gap-1" data-pa-request={notice.requestId} onContextMenu={menu}>
      <BubbleHead
        name={<Who hostId={hostId} id={notice.senderSessionId} name={notice.assistantName} label={configured ?? notice.assistantName} size={16} quiet />}
        labels={[
          notice.confirmedVia && (
            <Tag tone="accent" title={t(rule ? "personal-assistants.notice.forYouRuleTip" : "personal-assistants.notice.forYouTip")} data-notice-via={notice.confirmedVia}>
              {t(rule ? "personal-assistants.notice.forYouRule" : "personal-assistants.notice.forYou")}
            </Tag>
          ),
          <span title={notice.requestId}>
            {t("personal-assistants.notice.request")} <span className="font-medium text-accent tabular-nums">{taskTag(notice.requestId).label}</span> v{notice.revision}
          </span>,
          <StateTag notice={notice} />,
          time && <span className="tabular-nums text-subtle">{time}</span>,
        ]}
      />
      <div className={`selectable message-body ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-[color-mix(in_srgb,var(--accent)_35%,transparent)] bg-accent-soft px-4 py-2 text-[length:var(--chat-font-size,14px)] font-chat-context [font-family:var(--font-chat,var(--font-sans))]`}>
        <Foldable fold={fold}>
          {notice.stopRequested && <div className="mb-1.5 rounded-lg bg-attention-soft px-2.5 py-1.5 text-xs text-warn-text" data-notice-stop="">{t("personal-assistants.notice.stop")}</div>}
          <div className={`space-y-1.5 ${notice.stopRequested ? "opacity-60" : ""}`}>
            <Section label={t("personal-assistants.notice.goal")} text={s.outcome} />
            <Section label={t("personal-assistants.notice.constraints")} text={s.constraints} />
            <Section label={t("personal-assistants.notice.acceptance")} text={s.acceptanceCriteria} />
            <Section label={t("personal-assistants.notice.evidence")} text={s.evidenceToReturn} />
            {notice.sourceRef.trim() && <div className="text-caption text-subtle">{t("personal-assistants.notice.source", { source: notice.sourceRef.trim() })}</div>}
            {notice.truncated && <div className="text-caption text-subtle">{t("personal-assistants.notice.truncated")}</div>}
          </div>
        </Foldable>
      </div>
    </div>
  );
}

/** timeline.received for `cutex.personal-assistant-request.v1`: anything unreadable stays the plain received row. */
export function RequestNoticeRow({ message, sessionId }: { message: ExternalMessage; sessionId: string; readOnly: boolean }) {
  const notice = paRequestNotice(message);
  return notice ? <RequestNoticeView notice={notice} sessionId={sessionId} fallback={<TimelineRowFallback />} /> : <TimelineRowFallback />;
}
