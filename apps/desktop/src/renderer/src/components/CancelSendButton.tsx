// 「取消发送」 with the in-place second confirm (medium risk, design 013): the first click arms, the second cancels.
import { useState } from "react";
import { useI18n } from "../i18n";
import { ARMED_BUTTON, useArmed } from "../lib/armedConfirm";
import type { CancelSendResult } from "../lib/cancelSend";

export function CancelSendButton({ onCancel }: { onCancel(): Promise<CancelSendResult> }) {
  const { t } = useI18n();
  const [armed, setArmed] = useArmed();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Discarded, but the in-memory removal is unconfirmed: it may still go out (owner r49, bugs §11).
  const [unconfirmed, setUnconfirmed] = useState<{ error: string | null } | null>(null);
  const run = async () => {
    setArmed(false);
    setBusy(true);
    const r = await onCancel();
    setBusy(false);
    setError(r.ok ? null : r.error);
    setUnconfirmed(r.ok ? r.unconfirmed ?? null : null);
  };
  if (unconfirmed)
    return (
      <span className="shrink-0 text-caption/[inherit] text-warn-text" title={unconfirmed.error ? t("cancelSend.unconfirmedTip", { code: unconfirmed.error }) : undefined} data-testid="cancel-send-unconfirmed">
        {t("cancelSend.unconfirmed")}
      </span>
    );
  if (error)
    return (
      <span className="shrink-0 text-caption/[inherit] text-danger" title={error} data-testid="cancel-send-error">
        {t("cancelSend.failed")}
      </span>
    );
  return armed ? (
    <button type="button" className={`${ARMED_BUTTON} shrink-0`} disabled={busy} onClick={() => void run()} data-testid="cancel-send-confirm">
      {t("cancelSend.confirm")}
    </button>
  ) : (
    <button type="button" disabled={busy} onClick={() => setArmed(true)} title={t("cancelSend.hint")} className="shrink-0 rounded-md px-1.5 py-0.5 text-caption/[inherit] text-muted hover:text-danger disabled:opacity-50" data-testid="cancel-send">
      {t("cancelSend.action")}
    </button>
  );
}
