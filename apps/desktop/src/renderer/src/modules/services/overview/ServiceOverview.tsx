// 管理服务 (owner 2026-12-06: design C with D's 待处理 and B's batch bar): the number strip, a 「置顶 N」 filter, the
// batch bar while something is selected, then the project groups — or the 待处理 lanes when that number is chosen.
// The pinned cards live on the 服务 entry only (ServicesEntry); here rows carry 📌 to pin / unpin. Each piece takes the
// same OverviewApi, so the entry and this page share one model.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../../i18n";
import { InfoTip } from "../../../components/settings/Form";
import { KIND_GROUPS, type KindGroup, type TileCounts } from "../overview";
import type { OverviewApi, OverviewGroup, Row } from "./api";
import { BatchBar } from "./BatchBar";
import { ServiceGroups } from "./ServiceGroups";
import { ServiceTiles } from "./ServiceTiles";
import { TriageView } from "./TriageView";
import { purposeWords } from "./words";

const KIND_LABEL: Record<KindGroup, MessageKey> = { web: "services.ov.kind.web", worker: "services.ov.kind.worker", static: "services.ov.kind.static", external: "services.ov.kind.external" };

export function ServiceOverview({ ov, rows, groups, counts, organize, pinnedCount = 0, kindCounts, empty }: {
  ov: OverviewApi;
  /** The rows the search / project / visibility / purpose / 置顶 filters leave (before the number filter). */
  rows: readonly Row[];
  groups: readonly OverviewGroup[];
  counts: TileCounts;
  organize: boolean;
  /** Pinned services among what the other filters leave (the 「置顶 N」 chip; none without pins). */
  pinnedCount?: number;
  /** Services per kind among what the other filters leave (the kind chips). */
  kindCounts?: Readonly<Record<KindGroup, number>>;
  /** Shown instead of the groups when the filters leave nothing. */
  empty?: React.ReactNode;
}) {
  const { t } = useI18n();
  const selected = rows.filter((r) => ov.selected.has(r.key));
  const chip = "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs";
  return (
    <div data-services-overview="" className="space-y-4">
      <div className="space-y-2">
        <ServiceTiles counts={counts} ov={ov} />
        {(kindCounts || pinnedCount > 0 || ov.pinnedOnly || ov.purpose) && (
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
            {kindCounts && ov.setKind && (
              <span data-service-kind-filter="" className="mr-2 inline-flex flex-wrap items-center gap-1">
                {KIND_GROUPS.map((k) => {
                  const on = ov.kind === k;
                  return (
                    <button key={k} type="button" data-service-kind-chip={k} aria-pressed={on} disabled={!on && kindCounts[k] === 0} onClick={() => ov.setKind!(on ? null : k)}
                      className={`${chip} disabled:opacity-40 ${on ? "bg-accent/10 text-accent" : "text-muted enabled:hover:bg-surface-2 enabled:hover:text-foreground"}`}>
                      {t(KIND_LABEL[k])}<span className="tabular-nums text-subtle">{kindCounts[k]}</span>
                    </button>
                  );
                })}
                <InfoTip>{t("services.ov.kind.hint")}</InfoTip>
              </span>
            )}
            {(pinnedCount > 0 || ov.pinnedOnly) && ov.setPinnedOnly && (
              <button type="button" data-service-pinned-filter={pinnedCount} aria-pressed={!!ov.pinnedOnly} onClick={() => ov.setPinnedOnly!(!ov.pinnedOnly)}
                className={`${chip} ${ov.pinnedOnly ? "bg-accent/10 text-accent" : "text-muted hover:bg-surface-2 hover:text-foreground"}`}>
                <Icon name="pin" size="xs" />{t("services.ov.pinnedFilter", { n: pinnedCount })}
              </button>
            )}
            {ov.purpose && (
              <span className={`${chip} bg-accent/10 text-accent`} data-service-purpose-filter={ov.purpose}>
                {t("services.ov.purpose.filtered", { purpose: purposeWords(t, ov.purpose) })}
                <button type="button" aria-label={t("services.ov.purpose.clear")} onClick={() => ov.setPurpose(null)} className="rounded p-0.5 hover:bg-accent/15"><Icon name="close" size="xs" /></button>
              </span>
            )}
          </div>
        )}
        <BatchBar rows={selected} ov={ov} organize={organize} />
      </div>
      {ov.tile === "triage" ? <TriageView rows={rows} ov={ov} /> : groups.length ? <ServiceGroups groups={groups} ov={ov} /> : empty}
    </div>
  );
}
