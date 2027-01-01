// The line under a member create / replace / settings / start row whose receipt carries `ultrafastPolicy`
// (lib/ultrafastReceipt): 「极速「总是」（按账号设置）：已开启」, or why it did not go on.
import type { UltrafastReceipt } from "@cutex-desktop/cutex-client/profileScope";
import { useI18n } from "../i18n";
import { ultrafastReceiptText } from "../lib/ultrafastReceipt";
import { InfoMark } from "./InfoMark";

export function UltrafastReceiptLine({ receipt }: { receipt: UltrafastReceipt }) {
  const { t } = useI18n();
  return (
    <div className={`mt-0.5 ml-5 flex min-w-0 items-center gap-1 text-caption/[inherit] ${receipt.applied ? "text-subtle" : "text-warn-text"}`} data-ultrafast-receipt={receipt.applied ? "applied" : receipt.reason ?? "not-applied"}>
      <span className="min-w-0 truncate">{ultrafastReceiptText(t, receipt)}</span>
      <InfoMark text={t("taskrow.ultrafast.tip")} />
    </div>
  );
}
