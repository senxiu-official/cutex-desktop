import { isImeComposing } from "../lib/ime";
import { ICONS } from "@cutex-desktop/ui-icons";
// Settings page (DESIGN §4.5; layout per docs/research/settings-audit-20261008.md): grouped left
// nav (this machine → connection → the connected host); every page starts with a source tag saying
// where its settings live (本机 / 主机 · name / codex 配置 · name). Pages are `settings.page` items
// contributed by modules (docs/desktop-modules.md §9 step 1); this file owns only the group order
// and the outlets. Settings itself is the shell's `main.page` item `shell.settings` (params.tab), with
// SettingsNav as its Aside. Multi-host (P1 step 2c, RFC §9.3): host pages get a host picker in their
// header (lib/settingsHost) and read / write that host (lib/targetHost provider).
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { preloadPage } from "../lib/lazyPage";
import { Check, Search, SlidersHorizontal, X } from "lucide-react";
import { bridge } from "../bridge";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../i18n";
import { matchIntents } from "../lib/settingsIntents";
import { QUICK_NAV_CLOSED, quickNavSelectable, useQuickNavRows, type QuickNavOpen, type QuickNavRow } from "../lib/quickNavView";
import { resetDragonSize } from "../lib/aboutDragon";
import { navTabSetOf, SETTINGS_NAV_UNTITLED, settingsNavGroups, settingsNavPage, settingsNavRows, settingsTab, subPageOfAnchor } from "../lib/settingsNav";
import { firstResult, flattenResults, highlightParts, resultCount, searchSettings, type Ranges, type SettingsSearchHit } from "../lib/settingsSearch";
import { requestSettingsReveal, useSettingsReveal, useSettingsSearchIndex } from "../lib/settingsSearchView";
import { profileSearchAnchor } from "../lib/settingsProfileSearch";
import { en as searchEn, zhCN as searchZh } from "../lib/settingsSearchIaMessages";
import { hostPickerMode } from "../lib/hostPick";
import { beforeProfileExit, openSettingsShelf } from "../lib/settingsShelf";
import { AllHostsContext, SETTINGS_HOST_PAGES, SETTINGS_MEMBER_PAGES, useSettingsHost, useSettingsHostFollowsFocus, useSettingsTarget } from "../lib/settingsHost";
import { useSettingsAllHosts } from "../lib/settingsAllHosts";
import { TargetHostContext } from "../lib/targetHost";
import { useHostAccess } from "../lib/hostAccess";
import { useHostScope } from "../lib/useHostScope";
import { isSettingsHostPage, settingsPageHasHostPicker } from "../lib/settingsGate";
import { SettingsHostFrame, SettingsHostSwitcher } from "./SettingsHostFrame";
import { ItemBoundary } from "../modules/Outlet";
import { useSlot } from "../modules/react";
import type { AppSlotEntry, PageParams } from "../modules/slots";
import { useApp, type SettingsTab } from "../store";
import { noteCustomizeOpener, type CustomizeRegion } from "../lib/customize";
import { holdPageBody, PageBody, SUBNAV_ITEM, SUBNAV_OFF, SUBNAV_ON } from "./Page";
import { BackLink, EmptyState, Button, Section, SettingsPage, TextLink } from "./settings/Form";
import { Tag } from "./Tag";
import { keyVar, matchesCommand } from "../lib/keybindings";
import { isHTMLElement } from "../lib/ownerWindow";
import { useOwnerWindow } from "../lib/ownerContext";

function NavRow({ entry, current, label }: { entry: AppSlotEntry<"settings.page">; current: boolean; /** A tab set's row: its name (it opens this, its first page). */ label?: string }) {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const { item } = entry;
  const badge = item.useBadge?.() ?? null;
  const Icon = item.icon;
  const disabled = entry.mode !== "show";
  const preload = () => { if (!disabled) void preloadPage(item.Page); };
  return (
    <button
      aria-current={current ? "page" : undefined}
      disabled={disabled}
      onPointerEnter={preload}
      onFocus={preload}
      title={disabled && !entry.waiting ? t("modules.needsCapability", { list: entry.missing.join(", ") }) : undefined}
      onClick={() => {
        // Hold the current page until the next one is ready (no building up card by card).
        if (!current) holdPageBody();
        openSettings(item.page);
      }}
      className={`${SUBNAV_ITEM} ${current ? SUBNAV_ON : SUBNAV_OFF} press ${disabled && !current ? "opacity-60" : ""} focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none`}
    >
      <Icon size={15} strokeWidth={1.75} className="shrink-0" />
      <span className="truncate">{label ?? t(item.titleKey)}</span>
      {badge?.dot && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-danger" aria-label={t("settings.about.attention")} />}
      {badge?.text && <Tag className="ml-auto">{badge.text}</Tag>}
    </button>
  );
}

/**
 * Settings nav, the full window height (App puts it left of the title bar): it replaces the app
 * sidebar and its title-bar row (host switcher, sidebar toggle), so 返回 is its first row, level
 * with the breadcrumb. The top row is a window drag region; on macOS it clears the traffic lights.
 */
export function SettingsNav({ params }: { params: PageParams }) {
  const win = useOwnerWindow();
  const tab = settingsTab(params);
  const { t } = useI18n();
  const closePage = useApp((s) => s.closePage);
  const pages = useSlot("settings.page");
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // Leaving Settings: the 关于 app icon starts small next time; the host pages edit the focus host again.
  useEffect(() => resetDragonSize, []);
  useSettingsHostFollowsFocus();
  // Ctrl+F (anywhere) or "/" (outside a text field) focuses the search box while Settings is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (!matchesCommand("settingsSearch", e)) return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, []);
  return (
    <nav aria-label={t("settings.title")} className="flex w-52 shrink-0 flex-col bg-transparent select-none">
      <div className={`flex h-10 shrink-0 items-center px-2 [app-region:drag] ${bridge.window?.nativeControls === "left" ? "pl-[76px]" : ""}`}>
        <button onClick={closePage} className={`${SUBNAV_ITEM} ${SUBNAV_OFF} press [app-region:no-drag]`}>
          <ICONS.back size={16} strokeWidth={1.75} className="shrink-0" />
          <span className="truncate">{t("settings.back")}</span>
        </button>
      </div>
      <div className="relative shrink-0 px-2 pt-1">
        <Search size={14} className="pointer-events-none absolute top-1/2 left-4 mt-0.5 -translate-y-1/2 text-subtle" />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={query.trim() !== ""}
          aria-controls="settings-search-results"
          aria-label={t("shell.settingsSearch.placeholder")}
          title={t("shell.settingsSearch.title", keyVar("settingsSearch", " · "))}
          placeholder={t("shell.settingsSearch.placeholder")}
          value={query}
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              if (query) setQuery("");
              else e.currentTarget.blur();
            }
          }}
          className="w-full rounded-md border border-border bg-background py-1 pr-6 pl-7 text-ui/[inherit] outline-none select-text placeholder:text-subtle focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            aria-label={t("shell.settingsSearch.clear")}
            title={t("shell.settingsSearch.clear")}
            onClick={() => (setQuery(""), input.current?.focus())}
            className="press absolute top-1/2 right-3 mt-0.5 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-foreground"
          >
            <X size={12} />
          </button>
        )}
      </div>
      {query.trim() ? (
        <SettingsSearchResults query={query} input={input} current={tab} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-2">
          {settingsNavGroups(pages).map(({ group, entries }) => {
            return (
              <div key={group} className="mb-3">
                {!SETTINGS_NAV_UNTITLED.includes(group) && <div className="px-2 pt-1 pb-1 text-sm text-subtle">{t(`settings.group.${group}` as MessageKey)}</div>}
                {settingsNavRows(entries).map((row) => {
                  const marked = settingsNavPage(pages, tab);
                  if (row.kind === "page") return <ItemBoundary key={row.entry.item.id} moduleId={row.entry.moduleId}><NavRow entry={row.entry} current={marked === row.entry.item.page} /></ItemBoundary>;
                  const first = row.entries.find((e) => e.mode === "show") ?? row.entries[0]!;
                  return <ItemBoundary key={`set:${row.set.id}`} moduleId={first.moduleId}><NavRow entry={first} label={t(row.set.titleKey)} current={row.entries.some((e) => e.item.page === marked || e.item.page === tab)} /></ItemBoundary>;
                })}
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

/**
 * The tabs of a nav row that holds several pages (owner 2026-12-26, lib/settingsNav NAV_TAB_SETS): one per page of the
 * set present here, in the header above the page's title; each opens its page (routes unchanged). A page that cannot
 * show here (module off for this host, capability missing) stays as a dimmed tab with the reason in its tooltip. A detail
 * page (no tab of its own) marks its parent's. Wraps onto a second line in a narrow Shelf.
 */
function SettingsPageTabs({ tab }: { tab: string }) {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const pages = useSlot("settings.page");
  const set = navTabSetOf(pages, tab);
  if (!set) return null;
  const entries = set.pages.map((p) => pages.find((e) => e.item.page === p)).filter((e): e is AppSlotEntry<"settings.page"> => !!e);
  if (entries.length < 2) return null;
  const marked = set.pages.includes(tab) ? tab : settingsNavPage(pages, tab);
  return (
    <div role="tablist" aria-label={t(set.titleKey)} data-settings-page-tabs={set.id}
      className={set.prominent ? "mb-3 flex w-full flex-wrap gap-1 rounded-xl bg-surface-2 p-1" : "flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg bg-surface-2 p-0.5"}>
      {entries.map((e) => <ItemBoundary key={e.item.id} moduleId={e.moduleId}><PageTab entry={e} prominent={set.prominent} label={set.tabKeys?.[e.item.page]} on={e.item.page === marked} exact={e.item.page === tab} open={() => { if (e.item.page !== tab) { holdPageBody(); openSettings(e.item.page); } }} /></ItemBoundary>)}
    </div>
  );
}

function PageTab({ entry, prominent, label, on, exact, open }: { prominent?: boolean; entry: AppSlotEntry<"settings.page">; label?: MessageKey; on: boolean; exact: boolean; open(): void }) {
  const { t } = useI18n();
  const badge = entry.item.useBadge?.() ?? null;
  const disabled = entry.mode !== "show";
  const why = disabled && !entry.waiting ? t("modules.needsCapability", { list: entry.missing.join(", ") }) : undefined;
  const Icon = entry.item.icon;
  return (
    <button type="button" role="tab" aria-selected={on} aria-current={exact ? "page" : undefined} disabled={disabled} data-tip={why} data-settings-page-tab={entry.item.page} onClick={open}
      className={`press relative inline-flex items-center gap-1.5 px-2 ${prominent ? "min-h-10 min-w-0 grow basis-20 justify-center rounded-lg py-1.5 text-sm" : "h-6 rounded-md text-xs whitespace-nowrap"} focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-50 ${on ? "bg-surface font-medium text-foreground shadow-sm ring-1 ring-border" : "text-muted hover:bg-surface/60 hover:text-foreground"}`}>
      {prominent && <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />}
      {t(label ?? entry.item.titleKey)}
      {(badge?.dot || badge?.text) && <span aria-label={t("settings.about.attention")} className="size-1.5 shrink-0 rounded-full bg-danger" />}
    </button>
  );
}

export function isTextTarget(target: EventTarget | null): boolean {
  if (!isHTMLElement(target)) return false;
  return target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || (target.tagName === "INPUT" && !["checkbox", "radio", "range", "button"].includes((target as HTMLInputElement).type));
}

function Highlight({ text, ranges }: { text: string; ranges: Ranges }) {
  return (
    <>
      {highlightParts(text, ranges).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-sm bg-accent/20 text-foreground">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Settings search results in place of the nav: first the things the query may mean (要做的事, lib/settingsIntents: a
 * whole sentence works), then the settings grouped by page (the page row, then its matching cards). ↑ / ↓ move through
 * both; Enter / click opens the page and scrolls to + flashes the card, or expands a question into its answers.
 * Unavailable entries show greyed with the reason.
 */
export function SettingsSearchResults({ query, input, current, onNavigate }: { query: string; input: RefObject<HTMLInputElement | null>; current: string; /** Shelf replaces results with the destination page after a valid selection. */ onNavigate?(): void }) {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const pages = useSlot("settings.page");
  const docs = useSettingsSearchIndex();
  // Host page results say whose settings they open (RFC §9.3) when another host could be picked.
  const scope = useHostScope();
  const settingsHost = scope.host(useSettingsHost());
  const hostSuffix = (page: string) => (settingsHost && hostPickerMode(scope, settingsHost.id) === "picker" && SETTINGS_HOST_PAGES.has(page as never) ? settingsHost.label : null);
  const groups = useMemo(() => searchSettings(docs, query), [docs, query]);
  const stopIdleHelp = searchSettings([{
    page: "general", pageOrder: 0, pageTitle: { current: "", other: "" }, anchor: null, sectionTitle: null, disabled: null,
    keywords: [{ current: searchZh["settings.searchIa.stopIdleKeywords"], other: searchEn["settings.searchIa.stopIdleKeywords"] }],
  }], query).length > 0;
  const regions = useSlot("customize.region");
  const regionOf = (page: string) => regions.find((e) => e.mode === "show" && e.item.settingsPage === page)?.item.region;
  const rows = useMemo(() => flattenResults(groups), [groups]);
  // 要做的事: the matching intents and what an expanded question holds, above the settings and in the same ↑ / ↓ order.
  const intents = useMemo(() => matchIntents(query, (it) => t(it.label)), [query, t]);
  const [question, setQuestion] = useState<QuickNavOpen>(QUICK_NAV_CLOSED);
  const intentRows = useQuickNavRows(question, setQuestion, onNavigate);
  const things = intents.flatMap((it) => intentRows(it));
  const thingRows = things.filter((x): x is QuickNavRow => x.kind !== "text");
  const offset = thingRows.length;
  const total = offset + rows.length;
  const selectable = (i: number) => (i < offset ? quickNavSelectable(thingRows[i]!) : !!rows[i - offset] && !rows[i - offset]!.disabled);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // A new query folds an expanded question and selects the first available row: a thing to do, unless the query is
  // exactly the name of a setting.
  const exact = groups[0] ? groups[0].score >= 100 : false;
  const asked = useRef<string | null>(null);
  useEffect(() => {
    // (The index also changes on its own, e.g. a host's features arriving: that keeps an expanded question.)
    if (asked.current === query && question.intent) return;
    asked.current = query;
    setQuestion(QUICK_NAV_CLOSED);
    const first = intents.length;
    setActive(!first || exact ? first + firstResult(rows) : 0);
  }, [query, rows, intents, exact]); // eslint-disable-line react-hooks/exhaustive-deps -- `question` only guards
  const press = (row: QuickNavRow, from?: HTMLElement | null) => {
    if (row.reason) return row.fix?.();
    // Another question folds the one above it: the pressed row stays the selected one.
    if (row.kind === "intent" && row.expanded === false) setActive(intents.findIndex((it) => it.id === row.id));
    row.run(from);
  };
  const open = (at: number) => {
    if (at < offset) return thingRows[at] && press(thingRows[at], list.current?.querySelector<HTMLElement>(`[data-row="${at}"]`));
    const i = at - offset;
    const row = rows[i];
    if (!row || row.disabled) return;
    setActive(at);
    const profileAnchor = row.page === "profiles" ? profileSearchAnchor(row.anchor) : null;
    const subPage = subPageOfAnchor(pages.find((e) => e.item.page === row.page)?.item, row.anchor);
    beforeProfileExit(() => {
      openSettings(row.page, profileAnchor ? { anchor: profileAnchor } : subPage ? { sub: subPage } : undefined);
      if (row.anchor && !profileAnchor) requestSettingsReveal(row.anchor);
    });
    onNavigate?.();
  };
  // Keys arrive at the search box (the focus stays there).
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
      e.preventDefault();
      if (e.key === "Enter") return open(active);
      const step = e.key === "ArrowDown" ? 1 : -1;
      for (let i = active + step; i >= 0 && i < total; i += step) {
        if (selectable(i)) return setActive(i);
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    list.current?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  let index = offset;
  let thing = 0;
  return (
    <div ref={list} id="settings-search-results" role="listbox" aria-label={t("shell.settingsSearch.placeholder")} className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-2">
      <div className="px-2 pb-1 text-xs text-subtle" aria-live="polite">
        {groups.length || intents.length ? t("shell.settingsSearch.count", { n: resultCount(rows) + intents.length }) : stopIdleHelp ? null : t("shell.settingsSearch.empty")}
      </div>
      {!!things.length && <div role="group" aria-label={t("quickNav.searchTitle")} data-quick-nav-matches="" className={groups.length ? "mb-2 border-b border-border/60 pb-2" : ""}>
        <div className="flex items-center gap-1.5 px-2 pb-1 text-xs font-medium text-subtle"><Icon name="quickNav" size="xs" />{t("quickNav.searchTitle")}</div>
        {things.map((item) => {
          if (item.kind === "text") return <p key={item.id} className="px-4 pb-1 text-xs text-muted">{item.text}</p>;
          const i = thing++;
          return <ThingRow key={item.id} row={item} index={i} active={active === i} onOpen={open} onHover={setActive} />;
        })}
      </div>}
      {!!things.length && groups.length > 0 && <div className="px-2 pb-1 text-xs font-medium text-subtle">{t("quickNav.searchSettings")}</div>}
      {stopIdleHelp && <div role="note" className="mb-3 rounded-md border border-border px-2 py-2 text-xs text-muted">
        <p className="font-medium text-foreground">{t("settings.searchIa.stopIdle" as MessageKey)}</p>
        <p className="mt-1">{t("settings.searchIa.stopIdleHelp" as MessageKey)}</p>
      </div>}
      {groups.map((g) => {
        const pageIndex = index++;
        return (
          <div key={g.page} className="mb-2">
            <ResultRow index={pageIndex} active={active === pageIndex} disabled={g.disabled} current={current === g.page} onOpen={open} onHover={setActive}>
              <span className="truncate font-medium">
                <Highlight text={g.pageTitle} ranges={g.pageRanges} />
                {hostSuffix(g.page) && <span className="font-normal text-subtle"> · {hostSuffix(g.page)}</span>}
              </span>
              {g.pageHit && g.pageHit.text !== g.pageTitle && <Detail hit={g.pageHit} />}
              {regionOf(g.page) && !g.disabled && <CustomizeButton region={regionOf(g.page)!} page={g.page as SettingsTab} small />}
            </ResultRow>
            {g.sections.map((h) => {
              const i = index++;
              const title = h.doc.sectionTitle?.current ?? "";
              const inTitle = h.text === title && !h.viaOther;
              return (
                <ResultRow key={h.doc.anchor} index={i} active={active === i} disabled={h.doc.disabled} indent onOpen={open} onHover={setActive}>
                  <span className="truncate">
                    <span className="text-subtle">› </span>
                    {g.page === "profiles" && profileSearchAnchor(h.doc.anchor)
                      ? t("settings.searchIa.profilePath" as MessageKey, { section: title })
                      : <Highlight text={title} ranges={inTitle ? h.ranges : []} />}
                  </span>
                  {!inTitle && <Detail hit={h} />}
                </ResultRow>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** One thing to do in the search results (a question's answers and accounts are indented under it). */
function ThingRow({ row, index, active, onOpen, onHover }: { row: QuickNavRow; index: number; active: boolean; onOpen(i: number): void; onHover(i: number): void }) {
  const asks = row.expanded !== undefined;
  return (
    <ResultRow index={index} active={active} disabled={row.reason} fix={!!row.fix} tip={asks ? undefined : row.path} expanded={row.expanded} level={row.kind === "account" ? 2 : row.kind === "answer" ? 1 : 0} onOpen={onOpen} onHover={onHover}>
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate">{row.label}</span>
        {asks ? <Icon name="expand" className={`text-subtle transition-transform ${row.expanded ? "rotate-180" : ""}`} />
          : row.at && !row.reason && <span className="flex max-w-[45%] shrink-0 items-center gap-1 text-right text-xs text-subtle"><span className="min-w-0 text-balance break-words" data-quick-nav-at="">{row.at}</span><Icon name="go" size="xs" /></span>}
      </span>
      {row.note && !row.reason && <span className="truncate text-caption/[inherit] text-subtle">{row.note}</span>}
    </ResultRow>
  );
}

/** The matched keyword (or English text) under a result title. */
function Detail({ hit }: { hit: SettingsSearchHit }) {
  return (
    <span className="truncate text-caption/[inherit] text-subtle">
      <Highlight text={hit.text} ranges={hit.ranges} />
    </span>
  );
}

function ResultRow({ index, active, disabled, fix = false, tip, expanded, current, indent, level = indent ? 1 : 0, onOpen, onHover, children }: { index: number; active: boolean; disabled: string | null; /** Greyed, but a press leads to where it is put right. */ fix?: boolean; tip?: string; expanded?: boolean; current?: boolean; indent?: boolean; level?: 0 | 1 | 2; onOpen(i: number): void; onHover(i: number): void; children: ReactNode }) {
  return (
    <div
      role="option"
      aria-selected={active}
      aria-disabled={disabled ? true : undefined}
      aria-expanded={expanded}
      data-row={index}
      title={disabled ?? tip}
      onMouseDown={(e) => e.preventDefault() /* keep the focus in the search box */}
      onMouseEnter={() => (!disabled || fix) && onHover(index)}
      onClick={() => onOpen(index)}
      className={`flex w-full cursor-pointer flex-col rounded-md px-2 py-1 text-left text-ui/[inherit] ${["", "pl-4", "pl-8"][level]} ${active && (!disabled || fix) ? "bg-surface-2 text-foreground" : current ? "text-foreground" : "text-muted"} ${disabled ? `${fix ? "" : "cursor-default"} opacity-50` : "press hover:text-foreground"}`}
    >
      {children}
      {disabled && <span className="truncate text-caption/[inherit] text-subtle">{disabled}</span>}
    </div>
  );
}

/** The 在主界面调整 region of a settings page (`customize.region` settingsPage), if it has one. */
function useCustomizeRegionOf(page: string): CustomizeRegion | undefined {
  return useSlot("customize.region").find((e) => e.mode === "show" && e.item.settingsPage === page)?.item.region;
}

/**
 * 「在主界面调整」 (owner 2026-10-21): the region of the real UI goes into edit state beside the Settings
 * Shelf, which stays open on the region's page (`page`); while it is being edited the header button
 * finishes (完成调整). On a page header, and `small` in a settings search result of that page.
 */
function CustomizeButton({ region, page, small }: { region: CustomizeRegion; page: SettingsTab; small?: boolean }) {
  const { t } = useI18n();
  const editing = useApp((s) => s.customize?.region === region);
  const open = (e: { currentTarget: Element }) => {
    // Finishing returns the focus here (the button stays, the Settings Shelf stays open).
    noteCustomizeOpener(e.currentTarget);
    useApp.getState().openCustomize(region, page);
  };
  if (small) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          open(e);
        }}
        className="press mt-0.5 inline-flex w-fit items-center gap-1 rounded text-caption/[inherit] text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
      >
        <SlidersHorizontal size={12} aria-hidden />
        {t("customize.openInMain")}
      </button>
    );
  }
  return (
    <Button title={t(editing ? "customize.doneTip" : "customize.editInMainHint")} onClick={open}>
      <span className="inline-flex items-center gap-1.5">
        {editing ? <Check size={14} aria-hidden /> : <SlidersHorizontal size={14} aria-hidden />}
        {t(editing ? "customize.finish" : "customize.openInMain")}
      </span>
    </Button>
  );
}

/** The selected settings page (its nav is `SettingsNav`). */
export function Settings({ params }: { params: PageParams }) {
  const tab = settingsTab(params);
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const pages = useSlot("settings.page");
  const entry = pages.find((e) => e.item.page === tab && e.mode === "show");
  // An app page with a module's host section on it (SettingsSectionItem.hostPart) gets the header's host picker too.
  const hostSection = useSlot("settings.section").some((e) => e.item.page === tab && e.item.hostPart && e.mode === "show");
  const headerLink = entry?.item.headerLink;
  const linked = headerLink && pages.some((e) => e.item.page === headerLink.page && e.mode === "show") ? headerLink : null;
  const backLink = entry?.item.backLink;
  const back = backLink && pages.some((e) => e.item.page === backLink.page && e.mode === "show") ? backLink : null;
  const customize = useCustomizeRegionOf(tab);
  // A picked host that goes offline stays the target (shown unavailable, no edits; UI-01).
  const target = useSettingsTarget();
  const hostId = target.hostId;
  const scope = useHostScope();
  const mode = hostPickerMode(scope, hostId);
  const access = useHostAccess(hostId);
  const hostLabel = scope.host(hostId)?.label ?? hostId;
  // 「全部主机」 (SettingsPageItem.allHosts): offered by the page, remembered in its module's prefs.
  const allHosts = useSettingsAllHosts(entry?.moduleId, entry && SETTINGS_HOST_PAGES.has(entry.item.page) ? entry.item.allHosts?.capability : undefined);
  // A settings search result: scroll to + flash its card once the page has rendered it.
  useSettingsReveal();
  // An old link to a card that moved to a sub-page lands on that sub-page (which scrolls to the card).
  const focusAnchor = useApp((s) => s.settingsFocus?.anchor);
  const anchorSub = subPageOfAnchor(entry?.item, focusAnchor);
  useEffect(() => {
    if (anchorSub && params.sub !== anchorSub) openSettingsShelf({ tab, sub: anchorSub });
  }, [anchorSub, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!entry) {
    return (
      <main className="flex min-w-0 flex-1">
        <PageBody>
          <Section>
            <EmptyState action={<Button onClick={() => openSettings("modules")}>{t("modules.openModules")}</Button>}>{t("modules.pageOff")}</EmptyState>
          </Section>
        </PageBody>
      </main>
    );
  }
  const { item } = entry;
  const sub = params.sub ? item.subPages?.[params.sub] : undefined;
  const Page = sub?.Page ?? item.Page;
  // Storage mixes device and host cards. Its cleanup and archive detail pages are host-only.
  const hostPage = isSettingsHostPage(item) || (tab === "storage" && !!sub);
  const pageTitle = item.hostTitle ? hostLabel : t(item.titleKey);
  // Another page, sub-page (Profile detail / 添加 / subPages) or host opens at the top, not at the last page's offset.
  const scrollKey = [tab, hostPage || item.hostTitle ? hostId : "", params.profile ?? "", params.create ?? "", sub ? params.sub : ""].join("|");
  return (
    <main className="flex min-w-0 flex-1">
      <PageBody
        shell
        scrollKey={scrollKey}
        // A page with a way back (a sub-page, a Profile, 添加, a page with a back link): back restores where the owner left.
        nested={!!sub || !!params.profile || !!params.create || !!back}
        aside={
          item.Aside ? (
            <ItemBoundary moduleId={entry.moduleId} resetKey={tab}>
              <item.Aside />
            </ItemBoundary>
          ) : undefined
        }
      >
        <TargetHostContext.Provider value={hostPage ? hostId : null}>
          <AllHostsContext.Provider value={hostPage && allHosts.on ? allHosts.offered : null}>
            {/* A page per host: switching hosts starts the page over (no state of one host shown for another). */}
            <SettingsPage
              key={hostPage ? `${tab}|${allHosts.on ? "*" : hostId}` : sub ? `${tab}|${params.sub}` : tab}
              page={tab}
              tabs={sub ? undefined : <SettingsPageTabs tab={tab} />}
              title={sub ? t(sub.titleKey) : pageTitle}
              hint={sub ? (sub.hintKey ? t(sub.hintKey) : undefined) : item.hintKey ? t(item.hintKey) : undefined}
              back={sub ? <BackLink onClick={() => openSettings(tab, params.profile ? { profile: params.profile } : undefined)}>{pageTitle}</BackLink> : back ? <BackLink onClick={() => openSettings(back.page)}>{t(back.labelKey)}</BackLink> : undefined}
              link={
                linked || customize ? (
                  <span className="flex min-w-0 max-w-full items-center gap-3">
                    {linked && <TextLink onClick={() => openSettings(linked.page)}>{t(linked.labelKey)}</TextLink>}
                    {customize && <CustomizeButton region={customize} page={tab} />}
                  </span>
                ) : undefined
              }
              hostId={allHosts.on ? undefined : hostId}
              host={
                (settingsPageHasHostPicker(item) || (hostSection && !sub)) && sub?.hostPicker !== false && mode !== "none" ? (
                  <SettingsHostSwitcher
                    onPick={() => {
                      if (allHosts.on) allHosts.set(false);
                    }}
                    all={allHosts.offered ? { label: t("hostPicker.allHosts"), hint: t("hostPicker.allHostsCount", { n: allHosts.offered.hostIds.length }), selected: allHosts.on, onSelect: () => allHosts.set(true) } : undefined}
                  />
                ) : undefined
              }
            >
              {hostPage && !access.isOwner && !SETTINGS_MEMBER_PAGES.has(item.page) ? (
                // users: host settings are the host owner's; this device is another user (or pending) there.
                <Section>
                  <EmptyState>{t(access.pending ? "users.access.pendingSettings" : "users.access.notOwnerSettings", { host: hostLabel })}</EmptyState>
                </Section>
              ) : (
                <ItemBoundary moduleId={entry.moduleId} resetKey={`${tab}|${hostId}`}>
                  {hostPage && !allHosts.on ? (
                    <SettingsHostFrame target={target}>
                      <Page />
                    </SettingsHostFrame>
                  ) : (
                    <Page />
                  )}
                </ItemBoundary>
              )}
            </SettingsPage>
          </AllHostsContext.Provider>
        </TargetHostContext.Provider>
      </PageBody>
    </main>
  );
}
