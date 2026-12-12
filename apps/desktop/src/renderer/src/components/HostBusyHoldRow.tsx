// 主机正忙，等待发送 as one 接下来 row (owner 2026-12-09): the host-busy hold (cutex owner_held: an owner message waits
// while the agent's input path is busy with another operation, up to cutex's give-up time `heldUntil`) used to be a
// free-text line that made the tray appear and vanish on its own. Now it is a row like the others — same anatomy and
// height, counted, collapsed and leaving like them — and it says the outcome: not sent if the host is still busy then.
import { ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { useNow } from "../lib/time";
import { QUEUE_ROW, ROW_META, ROW_TEXT } from "../lib/queueRow";
import { KindIcon } from "./AdmissionRows";

export function HostBusyHoldRow({ heldUntil }: { heldUntil: string | null }) {
  const { t } = useI18n();
  const until = Date.parse(heldUntil ?? "");
  const now = useNow(Number.isFinite(until));
  const label = t("inputLedger.delivery.held.hostBusy");
  return (
    <div className={`${QUEUE_ROW} min-h-6 max-h-6 shrink-0 overflow-hidden`} data-testid="next-up-host-busy" data-next-up-hold="" data-tip={t("inputLedger.delivery.held.deadlineHint")}>
      <KindIcon icon={ICONS.waiting} label={label} />
      <span className={`${ROW_TEXT} text-muted`}>{label}</span>
      {Number.isFinite(until) && (
        <span className={`${ROW_META} text-subtle tabular-nums`} data-testid="delivery-countdown">
          {t("inputLedger.delivery.held.deadline", { n: Math.max(0, Math.ceil((until - now) / 1000)) })}
        </span>
      )}
    </div>
  );
}
