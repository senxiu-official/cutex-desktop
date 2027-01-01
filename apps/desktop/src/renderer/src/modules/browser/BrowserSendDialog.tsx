import { MAX_DIALOG_POLICY_MS, type BrowserClickDialog } from "@cutex-desktop/browser-protocol";
import { useI18n } from "../../i18n";

// Keep delimiters and runs of spaces visible. Escape invisible direction overrides
// and control characters so page text cannot reorder labels or imitate card actions.
function QuotedText({ label, value }: { label: string; value: string }) {
  const quoted = JSON.stringify(value).replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}\u007f-\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u2800\u3000]/gu,
    c => c.split("").map(unit => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0")).join(""));
  return (
    <div className="min-w-0 space-y-1">
      <div className="text-muted">{label}</div>
      <div role="region" aria-label={label} tabIndex={0}
        className="max-h-[min(12vh,6rem)] select-text overflow-y-auto whitespace-break-spaces rounded border border-border bg-surface px-2 py-1 font-mono text-sm leading-snug [overflow-wrap:anywhere]">
        <bdi>{quoted}</bdi>
      </div>
    </div>
  );
}

export function BrowserSendDialog({ dialog }: { dialog: BrowserClickDialog }) {
  const { t } = useI18n();
  const submitting = dialog.type === "prompt" && dialog.response === "accept";
  const timeout = dialog.timeoutMs ?? MAX_DIALOG_POLICY_MS;
  const response = t(submitting ? "browser.send.dialog.submit" : dialog.response === "accept" ? "browser.send.dialog.accept" : "browser.send.dialog.dismiss");
  const type = t(dialog.type === "prompt" ? "browser.send.dialog.prompt" : dialog.type === "confirm" ? "browser.send.dialog.confirm" : "browser.send.dialog.alert");
  return (
    <div data-browser-send-dialog="" className="min-w-0 space-y-1.5 rounded border border-warn/40 bg-surface-2 px-2.5 py-2 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <strong className="font-semibold">{type} · {response}</strong>
        <span className="text-muted">{timeout < 1000
          ? t("browser.send.dialog.waitMs", { ms: timeout })
          : t("browser.send.dialog.wait", { seconds: timeout / 1000 })}</span>
      </div>
      {dialog.message === undefined
        ? <p>{t("browser.send.dialog.any")}</p>
        : <QuotedText label={t("browser.send.dialog.exact")} value={dialog.message} />}
      {submitting && (dialog.text === undefined
        ? <p>{t("browser.send.dialog.unspecified")}</p>
        : <QuotedText label={t("browser.send.dialog.text", { count: [...dialog.text].length })} value={dialog.text} />)}
    </div>
  );
}
