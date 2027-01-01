import { useI18n } from "../../i18n";
import { InfoTip } from "../../components/settings/Form";
import type { RuntimeCardData } from "./useRuntimeCard";

export function ReportingStatus({ status }: { status: RuntimeCardData["telemetry"] }) {
  const { t } = useI18n();
  if (status === "checking") return <>{t("runtimes.card.checking")}</>;
  const hint = status === "off" ? "runtimes.card.telemetryVerifiedHint"
    : status === "unknown" ? "runtimes.card.telemetryUnknownHint" : "runtimes.card.telemetryUnavailableHint";
  return <>{t(status === "off" ? "runtimes.card.telemetryOff" : "runtimes.card.telemetryUnknown")}<InfoTip>{t(hint)}</InfoTip></>;
}
