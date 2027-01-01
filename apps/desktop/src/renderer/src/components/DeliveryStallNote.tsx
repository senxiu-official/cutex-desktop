// 接下来: why an idle queue does not move (cutex r359 idle-priority-stall). On the stuck ride-along itself: 「投递卡住 N
// 分钟」 with the step cutex names in its tooltip, which points to the row's own 「暂缓这条」 (the items behind it then go
// first; it is not dropped). On a waiting delegation request or owner message behind it: 「等卡住的一条」, naming that item.
import type { InputRecord } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { blockingStall, stallOf, stallStageKey, stalledMinutes } from "../lib/deliveryStall";
import { ROW_META } from "../lib/queueRow";
import { useClock } from "../lib/time";
import { withCode } from "../lib/unknownCode";
import { useApp, viewOf } from "../store";

export function DeliveryStallNote({ record, sessionId, hostId }: { record: Pick<InputRecord, "inputId" | "kind" | "state">; sessionId: string; hostId: string }) {
  const { t } = useI18n();
  const nextStep = useApp((s) => viewOf(s, hostId, sessionId)?.admission?.nextStep);
  const own = stallOf(nextStep, record.inputId);
  const blocker = own || record.state !== "waiting" || (record.kind !== "delegationRequest" && record.kind !== "owner") ? null : blockingStall(nextStep);
  const now = useClock(!!own);
  if (own) {
    const key = stallStageKey(own.stage);
    const stage = key ? t(key) : withCode(t, t("queue.stall.stage.other"), own.stage);
    const minutes = stalledMinutes(own, now);
    const hint = t(own.bypassed ? "queue.stall.bypassedHint" : "queue.stall.ownHint", { stage });
    return (
      <span className="flex shrink-0 items-center gap-1 pl-1" data-testid="delivery-stall" data-stage={own.stage} data-bypassed={own.bypassed ? "" : undefined}>
        <span role="img" aria-label={hint} title={hint} className={`${ROW_META} whitespace-nowrap text-warn-text`}>
          <span aria-hidden>{own.bypassed ? t("queue.stall.ownBypassed") : t("queue.stall.own", { n: minutes })}</span>
        </span>
      </span>
    );
  }
  if (!blocker) return null;
  const label = blocker.preview || blocker.label || blocker.from || blocker.id;
  const hint = t("queue.stall.blockedHint", { label });
  return (
    <span role="img" aria-label={hint} title={hint} className={`${ROW_META} shrink-0 whitespace-nowrap pl-1 text-warn-text`} data-testid="delivery-stall-blocked" data-blocker={blocker.id}>
      <span aria-hidden>{t("queue.stall.blocked")}</span>
    </span>
  );
}

/** The folded 接下来 header: 「N 条投递卡住」 while a stalled ride-along still goes first; a click opens the tray at that
 *  row (never opened on its own). */
export function StalledHeaderBadge({ count, onOpen }: { count: number; onOpen: () => void }) {
  const { t } = useI18n();
  const hint = t("queue.stall.headerHint", { n: count });
  return (
    <button type="button" onClick={onOpen} title={hint} aria-label={hint}
      className="press h-5 shrink-0 rounded px-1 text-caption whitespace-nowrap text-warn-text hover:bg-surface-2" data-testid="queue-stall-badge">
      {t("queue.stall.header", { n: count })}
    </button>
  );
}
