// The 个人助理 page: the 个人助理 surface in the main area (owner 2026-11-29: the former page and the 今日 Shelf as one,
// ./TodayPane AlaUne). Its scope and tabs are the main area's own (./alauneScope, ./shelfModel useMainShelf); a link
// with the former page's params (`host` + `id`, `tab`, `view=requests`, `template` + `review` …) lands on that scope
// and tab. `view=new` is the 创建个人助理 form. Hosts are read on open, on focus and reconnection (lib/personalAssistantStore).
import { useEffect, useMemo } from "react";
import { useI18n } from "../../i18n";
import { usePa } from "../../lib/personalAssistantStore";
import { useApp } from "../../store";
import type { PageParams } from "../slots";
import { CreateAssistant } from "./AssistantForm";
import { AssistantPicker } from "./AssistantPicker";
import { paRows, usePaHosts, usePaRefresh } from "./paHooks";
import { AlaUne } from "./TodayPane";
import { applyAsk, askFromParams, openAlaUneMain, PA_PAGE, pickScope } from "./alauneScope";

export function AssistantsPage({ params }: { params: PageParams }) {
  const { locale } = useI18n();
  const hosts = usePaHosts();
  const supported = useMemo(() => hosts.filter((h) => h.supported && h.online), [hosts]);
  usePaRefresh(supported);
  const byHost = usePa((s) => s.byHost);
  const rows = useMemo(() => paRows(hosts, byHost, locale), [hosts, byHost, locale]);
  // A link's ask: the main area's scope and tab (a later open without params keeps what the owner chose here).
  const key = JSON.stringify(params);
  useEffect(() => {
    const ask = askFromParams(params, true);
    if (ask) applyAsk("main", ask);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` is the params
  if (params.view === "new") {
    return (
      <main className="flex min-w-0 flex-1 flex-col" data-pa-page="" data-pa-create="">
        <div className="flex min-h-0 min-w-0 flex-1">
          <CreateAssistant
            key={`new:${params.host ?? ""}`}
            hosts={hosts}
            initialHost={params.host ? String(params.host) : undefined}
            picker={rows.length > 0 ? <AssistantPicker rows={rows} hosts={hosts} shown={{ kind: "new" }} onPick={(p) => (p.kind === "new" ? undefined : (pickScope(p, "main", null), useApp.setState({ view: { kind: "page", page: PA_PAGE, params: {} } })))} /> : undefined}
            onCreated={(hostId, id) => openAlaUneMain({ host: hostId, id })}
          />
        </div>
      </main>
    );
  }
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col" data-pa-page="">
      <AlaUne placement="main" hostId={null} sessionId={null} />
    </main>
  );
}
