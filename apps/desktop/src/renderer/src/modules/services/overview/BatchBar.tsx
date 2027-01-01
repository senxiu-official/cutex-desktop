// The batch bar (design B), only while rows are selected: the stop policy for all of them, 请主管定策略 (one project
// with a Director), 停止, 隐藏, 取消选择. A selection a choice cannot apply to says how many it skips.
import { useI18n } from "../../../i18n";
import { IDLE_PRESETS, PRESET_WORDS } from "../lifecycle";
import { batchTargets, oneProject } from "../overview";
import type { OverviewApi, Row } from "./api";
import { ReasonButton } from "../../../components/ReasonButton";
import { btn as btnClass } from "../../../components/Button";

export function BatchBar({ rows, ov, organize }: { rows: readonly Row[]; ov: OverviewApi; organize: boolean }) {
  const { t } = useI18n();
  if (!rows.length) return null;
  const { policy, stop } = batchTargets(rows, ov.policyEditable, ov.stoppable);
  const skipped = rows.length - policy.length;
  const ask = ov.askDirector(rows);
  const askWhy = ask ? undefined : oneProject(rows) ? t("services.ov.askDirector.none") : t("services.ov.askDirector.mixed");
  // The shared small ghost buttons (audit P1-12); one that cannot apply to the selection says why (ReasonButton).
  const btn = `${btnClass({ variant: "ghost", size: "sm" })} whitespace-nowrap`;
  const noPolicy = policy.length ? null : t("services.ov.batch.noPolicy");
  const noStop = stop.length ? null : t("services.ov.batch.noStop");
  return (
    <div role="toolbar" data-service-batch={rows.length} aria-label={t("services.ov.batch.selected", { n: rows.length })}
      className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-md bg-accent/10 px-2 py-1 backdrop-blur">
      <span className="mr-1 text-xs font-medium">{t("services.ov.batch.selected", { n: rows.length })}</span>
      <span className="text-xs text-muted">{t("services.ov.batch.policy")}</span>
      {IDLE_PRESETS.map((preset) => <ReasonButton key={preset} data-batch-preset={preset} reason={noPolicy} onClick={() => ov.setPreset(policy, preset)} className={btn}>{t(PRESET_WORDS[preset])}</ReasonButton>)}
      {skipped > 0 && policy.length > 0 && <span data-batch-skipped={skipped} className="text-caption text-subtle">{t("services.ov.batch.skipped", { n: skipped })}</span>}
      <span className="mx-1 h-3.5 w-px bg-border" aria-hidden />
      <ReasonButton data-batch-ask="" reason={askWhy ?? null} title={t("services.ov.askDirector.hint")} onClick={() => ask?.()} className={btn}>{t("services.ov.askDirector")}</ReasonButton>
      <ReasonButton data-batch-stop={stop.length} reason={noStop} onClick={() => ov.action(stop, "stop")} className={btn}>{t("services.stop")}</ReasonButton>
      {organize && <button type="button" data-batch-hide="" onClick={() => ov.hide(rows)} className={btn}>{t("services.ov.batch.hide")}</button>}
      <button type="button" onClick={ov.clearSelected} className={`${btn} ml-auto`}>{t("services.ov.batch.clear")}</button>
    </div>
  );
}
