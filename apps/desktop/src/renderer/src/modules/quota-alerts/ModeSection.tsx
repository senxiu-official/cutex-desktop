// Settings › Profile › 发给智能体的额度提醒: the host-wide 发送方式 (always / 手动开启（本周期） / off, the default), kept on the host
// (lib/quotaAlerts). The (i) says it only decides the alerts sent to agents. A mode this version does not know shows its
// raw code (no choice highlighted; picking one replaces it); offline or a refused read shows the code, nothing to change.
import { useState } from "react";
import { Section, Segmented, SettingRow } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { setQuotaAlertMode, useQuotaAlertMode } from "../../lib/quotaAlerts";
import { showShelfToast } from "../../lib/shelves";
import { useTargetHostId } from "../../lib/targetHost";
import { withCode } from "../../lib/unknownCode";
import { useHostData } from "../../lib/useHostScope";
import { QUOTA_ALERT_MODE_CHANGED, isQuotaAlertKnownMode, type QuotaAlertKnownMode } from "@cutex-desktop/cutex-client/quotaAlerts";

export function QuotaAlertModeSection() {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const read = useQuotaAlertMode(hostId, connected);
  const [busy, setBusy] = useState(false);
  const mode = read?.value;
  const code = !connected ? "offline" : read?.status === "error" ? read.code : mode === undefined ? "loading" : null;
  const change = async (next: QuotaAlertKnownMode) => {
    if (next === mode) return;
    setBusy(true);
    const r = await setQuotaAlertMode(hostId, next);
    setBusy(false);
    if (r.ok) return;
    // Changed elsewhere: read again while shown; "read again" only when a current read of it arrived.
    const again = r.reread ?? { kind: "notRead" };
    const words = r.code !== QUOTA_ALERT_MODE_CHANGED ? r.message : again.kind === "read" ? t("quota-alerts.modeChanged") : again.kind === "unread" ? t("quota-alerts.modeChangedUnread", { code: again.code }) : t("quota-alerts.modeChangedNotRead");
    showShelfToast(t("quota-alerts.failed", { reason: withCode(t, words, r.code) }));
  };
  const label = t("quota-alerts.mode.label");
  const hint = code
    ? <span className="font-mono" data-quota-alert-mode="unknown">{t("quota-alerts.unknown", { code })}</span>
    : mode !== undefined && !isQuotaAlertKnownMode(mode)
      ? <span data-quota-alert-mode={mode}>{t("quota-alerts.other", { code: mode })}</span>
      : mode === "thisCycle"
        ? <span data-quota-alert-mode={mode}>{t("quota-alerts.where")}</span>
        : <span data-quota-alert-mode={mode} />;
  return (
    <Section title={t("quota-alerts.section")} info={t("quota-alerts.info")} id="quota-alerts-mode">
      <SettingRow agents="now" source="host" label={label} hint={hint} readOnly={!!code}>
        {!code && (
          <Segmented
            label={label}
            value={mode ?? ""}
            disabled={busy}
            wrap
            onChange={(v) => void change(v as QuotaAlertKnownMode)}
            options={[
              { value: "always", label: t("quota-alerts.mode.always"), title: t("quota-alerts.mode.alwaysHint") },
              { value: "thisCycle", label: t("quota-alerts.mode.thisCycle"), title: t("quota-alerts.mode.thisCycleHint") },
              { value: "off", label: t("quota-alerts.mode.off"), title: t("quota-alerts.mode.offHint") },
            ]}
          />
        )}
      </SettingRow>
    </Section>
  );
}
