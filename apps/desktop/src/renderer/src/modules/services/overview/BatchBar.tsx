// The batch bar (design B), only while rows are selected: the stop policy for all of them, 请主管定策略 (one project
// with a Director), 停止, 隐藏, 取消选择. A selection a choice cannot apply to says how many it skips.
import { useI18n } from "../../../i18n";
import { IDLE_PRESETS, PRESET_WORDS } from "../lifecycle";
import { batchTargets, oneProject } from "../overview";
import type { OverviewApi, Row } from "./api";

export function BatchBar({ rows, ov, organize }: { rows: readonly Row[]; ov: OverviewApi; organize: boolean }) {
  const { t } = useI18n();
  if (!rows.length) return null;
  const { policy, stop } = batchTargets(rows, ov.policyEditable, ov.stoppable);
  const skipped = rows.length - policy.length;
  const ask = ov.askDirector(rows);
  const askWhy = ask ? undefined : oneProject(rows) ? t("services.ov.askDirector.none") : t("services.ov.askDirector.mixed");
  const btn = "shrink-0 rounded px-2 py-0.5 text-xs whitespace-nowrap hover:bg-surface disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div role="toolbar" data-service-batch={rows.length} aria-label={t("services.ov.batch.selected", { n: rows.length })}
      className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-md bg-accent/10 px-2 py-1 backdrop-blur">
      <span className="mr-1 text-xs font-medium">{t("services.ov.batch.selected", { n: rows.length })}</span>
      <span className="text-xs text-muted">{t("services.ov.batch.policy")}</span>
      {IDLE_PRESETS.map((preset) => <button key={preset} type="button" data-batch-preset={preset} disabled={!policy.length} onClick={() => ov.setPreset(policy, preset)} className={`${btn} text-foreground`}>{t(PRESET_WORDS[preset])}</button>)}
      {skipped > 0 && policy.length > 0 && <span data-batch-skipped={skipped} className="text-caption text-subtle">{t("services.ov.batch.skipped", { n: skipped })}</span>}
      <span className="mx-1 h-3.5 w-px bg-border" aria-hidden />
      <button type="button" data-batch-ask="" disabled={!ask} title={askWhy ?? t("services.ov.askDirector.hint")} onClick={() => ask?.()} className={`${btn} text-accent`}>{t("services.ov.askDirector")}</button>
      <button type="button" data-batch-stop={stop.length} disabled={!stop.length} onClick={() => ov.action(stop, "stop")} className={`${btn} text-muted`}>{t("services.stop")}</button>
      {organize && <button type="button" data-batch-hide="" onClick={() => ov.hide(rows)} className={`${btn} text-muted`}>{t("services.ov.batch.hide")}</button>}
      <button type="button" onClick={ov.clearSelected} className={`${btn} ml-auto text-subtle`}>{t("services.ov.batch.clear")}</button>
    </div>
  );
}
