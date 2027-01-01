import type { ProfileItem } from "../../../shared/ipc";
import type { SwitchPreview } from "../../../shared/sameService";
import { useI18n } from "../i18n";
import { switchProblem } from "../lib/sameService";
import type { useSameServiceSwitch } from "../lib/sameServiceSwitch";
import { services } from "../modules/app";
import { Button } from "./Button";

const nameOf = (profiles: ProfileItem[], id: string) => profiles.find(item => item.id === id)?.name ?? id;

export function SwitchReview({ preview, profiles, offline, confirm, cancel }: {
  preview: SwitchPreview; profiles: ProfileItem[]; offline: boolean; confirm(): void; cancel(): void;
}) {
  const { t } = useI18n();
  const { boundary, context } = preview;
  const rows = [
    [t("sameService.source"), nameOf(profiles, preview.sourceProfileId)],
    [t("sameService.target"), nameOf(profiles, preview.targetProfileId)],
    [t("sameService.endpoint"), preview.targetEndpoint],
    [t("sameService.model"), preview.targetModel],
  ];
  return <section data-switch-review="" className="max-w-sm space-y-2 text-ui whitespace-normal [overflow-wrap:anywhere]">
    <h3 className="font-semibold">{t("sameService.review")}</h3>
    <dl className="space-y-1 rounded-ctl bg-surface-2 p-2">
      {rows.map(([label, value]) => value && <div key={label} className="flex justify-between gap-3">
        <dt className="shrink-0 text-muted">{label}</dt><dd className="min-w-0 text-right font-medium">{value}</dd>
      </div>)}
    </dl>
    <p>{t(preview.when === "afterTurn" ? "sameService.wait" : offline ? "sameService.offline" : "sameService.now", { turn: boundary.waitingForTurnId ?? "" })}</p>
    <p>{boundary.throughTurnId ? t("sameService.history", { turn: boundary.throughTurnId }) : t("sameService.noHistory")}</p>
    {(boundary.throughTurnId || boundary.waitingForTurnId) && <p className="text-meta text-muted">
      {t(context.coverage === "complete" ? "sameService.coverage.complete" : context.coverage === "truncated" ? "sameService.coverage.truncated" : "sameService.coverage.unknown")}
      {context.estimatedTokens != null && ` · ${t("sameService.tokens", { count: context.estimatedTokens.toLocaleString() })}`}
    </p>}
    <p className="text-meta text-muted">{t("sameService.cache")}</p>
    <p className="text-meta text-warn-text">{t("sameService.limits")}</p>
    <div className="flex flex-wrap justify-end gap-2">
      <Button autoFocus onClick={cancel}>{t("dialog.cancel")}</Button>
      <Button variant="primary" onClick={confirm}>{t("sameService.confirm")}</Button>
    </div>
  </section>;
}

const RECOVERY_UNCONFIRMED = "profile_switch_recovery_unconfirmed";
const RUNTIME_UNSUPPORTED = "profile_switch_runtime_unsupported";

/** The receipt and issue line under 切换账号. `offline`: the agent's runtime is offline now, so a restored source says
 *  that it has to be brought online by hand. A failure's `cause` / `detail` (an unconfirmed recovery) sit behind 查看原因;
 *  a cause the app has no words for shows its code. An old runtime points at the batch upgrade on Settings › 运行时. */
export function SwitchResult({ service, profiles, offline = false }: { service: ReturnType<typeof useSameServiceSwitch>; profiles: ProfileItem[]; offline?: boolean }) {
  const { t } = useI18n();
  const { receipt, checking, preparing, pending, issue, uncertain, retry, known } = service;
  const target = receipt ? nameOf(profiles, receipt.targetProfileId) : "";
  const failure = receipt?.failure;
  const source = receipt ? nameOf(profiles, receipt.sourceProfileId) : "";
  // The recovery-unconfirmed words already say what to do; the generic 「尚未确认当前账号」 would repeat them.
  const recovery = !failure ? "" : failure.recovery === "sourceRestored" ? t(offline ? "sameService.sourceRestoredOffline" : "sameService.sourceRestored", { name: source })
    : failure.recovery === "sourceRetained" ? t("sameService.sourceRetained", { name: source })
    : failure.code === RECOVERY_UNCONFIRMED ? "" : t("sameService.unconfirmed");
  const result = failure && receipt ? [switchProblem(t, failure), recovery].filter(Boolean).join(" ")
    : receipt ? t(receipt.status === "scheduled" ? "sameService.scheduled" : receipt.status === "running" ? "sameService.running" : "sameService.switched", { name: target })
    // A check with a known shape says so on the disabled select (its tip), not as a line that comes and goes with each open.
    : issue ? null : (checking && !known) || preparing ? t("sameService.checking") : pending ? t("composer.switch.working") : null;
  if (!result && !issue) return null;
  const cause = failure?.cause || null;
  const detail = failure?.detail || null;
  const upgrade = issue?.code === RUNTIME_UNSUPPORTED && !uncertain;
  return <div role="status" data-switch-result="" className="mt-1.5 max-w-sm text-meta whitespace-normal [overflow-wrap:anywhere]">
    {result && <p className={failure ? "text-danger-text" : "text-muted"}>{result}</p>}
    {(cause || detail) && <details data-switch-why="" className="mt-1 text-muted">
      <summary className="cursor-pointer select-none hover:text-foreground">{t("sameService.why")}</summary>
      <dl className="mt-1 space-y-1 rounded-ctl bg-surface-2 p-2">
        {cause && <div><dt className="text-subtle">{t("sameService.cause")}</dt><dd className="select-text">{switchProblem(t, { code: cause, message: "" })}</dd></div>}
        {detail && <div><dt className="text-subtle">{t("sameService.detail")}</dt><dd className="font-mono select-text">{detail}</dd></div>}
      </dl>
    </details>}
    {issue && <div className="text-danger-text">
      {switchProblem(t, issue)} {uncertain && t("sameService.uncertain")}
      {upgrade
        ? <Button size="sm" variant="ghost" data-switch-upgrade="" onClick={() => services.ui.openSettings("runtime")}>{t("sameService.openRuntime")}</Button>
        : <Button size="sm" variant="ghost" onClick={retry}>{t(uncertain ? "sameService.receipt" : "hostAction.retry")}</Button>}
    </div>}
  </div>;
}
