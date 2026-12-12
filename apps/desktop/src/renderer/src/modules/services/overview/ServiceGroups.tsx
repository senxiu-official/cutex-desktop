// Services by project (design C): a text header per project — its counts, its 永久 / idle / failed tallies and
// 「请主管定策略」 — over borderless rows; one hairline between groups, nothing boxed. A header folds its group.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../../i18n";
import { bucketOf, isProcess, isWaste, neverStops, processUsage } from "../overview";
import type { OverviewApi, OverviewGroup } from "./api";
import { MemoServiceRow } from "./ServiceRow";
import { rowSig } from "./rowSig";
import { rowGrid, SUBGRID } from "./grid";

export function ServiceGroups({ groups, ov }: { groups: readonly OverviewGroup[]; ov: OverviewApi }) {
  const { t, locale } = useI18n();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const usageColumn = groups.some((g) => g.rows.some((r) => processUsage(r.item)));
  return (
    <div data-service-groups="" className={`divide-y divide-border/60 ${ov.narrow ? "" : rowGrid(ov.dense, usageColumn)}`}>
      {groups.map((g) => {
        const processes = g.rows.filter((r) => isProcess(r.item));
        const statics = g.rows.filter((r) => r.item.runtime === "static").length;
        const always = processes.filter((r) => bucketOf(r.item) === "running" && neverStops(r.item, ov.idleOn(r.hostId))).length;
        const idle = g.rows.filter((r) => isWaste(r.item, ov.now, ov.idleOn(r.hostId))).length;
        const failed = g.rows.filter((r) => bucketOf(r.item) === "failed").length;
        const ask = processes.length ? ov.askDirector(processes) : null;
        const open = !folded.has(g.key);
        return (
          <section key={g.key} data-service-group={g.projectId ?? ""} className={`py-2 first:pt-0 ${ov.narrow ? "" : SUBGRID}`}>
            <header className="col-span-full flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 px-2 pb-1 text-xs">
              <button type="button" aria-expanded={open} onClick={() => setFolded((old) => { const next = new Set(old); if (!next.delete(g.key)) next.add(g.key); return next; })}
                className="flex min-w-0 items-center gap-1.5 rounded-sm font-semibold text-foreground">
                <Icon name={open ? "expand" : "collapsed"} size="xs" className="shrink-0 text-subtle" />
                <span className="min-w-0 truncate">{g.label}</span>
              </button>
              <span className="shrink-0 text-subtle">{[processes.length && t("services.ov.group.processes", { n: processes.length }), statics && t("services.ov.group.static", { n: statics }), g.rows.length - processes.length - statics > 0 && t("services.ov.group.other", { n: g.rows.length - processes.length - statics })].filter(Boolean).join(" · ")}</span>
              {always > 0 && <span data-group-forever={always} className="shrink-0 text-warn-text">{t("services.ov.group.forever", { n: always })}</span>}
              {idle > 0 && <span data-group-waste={idle} className="shrink-0 font-medium text-warn-text">{t("services.ov.group.waste", { n: idle })}</span>}
              {failed > 0 && <span data-group-failed={failed} className="shrink-0 text-danger">{t("services.ov.group.failed", { n: failed })}</span>}
              {ask && <button type="button" data-service-ask-director="" onClick={ask} title={t("services.ov.askDirector.hint")} className="ml-auto shrink-0 rounded px-1.5 py-0.5 text-accent hover:bg-accent/10">{t("services.ov.askDirector")}</button>}
            </header>
            {open && <ul className={ov.narrow ? "space-y-px" : `${SUBGRID} gap-y-px`}>{g.rows.map((row) => <MemoServiceRow key={row.key} row={row} ov={ov} usageColumn={usageColumn} sig={rowSig(row, ov, t, locale)} />)}</ul>}
          </section>
        );
      })}
    </div>
  );
}
