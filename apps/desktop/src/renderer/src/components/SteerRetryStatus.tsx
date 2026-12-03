// 「正在插话…」 with 取消 on a queued row while its 插话 is asked again because the host was busy (lib/steerRetries).
import { LoaderCircle } from "lucide-react";
import { useI18n } from "../i18n";
import { steerRetryOf, useSteerRetries } from "../lib/steerRetries";

const TEXT_BUTTON = "shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-foreground hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none";

export function SteerRetryStatus({ hostId, sessionId, inputId }: { hostId: string; sessionId: string; inputId: string }) {
  const { t } = useI18n();
  const retry = useSteerRetries(steerRetryOf(hostId, sessionId, inputId));
  if (!retry) return null;
  return (
    <span className="flex min-w-0 shrink items-center gap-1 text-caption text-subtle" data-testid="steer-retry" data-attempt={retry.attempt}>
      <LoaderCircle size={11} className="shrink-0 animate-spin" aria-hidden />
      <span className="min-w-0 truncate" role="status" aria-live="polite" data-tip={t("queue.steer.retryingHint")}>{t("queue.steer.retrying")}</span>
      <button type="button" className={TEXT_BUTTON} data-tip={t("queue.steer.retryCancelHint")} onClick={retry.cancel} data-testid="steer-retry-cancel">{t("queue.steer.retryCancel")}</button>
    </span>
  );
}

