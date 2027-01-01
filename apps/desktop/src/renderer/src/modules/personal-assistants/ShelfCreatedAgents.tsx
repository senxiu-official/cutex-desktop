// The 项目 tab's second part (owner 2026-11-30): the standalone agents this assistant created (./createdAgents) — face,
// name, status and last activity; a row opens its conversation. Newest activity first, CREATED_PAGE at a time (再显示),
// with a name search once there are more than a page.
import { useCallback, useMemo, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { AgentIcon } from "../../components/AgentIcons";
import { useI18n, type MessageKey } from "../../i18n";
import { InfoTip } from "../../components/settings/Form";
import { StatusAvatar } from "../../components/AgentStatus";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { openHostAgent } from "../../lib/hostLists";
import { shownName, type AgentRow } from "../../lib/sidebar";
import { relativeTime, STATUS_DOT } from "../../lib/sidebarView";
import { lastSeen } from "../../lib/offlineAgents";
import { activityTimesOf } from "../../lib/sessionsMeta";
import { sidebarOf, useApp } from "../../store";
import { CREATED_PAGE, createdStandalone, searchCreated } from "./createdAgents";

const STATUS_KEY: Record<AgentRow["status"], MessageKey> = {
  needsInput: "agentStatus.needsYou",
  running: "status.running",
  idle: "status.idle",
  offline: "status.offline",
  unknown: "status.unknown",
  error: "status.error",
};

export function ShelfCreatedAgents({ hostId, assistant, wide = false }: { hostId: string; assistant: PaAssistant; wide?: boolean }) {
  const { t } = useI18n();
  const snapshot = useApp((s) => sidebarOf(s, hostId));
  // Activity previews are the focus host's (like the sidebar's times): other hosts' rows use cutex's own time.
  const times = useApp((s) => ((s.hosts?.active ?? "local") === hostId ? activityTimesOf(s.activity) : null));
  const lastOf = useCallback((r: AgentRow) => lastSeen(r, times?.[r.id]), [times]);
  const all = useMemo(() => createdStandalone(snapshot, hostId, assistant.sessionId, lastOf), [snapshot, hostId, assistant.sessionId, lastOf]);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(CREATED_PAGE);
  const rows = useMemo(() => searchCreated(all, query), [all, query]);
  const page = rows.slice(0, shown);
  const searchLabel = t("personal-assistants.shelf.created.search");
  return (
    <section className="pt-2" data-pa-created="" data-pa-created-count={all.length}>
      <div className="flex min-w-0 items-center gap-1.5 px-3 pt-1 pb-1.5">
        <span className="min-w-0 truncate text-meta/[inherit] font-medium text-muted">{t("personal-assistants.shelf.created.title", { n: all.length })}</span>
        <InfoTip>{t("personal-assistants.shelf.created.info")}</InfoTip>
        <span className="flex-1" />
        {all.length > CREATED_PAGE && (
          <label className="flex h-6 w-44 min-w-0 shrink items-center gap-1 rounded-ctl border border-border bg-background px-1.5 focus-within:border-accent">
            <Icon name="search" size="xs" className="shrink-0 text-subtle" />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setShown(CREATED_PAGE); }} placeholder={searchLabel} aria-label={searchLabel} className="min-w-0 flex-1 bg-transparent text-meta outline-none placeholder:text-subtle" data-pa-created-search="" />
          </label>
        )}
      </div>
      {all.length === 0 ? (
        <div className="flex items-center gap-1.5 px-3 pb-2 text-caption/[inherit] text-subtle" data-pa-created-none="">
          <AgentIcon size={14} aria-hidden />
          {t("personal-assistants.shelf.created.none")}
        </div>
      ) : rows.length === 0 ? (
        <div className="px-3 pb-2 text-caption/[inherit] text-subtle" data-pa-created-nomatch="">{t("personal-assistants.shelf.created.noMatch")}</div>
      ) : (
        <ul className={wide ? "grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-2 px-2" : "px-1"}>
          {page.map((r) => <CreatedRow key={r.id} hostId={hostId} row={r} last={lastOf(r)} />)}
        </ul>
      )}
      {rows.length > shown && (
        <button type="button" className="press mx-3 mt-1 rounded-sm text-caption/[inherit] text-accent hover:underline" onClick={() => setShown((n) => n + CREATED_PAGE)} data-pa-created-more="">
          {t("personal-assistants.shelf.created.more", { n: Math.min(CREATED_PAGE, rows.length - shown), left: rows.length - shown })}
        </button>
      )}
    </section>
  );
}

function CreatedRow({ hostId, row, last }: { hostId: string; row: AgentRow; last: number }) {
  const { t } = useI18n();
  const name = shownName(row);
  return (
    <li>
      <button type="button" className="press flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover" onClick={() => void openHostAgent(hostId, row.id)} data-tip={t("personal-assistants.shelf.created.open", { name })} data-pa-created-row={row.id}>
        <StatusAvatar hostId={hostId} name={row.name} initial={row.initial} color={row.color} avatar={row.session.avatar} seed={row.session.cutexSessionId} size={28} signal={row.status === "running" ? "running" : "idle"} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui/[inherit] font-medium">{name}</span>
          <span className="flex min-w-0 items-center gap-1 text-caption/[inherit] text-subtle">
            <span className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[row.status]}`} aria-hidden />
            <span className="truncate">{t(STATUS_KEY[row.status])}</span>
            {last > 0 && <span className="shrink-0">· {relativeTime(last)}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}
