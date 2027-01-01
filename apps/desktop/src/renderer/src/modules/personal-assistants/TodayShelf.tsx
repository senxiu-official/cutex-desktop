// The 个人助理 surface for one assistant (owner 2026-11-29: the former 个人助理 page and 今日 Shelf as one, review
// pa-alaune), on the right or in the main area (./TodayPane AlaUne). Like the project view it draws a body header under
// the shell's pane header — the scope picker (全部 · each assistant · 创建, ./AssistantPicker) with the host chip, 打开对话
// unless beside its own conversation, and ⋯ (在主区打开 / 在右侧打开, 重命名, 头像, 停用, 归档) — then one row of underline
// tabs: À LA UNE (the former 今日) · 项目 · 请求 (a count of what waits) · 定期任务 · 笔记 · 设置 · 权限 · 历史 (the
// former page's cards in place). The header and the tabs stay; only the tab's body scrolls (owner 2026-11-29). When the measured tab row is too
// narrow for all nine (any font size or language) it falls back to 今日 · 项目 · 请求 · 管理 with the six as a second
// row of pills (./shelfModel `flatShelfTabs`, with hysteresis); the selection stays the same. ←/→ move through all. Designed first for the owner's half-screen Shelf (about 1280 px at
// 150 %): from 56 rem the tabs lay out side by side (decisions | brief and time line, list | card, project cards);
// narrower it is one column. Without any assistant: a first-run card.
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AssistantIcon } from "../../components/AgentIcons";
import { useI18n, type MessageKey } from "../../i18n";
import { Avatar } from "../../components/Avatar";
import { btn } from "../../components/Button";
import { CountBadge, Tag } from "../../components/Tag";
import type { PaAssistant, PaRequest } from "../../../../shared/personalAssistants";
import { openHostAgent } from "../../lib/hostLists";
import { requestGroup } from "../../lib/personalAssistants";
import { usePa } from "../../lib/personalAssistantStore";
import { ownerWindowOf, resizeObserverFor } from "../../lib/ownerWindow";
import { dataFlags, widthAtLeast, useSizeFlags } from "../../lib/sizeFlags";
import { services } from "../app";
import { AssistantDetail } from "./AssistantDetail";
import { useDefaultAssistantRef } from "./defaultAssistant";
import { paRows, projectName, usePaHosts, usePaRefresh, type PaHost } from "./paHooks";
import { hhmm } from "./shelfData";
import { isManageTab, shelfTabsMode, type ShelfTabsMode, MANAGE_TABS, PROGRESS_SHELF_TABS, SHELF_TABS, shownShelfTab, useSetShelf, useShelf, type ManageTab, type RequestFilter, type ShelfTab } from "./shelfModel";
import { openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { agentMenu } from "../../lib/menus";
import { paAgentOf } from "../../lib/paNames";
import { availabilityKey } from "../../lib/personalAssistants";
import { AssistantPicker } from "./AssistantPicker";
import { useAssistantActions } from "./assistantActions";
import { openAlaUneMain, openAlaUneShelf, pickScope, useAlaUnePlace } from "./alauneScope";
import { rowKey } from "./paHooks";
import { DecideRows, InFlightRows, RequestSplit, ShelfToday } from "./ShelfToday";
import { ShelfProjects } from "./ShelfProjects";
import { sidebarOf, useApp } from "../../store";
import { Icon } from "@cutex-desktop/ui-icons";
import { SettingsShell } from "../../components/settings/SettingsShell";

const NO_REQUESTS: readonly PaRequest[] = [];
const SHELF_SIZES = { roomy: widthAtLeast(24), wide: widthAtLeast(56) };

export function TodayShelf({ hostId, assistant, own, progress }: { hostId: string; assistant: PaAssistant; /** Beside its own conversation (else: the default assistant beside another one). */ own: boolean;
  /** The 「{{agent}}」 page's 进展 (./AgentLayout): a tab after 今日, only for the assistant's own conversation. */
  progress?: ReactNode }) {
  const { t } = useI18n();
  const hosts = usePaHosts();
  const host = hosts.find((h) => h.hostId === hostId);
  usePaRefresh(useMemo(() => (host?.supported && host.online ? [host] : []), [host]));
  const requests = usePa((s) => s.byHost[hostId]?.requests[assistant.id] ?? NO_REQUESTS);
  const hasProgress = !!progress && own;
  const tab = shownShelfTab(useShelf((s) => s.tab), hasProgress);
  const [sizeRef, size] = useSizeFlags(SHELF_SIZES);
  const readOnly = !host?.online;
  const decide = requests.filter((r) => requestGroup(r.state) === "decide").length;
  const { placement } = useAlaUnePlace();
  return (
    <div ref={sizeRef} {...dataFlags(size)} className="flex h-full min-h-0 flex-col bg-background" data-pa-shelf={assistant.id} data-pa-place={placement}>
      {/* The fixed top: header and tabs (never in the scroller). */}
      <div className="shrink-0" data-pa-top="">
        <ShelfHeader hostId={hostId} host={host} hosts={hosts} assistant={assistant} own={own} roomy={size.roomy} />
        {readOnly && <div className="px-3 pb-1 text-caption/[inherit] text-warn">{t("personal-assistants.offline", { host: host?.label ?? hostId })}</div>}
        {/* The page (main area) has them in its title-bar head (./PaHead). */}
        {placement !== "main" && <ShelfTabs tab={tab} decide={decide} tabs={hasProgress ? PROGRESS_SHELF_TABS : SHELF_TABS} />}
      </div>
      <div className="min-h-0 flex-1" data-pa-body="">
        {tab === "progress" ? <div className="h-full min-h-0" data-pa-shelf-progress="">{progress}</div>
          : tab === "today" ? <ShelfToday hostId={hostId} host={host} hosts={hosts} assistant={assistant} requests={requests} readOnly={readOnly} wide={size.wide} />
          : tab === "projects" ? <ShelfProjects hostId={hostId} host={host} hosts={hosts} assistant={assistant} requests={requests} wide={size.wide} />
          : tab === "requests" ? <ShelfRequests hostId={hostId} host={host} hosts={hosts} assistant={assistant} requests={requests} readOnly={readOnly} wide={size.wide} />
          : isManageTab(tab) ? <ShelfManage hostId={hostId} hosts={hosts} assistant={assistant} tab={tab} /> : null}
      </div>
    </div>
  );
}

const TAB_GAP = 4;
const TOP_TABS: readonly ShelfTab[] = ["today", "projects", "requests"];
const TOP_PROGRESS_TABS: readonly ShelfTab[] = ["today", "progress", "projects", "requests"];
const tabLabel = (t: (k: MessageKey) => string, id: ShelfTab) => t((isManageTab(id) ? `personal-assistants.tab.${id}` : `personal-assistants.shelf.tab.${id}`) as MessageKey);

/**
 * The tab row: all nine flat when their natural widths (a hidden ruler) fit the row, measured on every resize; else
 * 今日 · 项目 · 请求 · 管理 and the management tabs as a second row of pills.
 */
function ShelfTabs({ tab, decide, tabs }: { tab: ShelfTab; decide: number; tabs: readonly ShelfTab[] }) {
  const top = tabs.includes("progress") ? TOP_PROGRESS_TABS : TOP_TABS;
  const { t } = useI18n();
  const setShelf = useSetShelf();
  const select = (id: ShelfTab) => setShelf({ tab: id, ...(id === "requests" ? { project: null } : {}) });
  const row = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ShelfTabsMode>("flat");
  const flatRef = useRef(true);
  const flat = mode === "flat";
  const measure = useCallback(() => {
    const el = row.current, r = ruler.current;
    if (!el || !r) return;
    const style = getComputedStyle(el);
    const width = el.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    const cells = [...r.children] as HTMLElement[];
    const sum = (list: HTMLElement[]) => list.reduce((n, c) => n + c.getBoundingClientRect().width, 0) + Math.max(0, list.length - 1) * TAB_GAP;
    const tabCells = cells.filter((c) => c.dataset.paShelfRulerCell !== "manage");
    const need = sum(tabCells);
    // The grouped row: its top tabs and 管理.
    const groupedNeed = sum(cells.filter((c) => c.dataset.paShelfRulerCell === "manage" || top.includes(c.dataset.paShelfRulerCell as ShelfTab)));
    const next = shelfTabsMode(flatRef.current, need, groupedNeed, width);
    flatRef.current = next === "flat";
    setMode(next);
  }, [top]);
  useLayoutEffect(() => {
    measure();
    const el = row.current;
    const ro = el ? resizeObserverFor(el, measure) : null;
    if (!el || !ro) return;
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, decide, t, tabs, top]);
  const badge = (id: ShelfTab) => (id === "requests" && decide > 0 ? <CountBadge count={decide} tone="attention" /> : null);
  const active = tabs.indexOf(tab);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const next = tabs[(active + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]!;
    select(next);
    const root = e.currentTarget;
    ownerWindowOf(root).requestAnimationFrame(() => (root.querySelector(`[data-pa-shelf-tab="${next}"], [data-pa-shelf-manage-tab="${next}"]`) as HTMLElement | null)?.focus());
  };
  const managing = isManageTab(tab);
  return (
    <div className="relative shrink-0" onKeyDown={onKey} data-pa-shelf-tabs-mode={mode}>
      <div ref={row} role="tablist" className={`flex min-w-0 items-center gap-1 overflow-hidden border-b border-border px-2 pt-1.5 ${mode === "wrap" ? "flex-wrap gap-y-1" : ""}`} data-pa-shelf-tabs="">
        {(flat ? tabs : top).map((id) => <TabButton key={id} id={id} on={tab === id} label={tabLabel(t, id)} badge={badge(id)} onClick={() => select(id)} />)}
        {!flat && (
          <button role="tab" type="button" aria-selected={managing} tabIndex={managing ? 0 : -1} data-pa-shelf-tab="manage" onClick={() => setShelf({ tab: "manage" })}
            className={`press -mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2 pb-1.5 text-xs whitespace-nowrap ${managing ? "border-accent font-medium text-foreground" : "border-transparent text-subtle hover:text-foreground"}`}>
            {t("personal-assistants.shelf.tab.manage")}
          </button>
        )}
      </div>
      {!flat && managing && (
        <div role="tablist" className="flex shrink-0 flex-wrap items-center gap-1 px-3 pt-2.5" data-pa-shelf-manage-tabs="">
          {MANAGE_TABS.map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => select(id)} data-pa-shelf-manage-tab={id}
              className={`press inline-flex shrink-0 items-center rounded-full border px-2 py-px text-caption/[inherit] ${tab === id ? "border-accent/40 bg-accent/10 text-accent" : "border-border text-muted hover:bg-hover"}`}>
              {tabLabel(t, id)}
            </button>
          ))}
        </div>
      )}
      {/* Every tab at its natural width, for the fit (never seen, never focused). */}
      <div ref={ruler} aria-hidden className="pointer-events-none invisible absolute top-0 left-0 flex h-0 items-center gap-1 overflow-hidden whitespace-nowrap" data-pa-shelf-ruler="">
        {tabs.map((id) => <RulerCell key={id} id={id}>{tabLabel(t, id)}{badge(id)}</RulerCell>)}
        <RulerCell id="manage">{t("personal-assistants.shelf.tab.manage")}</RulerCell>
      </div>
    </div>
  );
}

function RulerCell({ id, children }: { id: string; children: ReactNode }) {
  return <span className="flex shrink-0 items-center gap-1.5 px-2 text-xs font-medium whitespace-nowrap" data-pa-shelf-ruler-cell={id}>{children}</span>;
}

function TabButton({ id, on, label, badge, onClick }: { id: ShelfTab; on: boolean; label: string; badge?: React.ReactNode; onClick(): void }) {
  return (
    <button role="tab" type="button" aria-selected={on} tabIndex={on ? 0 : -1} data-pa-shelf-tab={id} onClick={onClick}
      className={`press -mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2 pb-1.5 text-xs whitespace-nowrap ${on ? "border-accent font-medium text-foreground" : "border-transparent text-subtle hover:text-foreground"}`}>
      {label}
      {badge}
    </button>
  );
}

/**
 * The body header (the project view's look): avatar and name (beside another conversation a click opens the assistant's
 * own, as the conversation header's does), host chip; 管理 on the right (icon only when narrow).
 */
function ShelfHeader({ hostId, host, hosts, assistant, own, roomy }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; own: boolean; roomy: boolean }) {
  const { t, locale } = useI18n();
  const a = assistant;
  const session = useApp((s) => (a.sessionId ? sidebarOf(s, hostId)?.active.find((x) => x.cutexSessionId === a.sessionId) ?? null : null));
  const stored = useDefaultAssistantRef();
  const isDefault = !!stored && stored.hostId === hostId && stored.assistantId === a.id;
  const byHost = usePa((s) => s.byHost);
  const rows = useMemo(() => paRows(hosts, byHost, locale), [hosts, byHost, locale]);
  const view = byHost[hostId]?.views[a.id] ?? null;
  const { placement, conv } = useAlaUnePlace();
  const tab = useShelf((s) => s.tab);
  const readOnly = !host?.online;
  const act = useAssistantActions(hostId, a, session);
  const availability = view?.availability ?? null;
  const knownAvailability = availability ? availabilityKey(availability, view?.availabilityReason) : null;
  const notReady = availability && availability !== "ready" ? (knownAvailability ? t(`personal-assistants.availabilityHint.${knownAvailability}` as MessageKey) : t("personal-assistants.availabilityHint.unknown", { state: availability })) : null;
  // ⋯: where it shows (the same surface in the other place, on this assistant and tab), then the assistant itself.
  const more = (el: HTMLElement) => {
    const items: MenuEntry[] = [
      placement === "shelf"
        ? { label: t("personal-assistants.alaune.openMain"), icon: <Icon name="openWindow" />, onSelect: () => openAlaUneMain({ host: hostId, id: a.id, tab }) }
        : { label: t("personal-assistants.alaune.openRight"), icon: <Icon name="openSide" />, onSelect: () => openAlaUneShelf({ host: hostId, id: a.id, tab }) },
    ];
    if (readOnly || act.busy) {
      items.push({ label: readOnly ? t("personal-assistants.offline", { host: host?.label ?? hostId }) : t("common.loading"), note: true, disabled: true, onSelect: () => {} });
    } else if (a.lifecycle === "archived") {
      items.push({ label: t("personal-assistants.archive.restore"), icon: <Icon name="unarchive" />, onSelect: () => act.setArchived(false) });
    } else {
      items.push(a.enabled
        ? { label: t("personal-assistants.disable"), icon: <Icon name="power" />, armed: t("personal-assistants.disableHint"), onSelect: () => act.setEnabled(false) }
        : { label: t("personal-assistants.enable"), icon: <Icon name="power" />, onSelect: () => act.setEnabled(true) });
      if (session && paAgentOf(hostId, session.cutexSessionId)?.assistantId === a.id) {
        items.push("separator", ...agentMenu(session, t, hostId));
      } else {
        items.push(
          { label: t("personal-assistants.rename.menu"), icon: <Icon name="edit" />, onSelect: () => void act.rename() },
          { label: t("personal-assistants.avatar.menu"), icon: <Icon name="avatar" />, disabled: !session, info: session ? undefined : t("personal-assistants.avatar.noSession"), onSelect: act.avatar },
          "separator",
          a.lifecycle === undefined
            ? { label: t("personal-assistants.archive.menu"), icon: <Icon name="archive" />, disabled: true, info: t("personal-assistants.archive.unsupported"), onSelect: () => {} }
            : a.lifecycle === "active" && { label: t("personal-assistants.archive.menu"), icon: <Icon name="archive" />, armed: t("personal-assistants.archive.armed"), danger: true, onSelect: () => act.setArchived(true) },
        );
      }
    }
    openMenuFrom(el, items);
  };
  return (
    <div className="px-3 pt-2.5 pb-2" data-pa-shelf-header="">
      <div className="flex min-w-0 items-center gap-2">
        {/* The scope: 全部 (more than one assistant), each assistant, 创建. */}
        {placement !== "main" && (
          <AssistantPicker rows={rows} hosts={hosts} shown={{ kind: "assistant", key: rowKey(hostId, a.id) }} hostInFace={false}
            onPick={(p) => pickScope(p, placement, conv)} />
        )}
        {host && (
          <span className="inline-flex min-w-0 shrink items-center gap-1 rounded-full bg-surface-2 px-1.5 py-px text-caption/[inherit] text-muted">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: host.look?.color ?? undefined }} />
            <span className="truncate">{host.label}</span>
          </span>
        )}
        {isDefault && roomy && <Tag tone="neutral">{t("personal-assistants.default.tag")}</Tag>}
        <span className="flex-1" />
        {/* 打开对话, unless beside its own conversation. */}
        {!own && a.sessionId && (
          <button type="button" className={btn({ size: "sm", variant: placement === "main" ? "primary" : "secondary" })} onClick={() => void openHostAgent(hostId, a.sessionId!)} data-tip={roomy ? undefined : t("personal-assistants.open")} aria-label={t("personal-assistants.open")} data-pa-shelf-open="">
            <Icon name="messageNote" />
            {roomy && <span>{t("personal-assistants.open")}</span>}
          </button>
        )}
        <button type="button" className="press shrink-0 rounded-md p-1 text-muted hover:bg-hover hover:text-foreground" aria-label={t("personal-assistants.more")} data-tip={t("personal-assistants.more")} data-pa-more="" onClick={(e) => more(e.currentTarget)}>
          <Icon name="more" size="md" />
        </button>
      </div>
      <div className="mt-1 truncate text-caption/[inherit] text-subtle" data-pa-shelf-date="">
        {new Date().toLocaleDateString(locale, { month: "long", day: "numeric", weekday: "long" })} · {hhmm(Date.now())}
        {!own && placement === "shelf" && <span data-pa-today-showing-default=""> · {t("personal-assistants.todayView.showingDefault")}</span>}
        {notReady && <span className="text-warn" data-pa-availability-hint=""> · {notReady}</span>}
      </div>
      {a.nameSync?.state === "conflict" && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-caption/[inherit] text-warn" role="status" data-pa-name-conflict="">
          <span>{a.nameSync.holders.length ? t("personal-assistants.nameConflict", { name: a.nameSync.holders.map((h) => h.name).join(t("personal-assistants.pscope.sep")) }) : t("personal-assistants.nameConflictAny")}</span>
          {!readOnly && <button type="button" className="press text-accent hover:underline" disabled={act.busy} onClick={() => void act.rename()}>{t("personal-assistants.rename.menu")}</button>}
        </div>
      )}
      {a.nameSync?.state === "pending" && <div className="mt-1 text-caption/[inherit] text-subtle" data-pa-name-pending="">{t("personal-assistants.namePending")}</div>}
      {act.error && <div className="mt-1 text-caption/[inherit] text-danger" role="alert">{act.error}</div>}
    </div>
  );
}


const FILTERS: readonly RequestFilter[] = ["decide", "open", "done"];

/** 请求: filter chips (the project view's), 待你确认 as cards, the rest as rows; optionally one project only. */
function ShelfRequests({ hostId, host, hosts, assistant, requests, readOnly, wide }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; requests: readonly PaRequest[]; readOnly: boolean; wide: boolean }) {
  const { t } = useI18n();
  const filter = useShelf((s) => s.requests);
  const project = useShelf((s) => s.project);
  const setShelf = useSetShelf();
  const scoped = project ? requests.filter((r) => r.projectId === project) : requests;
  const count = (f: RequestFilter) => scoped.filter((r) => requestGroup(r.state) === f).length;
  const rows = scoped.filter((r) => requestGroup(r.state) === filter);
  return (
    <div className="h-full overflow-y-auto pb-2" data-pa-scroll="" data-pa-shelf-requests={filter}>
      <div className="flex min-w-0 flex-wrap items-center gap-1 px-3 pt-2.5 pb-2">
        {FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setShelf({ requests: f })} data-pa-shelf-filter={f}
            className={`press inline-flex items-center gap-1 rounded-full border px-2 py-px text-caption/[inherit] ${filter === f ? "border-accent/40 bg-accent/10 text-accent" : "border-border text-muted hover:bg-hover"}`}>
            {t(`personal-assistants.shelf.filter.${f}` as MessageKey)}
            <span className="tabular-nums opacity-70">{count(f)}</span>
          </button>
        ))}
        {project && (
          <button type="button" className="press inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-px text-caption/[inherit] text-muted hover:bg-hover" onClick={() => setShelf({ project: null })} data-tip={t("personal-assistants.shelf.clearProject")}>
            {projectName(host, project)}
            <Icon name="close" size="xs" />
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <div className="flex min-h-[96px] flex-col items-center justify-center gap-1.5 px-6 py-4 text-center">
          <Icon name="today" size="lg" className="text-subtle" />
          <div className="text-ui/[inherit] text-muted">{t(`personal-assistants.shelf.filterNone.${filter}` as MessageKey)}</div>
        </div>
      ) : wide ? (
        <RequestSplit hostId={hostId} host={host} hosts={hosts} assistant={assistant} rows={rows} readOnly={readOnly} />
      ) : filter === "decide" ? (
        <DecideRows hostId={hostId} host={host} hosts={hosts} assistant={assistant} rows={rows} readOnly={readOnly} />
      ) : (
        <InFlightRows hostId={hostId} host={host} hosts={hosts} assistant={assistant} rows={rows} readOnly={readOnly} />
      )}
    </div>
  );
}

/** A management tab (定期任务 … 历史): the former page's cards in place (a 定期任务 an owner notice asked for first). */
function ShelfManage({ hostId, hosts, assistant, tab }: { hostId: string; hosts: readonly PaHost[]; assistant: PaAssistant; tab: ManageTab }) {
  const { locale } = useI18n();
  const byHost = usePa((s) => s.byHost);
  const setShelf = useSetShelf();
  const asked = useShelf((s) => s.templateFocus);
  const focus = asked && asked.hostId === hostId && asked.assistantId === assistant.id ? asked : null;
  const row = useMemo(() => paRows(hosts, byHost, locale).find((r) => r.hostId === hostId && r.assistant.id === assistant.id), [hosts, byHost, locale, hostId, assistant.id]);
  return (
    <div className="flex h-full min-h-0 flex-col" data-pa-shelf-manage-body={tab}>
      {/* The settings shell (owner 2026-12-16): the tab's sections in a fixed row under the tabs, the cards scrolling below. */}
      <SettingsShell key={tab} scrollerProps={{ "data-pa-scroll": "" }}>
        {row ? <AssistantDetail key={JSON.stringify([hostId, row.assistant.id])} row={row} hosts={hosts} refreshKey={byHost[hostId]?.loadedAt} tab={tab} onTab={(x) => setShelf({ tab: x, ...(x === "requests" ? { project: null } : {}) })} focus={focus} /> : null}
      </SettingsShell>
    </div>
  );
}

/** The 今日 tab alone (the portrait band's open body). */
export function ShelfTodayFor({ hostId, assistant }: { hostId: string; assistant: PaAssistant }) {
  const hosts = usePaHosts();
  const host = hosts.find((h) => h.hostId === hostId);
  usePaRefresh(useMemo(() => (host?.supported && host.online ? [host] : []), [host]));
  const requests = usePa((s) => s.byHost[hostId]?.requests[assistant.id] ?? NO_REQUESTS);
  return <ShelfToday hostId={hostId} host={host} hosts={hosts} assistant={assistant} requests={requests} readOnly={!host?.online} wide={false} />;
}

/** No assistant yet: what it does in three lines and 创建 (the project view's empty-state look, with a primary action). */
export function ShelfFirstRun() {
  const { t } = useI18n();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center" data-pa-shelf-first-run="">
      <AssistantIcon size={18} className="text-subtle" aria-hidden />
      <div className="text-ui/[inherit] font-medium">{t("personal-assistants.shelf.first.title")}</div>
      <ol className="flex max-w-[300px] flex-col gap-1 text-left text-meta/[inherit] text-muted">
        {(["one", "two", "three"] as const).map((k, i) => (
          <li key={k} className="flex gap-2"><span className="w-4 shrink-0 text-right font-fixed text-subtle">{i + 1}</span>{t(`personal-assistants.shelf.first.${k}` as MessageKey)}</li>
        ))}
      </ol>
      <button type="button" className={`mt-1 ${btn({ variant: "primary" })}`} onClick={() => services.ui.openPage("personal-assistants.page", { view: "new" })} data-pa-shelf-create="">
        {t("personal-assistants.todayView.create")}
      </button>
    </div>
  );
}
