// Small pieces of agent messages v2 (lib/agentMessages): the 留言 / 唤醒 tag, the sender's status
// (dot + word: 未读 / 已读入 hh:mm / 失败, never colour alone) and the received envelope's facts.
import { useI18n } from "../i18n";
import { settlementWords } from "../lib/settlementWords";
import type { AgentEnvelope, DeliveryKind } from "../lib/legacyDelivery/agentMessages";
import { useAgentMessage } from "../lib/agentMessageStore";
import { formatAbsolute } from "../lib/time";
import { Tag } from "./Tag";

/** The 唤醒 chip (owner 2026-12-03: a chip qualifies an event; the kind itself, 留言, is the row's icon — lib/eventIcons):
 *  nothing for a plain note. `downgraded`: a wake the loop guard delivered as a note (「已降级」).
 *  `wakeHint`: the 唤醒 tooltip when the caller knows better (cutex wake-busy-wait). */
export function KindTag({ kind, downgraded = false, wakeHint, downgradedHint }: { kind: DeliveryKind | null; downgraded?: boolean; wakeHint?: string; /** 「已降级」's tooltip when the caller knows why (another host's wake limit). */ downgradedHint?: string }) {
  const { t } = useI18n();
  if (!kind) return null;
  return (
    <>
      {kind === "wake" && (
        <Tag tone="accent" title={wakeHint ?? t("agentMsg.kind.wakeHint")} data-testid="delivery-kind">{t("agentMsg.kind.wake")}</Tag>
      )}
      {downgraded && (
        <span className="shrink-0 text-caption/[inherit] whitespace-nowrap text-subtle" title={downgradedHint ?? t("agentMsg.kind.downgradedHint")} data-testid="delivery-downgraded">
          {t("agentMsg.kind.downgraded")}
        </span>
      )}
    </>
  );
}

/**
 * The sender's view of one sent message, live by message id: only this element re-renders when
 * its state changes. Before cutex said anything it is 未读 (the send itself was accepted).
 */
export function SentStatus({ messageId, hostId }: { messageId: string; hostId?: string }) {
  const { t } = useI18n();
  const record = useAgentMessage(messageId, hostId);
  const state = record?.state ?? "pending";
  const at = record?.deliveredAt ?? null;
  const settlement = record?.settlement;
  const label = settlement ? settlementWords(settlement.state, t) : state === "delivered" ? (at ? t("agentMsg.state.deliveredAt", { time: formatAbsolute(at).slice(11, 16) }) : t("agentMsg.state.delivered")) : state === "failed" ? t("agentMsg.state.failed") : t("agentMsg.state.pending");
  const title = settlement ? t("agent-bus.settlement.disclaimer") : state === "failed" ? (record?.error ?? undefined) : state === "delivered" ? (at ? formatAbsolute(at) : undefined) : t("agentMsg.state.pendingHint");
  const dot = settlement?.state === "outcome_unknown" ? "bg-warn-text" : state === "delivered" ? "bg-accent" : state === "failed" ? "bg-danger" : "border border-subtle";
  const text = state === "failed" ? "text-danger" : state === "delivered" ? "text-muted" : "text-subtle";
  return (
    <span className={`flex shrink-0 items-center gap-1 text-caption/[inherit] whitespace-nowrap ${text}`} title={title} data-testid="sent-status" data-state={settlement?.state ?? state}>
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

/** Facts the structured Sender header carries: narrower capabilities, reply-only, truncated body. */
/**
 * `reveal`: classes that hide the plain ACL facts (只能回复, 已截断) until the row is hovered / focused
 * (quiet pass). 权限较窄 is a caution about the sender and always shows.
 */
export function EnvelopeBadges({ envelope, reveal = "" }: { envelope: AgentEnvelope; reveal?: string }) {
  const { t } = useI18n();
  const badge = "shrink-0 rounded border border-border px-1 py-px text-caption/[inherit] whitespace-nowrap";
  return (
    <>
      {envelope.narrower && (
        <span className={`${badge} text-warn`} title={t("agentMsg.narrowerHint")}>
          {t("agentMsg.narrower")}
        </span>
      )}
      {envelope.replyOnly && (
        <span className={`${badge} text-muted ${reveal}`} title={t("agentMsg.replyOnlyHint")}>
          {t("agentMsg.replyOnly")}
        </span>
      )}
      {envelope.bodyTruncated && <span className={`${badge} text-subtle ${reveal}`}>{t("agentMsg.truncated")}</span>}
    </>
  );
}
