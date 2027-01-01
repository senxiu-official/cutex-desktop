import type { UpdateStatus } from "../../../../shared/ipc";
import { useI18n } from "../../i18n";
import { updateErrorHint } from "../../lib/update";

export function UpdateFailure({ status }: { status: UpdateStatus }) {
  const { t } = useI18n();
  const localizedError = updateErrorHint(t, status.error);
  const detail = localizedError ? undefined : status.error?.trim();
  const reason = localizedError ?? detail?.split(/\r?\n/, 1)[0];
  return (
    <div className="mt-0.5 space-y-1">
      <p className="font-medium text-danger-text">
        {t(status.step ? `updater.failure.${status.step}` : "updater.status.error")}
      </p>
      {status.restartToRecover && <p className="text-foreground" data-update-restart-hint="">{t("update.restartToRecover")}</p>}
      {status.manualRecovery && <p className="text-foreground" data-update-manual-hint="">{t("update.manualRecovery")}</p>}
      {reason && <p className="line-clamp-2 break-words select-text">{reason}</p>}
      {detail && (
        <details>
          <summary className="w-fit cursor-pointer rounded text-accent hover:underline">{t("updater.failure.details")}</summary>
          <p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono select-text">{detail}</p>
        </details>
      )}
    </div>
  );
}
