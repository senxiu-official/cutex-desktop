// The number strip (owner 2026-12-06: no boxed tiles): 在跑进程 · 永久 · 永久且闲置 · 失败 · 静态页 · 内存, then 待处理.
// Each number is a filter (the active one underlined and tinted; clicking it again shows all). Memory is the sum the
// running processes report, or a marked placeholder while the host does not sample it.
import { InfoTip } from "../../../components/settings/Form";
import { useI18n, type MessageKey } from "../../../i18n";
import { formatBytes, type TileCounts, type Tile } from "../overview";
import type { OverviewApi } from "./api";

const LABEL: Record<Exclude<Tile, "triage">, MessageKey> = { running: "services.ov.tile.running", forever: "services.ov.tile.forever", waste: "services.ov.tile.waste", failed: "services.ov.tile.failed", static: "services.ov.tile.static" };
const TONE: Record<Exclude<Tile, "triage">, string> = { running: "text-ok", forever: "text-warn-text", waste: "text-warn-text", failed: "text-danger", static: "text-foreground" };

export function ServiceTiles({ counts, ov }: { counts: TileCounts; ov: OverviewApi }) {
  const { t } = useI18n();
  const item = (tile: Tile, n: number, label: string, tone: string, hint?: string) => {
    const on = ov.tile === tile;
    const quiet = n === 0 && !on;
    return (
      <span key={tile} className="inline-flex items-baseline gap-0.5">
        <button type="button" data-service-tile={tile} data-count={n} aria-pressed={on} disabled={quiet && tile !== "running"} onClick={() => ov.setTile(on ? null : tile)}
          className={`inline-flex items-baseline gap-1 rounded-sm border-b-2 px-0.5 pb-0.5 whitespace-nowrap transition-colors ${on ? "border-current bg-accent/5" : "border-transparent enabled:hover:border-border"} disabled:cursor-default`}>
          <span className={`text-base font-semibold tabular-nums ${quiet ? "text-subtle" : tone}`}>{n}</span>
          <span className={`text-xs ${on ? "text-foreground" : "text-muted"}`}>{label}</span>
        </button>
        {hint && <InfoTip>{hint}</InfoTip>}
      </span>
    );
  };
  return (
    <div data-service-tiles="" className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      {(["running", "forever", "waste", "failed", "static"] as const).map((tile) => item(tile, counts[tile], t(LABEL[tile]), TONE[tile], tile === "waste" ? t("services.ov.tile.waste.hint") : tile === "forever" ? t("services.ov.tile.forever.hint") : undefined))}
      <span className="inline-flex items-baseline gap-1 whitespace-nowrap" data-service-memory={counts.memory === null ? "none" : counts.memorySampled}>
        {counts.memory === null
          ? <span data-memory-placeholder="" className="rounded border border-dashed border-border px-1 text-xs text-subtle">—</span>
          : <span className="text-base font-semibold tabular-nums text-foreground">{formatBytes(counts.memory)}</span>}
        <span className="text-xs text-muted">{t("services.ov.tile.memory")}</span>
        {counts.memory !== null && counts.memorySampled < counts.memoryOf && <span data-memory-partial="" className="text-caption text-subtle">{t("services.ov.tile.memory.partial", { n: counts.memorySampled, of: counts.memoryOf })}</span>}
        <InfoTip>{counts.memory === null ? t("services.ov.tile.memory.none") : t("services.ov.tile.memory.hint", { n: counts.memorySampled, of: counts.memoryOf })}</InfoTip>
      </span>
      <span className="ml-auto">{item("triage", counts.triage, t("services.ov.tile.triage"), counts.triage ? "text-accent" : "text-subtle", t("services.ov.tile.triage.hint"))}</span>
    </div>
  );
}
