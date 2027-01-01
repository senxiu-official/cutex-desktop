// 待处理 (design D): what needs a decision, by lane — always on and unused for 30 days (choose a stop policy), failed
// (log / restart / stop), a state this version cannot read (its code) — and auto-sleep paused (information only).
// Each row carries its one-click answers; 保持永久 hides it from the lane for this session.
import { useState } from "react";
import { useI18n, type MessageKey } from "../../../i18n";
import { InfoTip } from "../../../components/settings/Form";
import { LANES, laneOf, type Lane } from "../overview";
import type { OverviewApi, Row } from "./api";
import { ServiceRow } from "./ServiceRow";
import { rowGrid } from "./grid";

const TITLE: Record<Lane, MessageKey> = { waste: "services.ov.lane.waste", failed: "services.ov.lane.failed", unknown: "services.ov.lane.unknown", blocked: "services.ov.lane.blocked" };
const HINT: Record<Lane, MessageKey> = { waste: "services.ov.lane.waste.hint", failed: "services.ov.lane.failed.hint", unknown: "services.ov.lane.unknown.hint", blocked: "services.ov.blocked.ledger" };

export function TriageView({ rows, ov }: { rows: readonly Row[]; ov: OverviewApi }) {
  const { t } = useI18n();
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const ctx = { now: ov.now, idleOn: ov.idleOn };
  const lanes = LANES.map((lane) => ({ lane, rows: rows.filter((r) => laneOf(r, ctx) === lane && !kept.has(r.key)) })).filter((l) => l.rows.length);
  const btn = (label: string, onClick: () => void, primary = false, data?: string) => (
    <button key={label} type="button" data-triage-action={data} onClick={onClick}
      className={`shrink-0 rounded px-2 py-0.5 text-xs whitespace-nowrap ${primary ? "bg-accent text-on-accent hover:brightness-110" : "text-muted hover:bg-surface hover:text-foreground"}`}>{label}</button>
  );
  const actions = (lane: Lane, row: Row) => {
    if (lane === "waste") {
      const ask = ov.askDirector([row]);
      return ov.policyEditable(row)
        ? [btn(t("services.ov.act.sleep24h"), () => ov.setPreset([row], "24h"), true, "24h"), btn(t("services.idleStop.7d"), () => ov.setPreset([row], "7d"), false, "7d"), btn(t("services.ov.act.keep"), () => setKept(new Set([...kept, row.key])), false, "keep")]
        : ask ? [btn(t("services.ov.askDirector"), ask, false, "ask")] : [];
    }
    if (lane === "failed") return row.item.runtime === "static" ? [] : [btn(t("services.logs"), () => ov.toggleLogs(row), false, "logs"), btn(t(row.item.health === "stoppedIdle" ? "services.wake" : "services.restart"), () => ov.action([row], row.item.health === "stoppedIdle" ? "start" : "restart"), true, "restart"), ...(ov.stoppable(row) ? [btn(t("services.stop"), () => ov.action([row], "stop"), false, "stop")] : [])];
    if (lane === "unknown") return [btn(t("services.logs"), () => ov.toggleLogs(row), false, "logs")];
    return [];
  };
  return (
    <div data-service-triage="" className="space-y-3">
      <div className="flex items-center gap-2 px-2">
        <h2 className="text-sm font-semibold">{t("services.ov.triage")}</h2>
        <button type="button" onClick={() => ov.setTile(null)} className="ml-auto rounded px-1.5 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-foreground">{t("services.ov.triage.back")}</button>
      </div>
      {!lanes.length && <p className="px-2 text-sm text-subtle">{t("services.ov.triage.empty")}</p>}
      {lanes.map(({ lane, rows: laneRows }) => (
        <section key={lane} data-triage-lane={lane}>
          <h3 className={`flex items-center gap-1.5 px-2 pb-1 text-xs font-semibold ${lane === "failed" ? "text-danger" : lane === "blocked" ? "text-muted" : "text-warn-text"}`}>
            {t(TITLE[lane])}<span className="font-normal text-subtle tabular-nums">{laneRows.length}</span><InfoTip>{t(HINT[lane])}</InfoTip>
          </h3>
          <ul className={ov.narrow ? "space-y-px" : `${rowGrid(ov.dense, false)} gap-y-px`}>{laneRows.map((row) => { const a = actions(lane, row); return <ServiceRow key={row.key} row={row} ov={ov} actions={a.length ? <>{a}</> : undefined} />; })}</ul>
        </section>
      ))}
    </div>
  );
}
