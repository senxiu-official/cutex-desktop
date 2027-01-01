// The 个人助理 surface with the scope 全部 (owner 2026-11-29): every assistant at once, on the right or in the main area.
// Tabs À LA UNE · 项目 · 请求 (the other five belong to one assistant; the (i) says so). À LA UNE: 待你确认 of all
// assistants — by time with each row saying whose, or by assistant under small avatar headers (按时间 | 按助理, kept on
// this device) — 在办 by time, and a card per assistant (what waits, its brief, its next item; a click scopes to it)
// with 创建. 项目: the union of the assistants' projects by host, each saying who covers it. 请求: every request (the
// former page's 全部请求). The header and the tabs stay; only the tab's body scrolls.
import { useMemo } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { PaFace } from "./PaMentions";
import { CountBadge, Tag } from "../../components/Tag";
import { InfoTip } from "../../components/settings/Form";
import { assistantRefs, availabilityKey, refKey, requestGroup } from "../../lib/personalAssistants";
import { usePa } from "../../lib/personalAssistantStore";
import { dataFlags, widthAtLeast, useSizeFlags } from "../../lib/sizeFlags";
import { services } from "../app";
import type { PaProjectRef } from "../../../../shared/personalAssistants";
import { AssistantPicker } from "./AssistantPicker";
import { HostNotes } from "./HostNotes";
import { paRows, rowKey, usePaHosts, usePaRefresh, type PaHost, type PaRow } from "./paHooks";
import { hhmm, useBrief, useTodayTimeline } from "./shelfData";
import { AssistantTag, DecideList, InFlightList, Section, type PaItem } from "./ShelfToday";
import { HostGroup, ProjectSearchBar, useProjectSearch } from "./ShelfProjects";
import { RequestList } from "./RequestList";
import { pickScope, setAlaUneScope, setDecideGrouping, useAlaUnePlace, useDecideGrouping } from "./alauneScope";
import { useSetShelf, useShelf } from "./shelfModel";

type AllTab = "today" | "projects" | "requests";
const ALL_TABS: readonly AllTab[] = ["today", "projects", "requests"];
const SIZES = { roomy: widthAtLeast(24), wide: widthAtLeast(56) };
const NO_ROWS: readonly PaRow[] = [];

/** Newest first: requests of several assistants by their last change. */
const byTime = (a: PaItem, b: PaItem) => (Date.parse(b.request.updatedAt) || 0) - (Date.parse(a.request.updatedAt) || 0);

export function AllShelf() {
  const { t, locale } = useI18n();
  const hosts = usePaHosts();
  const supported = useMemo(() => hosts.filter((h) => h.supported && h.online), [hosts]);
  usePaRefresh(supported);
  const byHost = usePa((s) => s.byHost);
  const rows = useMemo(() => (hosts.length ? paRows(hosts, byHost, locale) : NO_ROWS), [hosts, byHost, locale]);
  const { placement, conv } = useAlaUnePlace();
  // The place's tab (one set of tabs): a one-assistant tab shows as À LA UNE here and comes back with an assistant.
  const shelfTab = useShelf((s) => s.tab);
  const tab: AllTab = (ALL_TABS as readonly string[]).includes(shelfTab) ? (shelfTab as AllTab) : "today";
  const setShelf = useSetShelf();
  const setTab = (id: AllTab) => setShelf({ tab: id, ...(id === "requests" ? { project: null } : {}) });
  const [sizeRef, size] = useSizeFlags(SIZES);
  const decide = rows.reduce((n, r) => n + r.requests.filter((q) => requestGroup(q.state) === "decide").length, 0);
  const hostCount = new Set(rows.map((r) => r.hostId)).size;
  return (
    <div ref={sizeRef} {...dataFlags(size)} className="flex h-full min-h-0 flex-col bg-background" data-pa-shelf="all" data-pa-place={placement}>
      <div className="shrink-0" data-pa-top="">
        <div className="px-3 pt-2.5 pb-2" data-pa-shelf-header="">
          <div className="flex min-w-0 items-center gap-2">
            {placement !== "main" && <AssistantPicker rows={rows} hosts={hosts} shown={{ kind: "all" }} onPick={(p) => pickScope(p, placement, conv)} />}
            <span className="min-w-0 truncate text-caption/[inherit] text-subtle" data-pa-all-summary="">{t("personal-assistants.alaune.allSummary", { n: rows.length, hosts: hostCount })}</span>
          </div>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1 text-caption/[inherit] text-subtle" data-pa-shelf-date="">
            <span>{new Date().toLocaleDateString(locale, { month: "long", day: "numeric", weekday: "long" })} · {hhmm(Date.now())}</span>
            <HostNotes hosts={hosts} />
          </div>
        </div>
        {/* The page (main area) has them in its title-bar head (./PaHead). */}
        {placement !== "main" && (
        <div role="tablist" className="flex min-w-0 items-center gap-1 border-b border-border px-2 pt-1.5" data-pa-shelf-tabs="" data-pa-shelf-tabs-mode="flat">
          {ALL_TABS.map((id) => (
            <button key={id} role="tab" type="button" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} data-pa-shelf-tab={id} onClick={() => setTab(id)}
              className={`press -mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2 pb-1.5 text-xs whitespace-nowrap ${tab === id ? "border-accent font-medium text-foreground" : "border-transparent text-subtle hover:text-foreground"}`}>
              {t(`personal-assistants.shelf.tab.${id}` as MessageKey)}
              {id === "requests" && decide > 0 && <CountBadge count={decide} tone="attention" />}
            </button>
          ))}
          <span className="pb-1.5"><InfoTip>{t("personal-assistants.alaune.pickHint")}</InfoTip></span>
        </div>
        )}
      </div>
      <div className="min-h-0 flex-1" data-pa-body="">
        {tab === "today" ? <AllToday rows={rows} hosts={hosts} wide={size.wide} onPick={(r) => setAlaUneScope(placement, { kind: "one", hostId: r.hostId, assistantId: r.assistant.id }, conv)} />
          : tab === "projects" ? <AllProjects rows={rows} hosts={hosts} wide={size.wide} />
          : (
            <div className="h-full overflow-y-auto px-3 pt-2.5 pb-2" data-pa-scroll="" data-pa-shelf-requests="all">
              <RequestList rows={rows.flatMap((r) => r.requests.map((request) => ({ hostId: r.hostId, assistant: r.assistant, request })))} hosts={hosts} showAssistant showHost={hostCount > 1} readOnlyHosts={new Set(hosts.filter((h) => !h.online).map((h) => h.hostId))} loadedOnly={rows.some((r) => r.more)} />
            </div>
          )}
      </div>
    </div>
  );
}

/** 按时间 | 按助理: a two-way segmented switch in the 待你确认 header. */
function GroupingSwitch() {
  const { t } = useI18n();
  const by = useDecideGrouping();
  return (
    <span role="radiogroup" aria-label={t("personal-assistants.alaune.groupLabel")} className="inline-flex shrink-0 items-center rounded-md border border-border p-px text-caption/[inherit] font-normal" data-pa-decide-grouping={by}>
      {(["time", "assistant"] as const).map((id) => (
        <button key={id} type="button" role="radio" aria-checked={by === id} onClick={() => setDecideGrouping(id)} data-pa-grouping={id}
          className={`press rounded-sm px-1.5 leading-5 ${by === id ? "bg-surface-2 text-foreground" : "text-subtle hover:text-foreground"}`}>
          {t(id === "time" ? "personal-assistants.alaune.byTime" : "personal-assistants.alaune.byAssistant")}
        </button>
      ))}
    </span>
  );
}

function AllToday({ rows, hosts, wide, onPick }: { rows: readonly PaRow[]; hosts: readonly PaHost[]; wide: boolean; onPick(row: PaRow): void }) {
  const { t } = useI18n();
  const by = useDecideGrouping();
  const readOnly = (hostId: string) => !hosts.find((h) => h.hostId === hostId)?.online;
  const itemsOf = (group: "decide" | "open") => rows.flatMap((r) => r.requests.filter((q) => requestGroup(q.state) === group).map((request): PaItem => ({ hostId: r.hostId, assistant: r.assistant, request })));
  const decide = itemsOf("decide").sort(byTime);
  const open = itemsOf("open").sort(byTime);
  const groups = rows.map((r) => ({ row: r, items: decide.filter((i) => i.hostId === r.hostId && i.assistant.id === r.assistant.id) })).filter((g) => g.items.length > 0);
  const decisions = (
    <>
      {decide.length + open.length === 0 && (
        <div className="mx-3 mt-2.5 mb-1 flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-ui/[inherit] text-muted" data-pa-shelf-quiet="">
          <Icon name="ok" className="shrink-0 text-ok" />
          {t("personal-assistants.shelf.quiet")}
        </div>
      )}
      {decide.length > 0 && (
        <Section first title={t("personal-assistants.todayView.decide")} count={<CountBadge count={decide.length} tone="attention" />} extra={<GroupingSwitch />} attr="decide">
          {by === "assistant" ? (
            groups.map((g, i) => (
              <div key={rowKey(g.row.hostId, g.row.assistant.id)} data-pa-decide-group={g.row.assistant.id}>
                <button type="button" className="press flex min-w-0 items-center gap-1.5 px-3 pt-1.5 pb-0.5 hover:text-foreground" onClick={() => onPick(g.row)} data-tip={t("personal-assistants.alaune.showOne", { name: g.row.assistant.config.name })}>
                  <AssistantTag hostId={g.row.hostId} assistant={g.row.assistant} size={16} strong />
                  <CountBadge count={g.items.length} tone="attention" />
                </button>
                <DecideList items={g.items} hosts={hosts} readOnly={readOnly} details={wide} openFirst={i === 0} />
              </div>
            ))
          ) : (
            <DecideList items={decide} hosts={hosts} readOnly={readOnly} details={wide} labelled />
          )}
        </Section>
      )}
      {open.length > 0 && (
        <Section first={decide.length === 0} title={t("personal-assistants.todayView.open")} count={<CountBadge count={open.length} tone="accent" />} attr="open">
          <InFlightList items={open} hosts={hosts} readOnly={readOnly} labelled />
        </Section>
      )}
    </>
  );
  const multi = new Set(rows.map((r) => r.hostId)).size > 1;
  const cards = (
    <Section first={wide} title={t("personal-assistants.alaune.assistants")} count={<span className="font-normal text-subtle">{rows.length}</span>} attr="assistants">
      <div className="grid gap-2 px-3 pb-3">
        {rows.map((r) => <AssistantCard key={rowKey(r.hostId, r.assistant.id)} row={r} host={hosts.find((h) => h.hostId === r.hostId)} multi={multi} onPick={() => onPick(r)} />)}
        <button type="button" className="press flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-3 py-2 text-meta/[inherit] text-muted hover:bg-hover" onClick={() => services.ui.openPage("personal-assistants.page", { view: "new" })} data-pa-all-create="">
          <Icon name="add" />
          {t("personal-assistants.create")}
        </button>
      </div>
    </Section>
  );
  return wide ? (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-pa-shelf-today="all" data-pa-shelf-wide="">
      <div className="min-h-0 overflow-y-auto pb-1" data-pa-scroll="">{decisions}</div>
      <div className="min-h-0 overflow-y-auto border-l border-border pb-1" data-pa-scroll="">{cards}</div>
    </div>
  ) : (
    <div className="h-full overflow-y-auto pb-1" data-pa-scroll="" data-pa-shelf-today="all">{decisions}{cards}</div>
  );
}

/** One assistant in 全部: avatar, name, state when not ready, what waits, its latest brief and its next item. */
function AssistantCard({ row, host, multi, onPick }: { row: PaRow; host: PaHost | undefined; multi: boolean; onPick(): void }) {
  const { t } = useI18n();
  const a = row.assistant;
  const { brief } = useBrief(row.hostId, host, a);
  const { items } = useTodayTimeline(row.hostId, host, a);
  const now = Date.now();
  const next = items?.find((i) => i.at >= now) ?? null;
  const decide = row.requests.filter((q) => requestGroup(q.state) === "decide").length;
  const open = row.requests.filter((q) => requestGroup(q.state) === "open").length;
  const availability = row.view?.availability ?? "provisioning";
  const known = availabilityKey(availability, row.view?.availabilityReason);
  const state = availability === "ready" ? null : known ? t(`personal-assistants.availability.${known}` as MessageKey) : availability;
  return (
    <button type="button" className="press flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-surface px-3 py-2 text-left hover:bg-hover" onClick={onPick} data-pa-all-card={a.id}>
      <span className="flex min-w-0 items-center gap-2">
        <PaFace hostId={row.hostId} name={a.config.name} sessionId={a.sessionId} size={20} />
        <span className="min-w-0 truncate text-ui/[inherit] font-semibold">{a.config.name}</span>
        {multi && host && <span className="truncate text-caption/[inherit] text-subtle">{host.label}</span>}
        {state && <Tag tone="attention">{state}</Tag>}
        <span className="flex-1" />
        {decide > 0 && <CountBadge count={decide} tone="attention" title={t("personal-assistants.deskDecide", { n: decide })} />}
        {open > 0 && <CountBadge count={open} tone="accent" title={t("personal-assistants.deskOpen", { n: open })} />}
      </span>
      <span className="line-clamp-2 text-meta/[inherit] text-muted">
        {brief?.latest ? brief.latest.text : brief === null ? t("personal-assistants.todayView.briefUnsupported") : brief === undefined ? t("personal-assistants.rail.loading") : t("personal-assistants.todayView.briefOff")}
      </span>
      <span className="truncate text-caption/[inherit] text-subtle">{next ? t("personal-assistants.alaune.next", { time: hhmm(next.at), text: next.text }) : items ? t("personal-assistants.alaune.nothingNext") : ""}</span>
    </button>
  );
}

/** The assistants' projects together, by host; each says which assistants cover it (their avatars). */
function AllProjects({ rows, hosts, wide }: { rows: readonly PaRow[]; hosts: readonly PaHost[]; wide: boolean }) {
  const { t } = useI18n();
  const who = new Map<string, PaRow[]>();
  const unique: PaProjectRef[] = [];
  for (const r of rows) {
    for (const ref of assistantRefs(r.assistant)) {
      const k = refKey(ref);
      if (!who.has(k)) unique.push(ref);
      who.set(k, [...(who.get(k) ?? []), r]);
    }
  }
  const whereOf = (ref: PaProjectRef) => hosts.find((h) => h.instanceId === ref.instanceId);
  const search = useProjectSearch(unique, whereOf);
  const byHost = new Map<string, { where: PaHost | undefined; refs: PaProjectRef[] }>();
  for (const ref of search.matched) {
    const where = whereOf(ref);
    const key = where?.hostId ?? ref.instanceId;
    const g = byHost.get(key) ?? { where, refs: [] };
    g.refs.push(ref);
    byHost.set(key, g);
  }
  const covered = new Map([...who].map(([k, list]) => [k, list.map((r) => ({ hostId: r.hostId, assistant: r.assistant }))]));
  const requests = rows.flatMap((r) => r.requests);
  return (
    <div className="h-full overflow-y-auto pb-2" data-pa-scroll="" data-pa-shelf-projects="all">
      <div className="px-3 pt-2.5 pb-1.5 text-meta/[inherit] text-muted">{t("personal-assistants.shelf.projects.count", { n: who.size })}</div>
      <ProjectSearchBar search={search} />
      {[...byHost].map(([key, g]) => <HostGroup key={key} hostKey={key} where={g.where} refs={g.refs} requests={requests} showHost={byHost.size > 1} roles={null} why={null} wide={wide} covered={covered} />)}
    </div>
  );
}
