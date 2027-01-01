// The shared parts of a page's own title-bar head (lib/pageHeads; project page v2, owner 2026-12-03): the crumb
// look, the › separator and a row of page tabs after the crumbs — the 项目 page and the 个人助理 page draw their heads
// with these. Short of room the tabs turn into icons first (owner 2026-12-09: a ~800 px window with the Shelf rail open
// folded them and a new user could not find 设置; 「这个要点开才能看到的，用户也很难用」): every tab an icon with its name in
// the tooltip, the current one icon and name. Only when even the icons do not fit do they fold into a third crumb
// 「› [icon] 概览 ⌄」 with the pages in its menu. The owner may fix the look (Settings › 外观, UiPrefs.pageHeadTabs; owner
// 2026-12-11: 「如果不显示图标，直接平铺汉字我认得更快」): icons, names (no icons) or both; each folds the same way when short.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Icon } from "@cutex-desktop/ui-icons";
import { openMenuFrom } from "../lib/contextMenu";
import { CountBadge } from "./Tag";
import { canObserveResize, sharedResizeObserver } from "../lib/resizeHub";
import { useUiPrefs, type PageHeadTabs } from "../lib/prefs";
import { isHTMLElement, ownerWindowOf } from "../lib/ownerWindow";

/** A crumb button (the root 「项目」): quiet, the page and the project name carry the bar (owner 2026-12-03). */
export const HEAD_CRUMB = "press flex h-6 min-w-0 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-ui text-muted hover:bg-hover hover:text-foreground";
/** A crumb before the picker inside the crumbs (the 个人助理 page's root 「个人助理」): it gives way only once the name
 *  has (shrink order below), down to its ellipsis. */
export const HEAD_LEAD_CRUMB = "press flex h-6 min-w-0 shrink items-center gap-1.5 rounded-md px-1.5 text-ui text-muted hover:bg-hover hover:text-foreground";
/** The project name in the picker face: bigger and bolder than the crumbs around it. */
export const HEAD_NAME = "min-w-0 truncate text-title font-semibold text-foreground";

/** The current page (a tab, or the folded 「概览 ⌄」): the raised segment of the tab row (owner 2026-12-09, look C:
 *  「项目顶部这个栏位…做得更醒目一点」 — a segmented control, a larger name and a faint accent band on the bar). */
const CURRENT = "bg-surface font-medium text-foreground shadow-sm ring-1 ring-border";
/** The other tabs. */
const OTHER = "text-muted hover:bg-surface/60 hover:text-foreground";
/** The tab row's segmented track (the measuring copies take its padding too). */
const TRACK = "rounded-lg bg-surface-2 p-0.5 ring-1 ring-border/60";
/** A dot in an icon tab's corner: something waits on that page. */
const DOT = "pointer-events-none absolute top-0.5 right-0.5 size-1.5 rounded-full bg-attention";

export const HeadSep = () => <Icon name="forward" size="xs" className="shrink-0 text-subtle" />;

export interface HeadTab {
  id: string;
  label: string;
  /** The icon tab (short of room) and the folded page menu draw it. */
  icon?: LucideIcon;
  /** Something waits there: a count after the label (and in the folded menu's hint). */
  count?: number;
  /** The page needs an action (e.g. a project without a folder): a dot on the tab, this text in its tooltip. */
  attention?: string;
}

/** Room the crumbs keep beside named tabs, and beside icon tabs (px); past it the project name truncates. */
const LEAD_ROOM = { tabs: 240, icons: 120 } as const;

/** The crumbs' gap (gap-0.5) and a › separator's width (px). */
const GAP = 2;
const SEP = 12;

/** Room a truncated text keeps: about one character and the ellipsis (px). */
const CUT_ROOM = 18;

/**
 * What an element keeps when its texts truncate: its parts that do not truncate (a badge or face, the ⌄), its paddings
 * and gaps, and CUT_ROOM of each truncating text (or the whole text when shorter). Summed from the parts, so it reads
 * the same whether the element is squeezed or not (its own width would follow the squeeze).
 */
function keptWidth(el: Element | null | undefined): number {
  if (!el) return 0;
  const view = ownerWindowOf(el);
  const style = view.getComputedStyle(el);
  if (style.display === "none") return 0;
  const margins = (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
  // An icon (an <svg>) has no offsetWidth.
  const width = isHTMLElement(el) ? el.offsetWidth : el.getBoundingClientRect().width;
  if (el.classList.contains("truncate")) return Math.max(Math.min(el.scrollWidth, CUT_ROOM), parseFloat(style.minWidth) || 0) + margins;
  if (!el.querySelector(".truncate")) return width + margins;
  // A dot laid over a corner (position: absolute) takes no room.
  const kids = [...el.children].filter((c) => { const k = view.getComputedStyle(c); return k.display !== "none" && k.position !== "absolute"; });
  const gap = parseFloat(style.columnGap) || 0;
  const box = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((n, k) => n + (parseFloat(style[k as "paddingLeft"]) || 0), 0);
  return Math.ceil(kids.reduce((n, c) => n + keptWidth(c), 0) + gap * Math.max(0, kids.length - 1) + box + margins);
}

/** An element's width with its truncated text in full (each `truncate` descendant's hidden part added back). */
function naturalWidth(el: HTMLElement | null): number {
  if (!el) return 0;
  let w = el.offsetWidth;
  for (const t of el.querySelectorAll<HTMLElement>(".truncate")) w += Math.max(0, t.scrollWidth - t.clientWidth);
  return w;
}

/** How the tab row fits: every tab with its name, icons (the current one with its name), or one folded crumb. */
export type HeadRowMode = "tabs" | "icons" | "folded";

/**
 * The mode for a row `row` px wide whose crumbs want `lead` px (their text in full), given the natural widths of the
 * named tab row and of the icon row. Named tabs leave the crumbs up to LEAD_ROOM.tabs, icon tabs up to LEAD_ROOM.icons.
 * `least`: what the crumbs keep at their least (they never give up more, so a row that leaves them less does not fit);
 * `extra`: a crumb whose room comes on top of LEAD_ROOM (the project page's root, outside the row before it joined the
 * crumbs: the name keeps the room it had then).
 */
export function headRowMode(row: number, lead: number, named: number, icons: number, look: PageHeadTabs = "auto", { least = 0, extra = 0 }: { least?: number; extra?: number } = {}): HeadRowMode {
  const room = (cap: number) => Math.max(Math.min(lead - extra, cap) + extra, Math.min(least, lead));
  // A fixed look keeps its row while it fits, then folds: "icons" never shows the named row, the others never the icon row.
  if (look === "icons") named = Infinity;
  else if (look !== "auto") icons = Infinity;
  // 8: the nav's margin.
  if (named + 8 <= row - room(LEAD_ROOM.tabs)) return "tabs";
  return icons + 8 <= row - room(LEAD_ROOM.icons) ? "icons" : "folded";
}

/** What the crumbs keep in a row `row` px wide (PageHeadRow's shrink order, past the name and the folding):
 *  `all`: the crumbs at their least, `bare`: the same without the optional crumb, `last`: the picker at its least;
 *  `page`: the folded page with a little of its name (0: not folded), `pageNow`: as it is drawn. */
export interface HeadKeep { lead: number; last: number; tight: boolean; cramped: boolean }
export function headKeep({ row, all, bare, last, page, pageNow, optional }: { row: number; all: number; bare: number; last: number; page: number; pageNow: number; optional: boolean }): HeadKeep {
  // The optional crumb steps aside when the crumbs and the folded page do not fit at their least.
  const tight = page > 0 && optional && row < all + page;
  // Not even without it: the folded page keeps only its ⌄…
  const cramped = page > 0 && row < bare + page;
  // …and past that the crumbs clip at their own edge (the picker truncating within them) so the ⌄ stays.
  const lead = cramped ? Math.max(0, Math.min(bare, row - pageNow)) : tight ? bare : all;
  return { lead, last: cramped ? Math.min(last, lead) : last, tight, cramped };
}

/**
 * `crumbs` (after the root crumb), then the tabs; short of room beside the crumbs, icon tabs, then one folded crumb.
 * `navLabel`: the tab row's accessible name. `rootRoom`: the optional root crumb keeps its room on top of what the crumbs
 * may keep beside the tabs (headRowMode `extra`; the project page, whose root sat outside the row before).
 */
export function PageHeadRow({ crumbs, tabs, current, onOpen, navLabel, rootRoom = false }: { crumbs: ReactNode; tabs: readonly HeadTab[]; current: string; onOpen(id: string): void; navLabel: string; rootRoom?: boolean }) {
  const shown = tabs.find((x) => x.id === current) ?? tabs[0];
  // Hidden copies of the tab row (named, and as icons) give their natural widths.
  const row = useRef<HTMLDivElement>(null);
  const lead = useRef<HTMLDivElement>(null);
  const measureNamed = useRef<HTMLDivElement>(null);
  const measureIcons = useRef<HTMLDivElement>(null);
  const look = useUiPrefs().pageHeadTabs;
  // 文字: names only, no icon beside them (the folded crumb's menu keeps its icons: a menu, not the row).
  const textOnly = look === "text";
  const [mode, setMode] = useState<HeadRowMode>(look === "icons" ? "icons" : "tabs");
  const folded = useRef<HTMLButtonElement>(null);
  // What the crumbs keep (lead) and, within them, the picker (last); `tight`: even that and the folded page do not fit
  // beside each other, so an optional crumb (data-head-optional: the 个人助理 root) steps aside. See the order at the row.
  // `cramped`: not even the crumbs without it and the folded page with a little of its name fit, so the folded page
  // keeps only its ⌄.
  const [keep, setKeep] = useState<HeadKeep>({ lead: 0, last: 0, tight: false, cramped: false });
  // The folded page's kept width while its name shows (hiding the name must not undo `cramped`).
  const pageKept = useRef(0);
  // An optional crumb's widths while shown (natural, kept): a hidden one still counts for the mode, so hiding it never
  // flips the row back to tabs.
  const optional = useRef({ natural: 0, kept: 0 });
  // Measured after every render (a renamed assistant or project, the folded page appearing, an optional crumb stepping
  // aside all change the parts) and on every resize of the row, the crumbs or the folded page. Each pass settles: the
  // states only change when a measure does, and a hidden part counts with the widths it had while shown.
  const latest = useRef(() => {});
  const check = () => {
    const el = row.current;
    if (!el) return;
    // The row takes what the head leaves (flex-1). The crumbs count with their text in full (a name shrinks while
    // the tabs show).
    const crumbs = lead.current;
    const extra = crumbs?.querySelector<HTMLElement>(":scope > [data-head-optional]");
    const shownExtra = !!extra && extra.offsetWidth > 0;
    if (extra && shownExtra) optional.current = { natural: naturalWidth(extra) + GAP, kept: keptWidth(extra) + GAP };
    const hidden = extra && !shownExtra ? optional.current : { natural: 0, kept: 0 };
    const last = keptWidth(crumbs?.lastElementChild);
    const all = keptWidth(crumbs) + hidden.kept;
    const bare = all - (extra ? optional.current.kept : 0);
    // The folded page with its separator, its name at its least (it shows its name while not cramped: this render's state).
    if (folded.current && !keep.cramped) pageKept.current = keptWidth(folded.current) + SEP + 2 * GAP;
    const page = folded.current ? pageKept.current : 0;
    const pageNow = folded.current ? keptWidth(folded.current) + SEP + 2 * GAP : 0;
    const next = headKeep({ row: el.clientWidth, all, bare, last, page, pageNow, optional: !!extra });
    setKeep((k) => (k.lead === next.lead && k.last === next.last && k.tight === next.tight && k.cramped === next.cramped ? k : next));
    // The crumbs never give up more than `all` (review 12-30 P2: icon tabs were chosen with less, and clipped); with
    // `rootRoom` the optional root keeps its room on top of LEAD_ROOM.
    setMode(headRowMode(el.clientWidth, naturalWidth(crumbs) + hidden.natural, measureNamed.current?.scrollWidth ?? 0, measureIcons.current?.scrollWidth ?? 0, look,
      { least: all, extra: rootRoom && extra ? optional.current.natural : 0 }));
  };
  useLayoutEffect(() => {
    latest.current = check;
    check();
  });
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || !canObserveResize()) return;
    const ro = sharedResizeObserver(() => latest.current());
    ro.observe(el);
    // Another project's name changes the crumbs' width; the folded page's, the room left for the crumbs.
    if (lead.current) ro.observe(lead.current);
    if (folded.current) ro.observe(folded.current);
    return () => ro.disconnect();
    // The folded page comes and goes with the mode.
  }, [mode]);
  const tipOf = (x: HeadTab) => [x.label, x.count ? String(x.count) : "", x.attention ?? ""].filter(Boolean).join(" · ");
  const tabButton = (x: HeadTab, iconRow: boolean, measuring = false) => {
    const on = x.id === shown?.id;
    // In the icon row a tab is its icon, the current one with its name too; a tab without an icon keeps its name.
    const bare = iconRow && !on && !!x.icon;
    const tip = bare || x.attention ? tipOf(x) : undefined;
    return (
      <button
        key={x.id}
        tabIndex={measuring ? -1 : undefined}
        onClick={measuring ? undefined : () => onOpen(x.id)}
        aria-current={on && !measuring ? "page" : undefined}
        aria-label={bare ? tipOf(x) : undefined}
        data-tip={measuring ? undefined : tip}
        data-head-tab={measuring ? undefined : x.id}
        data-head-tab-icon={bare && !measuring ? "" : undefined}
        data-head-tab-attention={x.attention && !measuring ? "" : undefined}
        className={`press relative flex h-6 shrink-0 items-center gap-1.5 rounded-md text-ui whitespace-nowrap ${bare ? "w-6 justify-center" : "px-2"} ${on && !measuring ? CURRENT : OTHER}`}
      >
        {x.icon && !(textOnly && !iconRow) && <Icon icon={x.icon} size="sm" className={on || bare ? undefined : "opacity-80"} />}
        {!bare && x.label}
        {!!x.count && (bare ? <span aria-hidden className={DOT} /> : <CountBadge count={x.count} tone="attention" className="-ml-0.5" />)}
        {!x.count && x.attention && <span aria-hidden className={bare ? DOT : "size-1.5 shrink-0 rounded-full bg-attention"} />}
      </button>
    );
  };
  const pageMenu = (anchor: HTMLElement) =>
    openMenuFrom(anchor, tabs.map((x) => ({ label: x.label, icon: x.icon ? <Icon icon={x.icon} size="sm" /> : undefined, hint: x.count ? String(x.count) : undefined, attention: !!x.attention || undefined, title: x.attention, checked: x.id === shown?.id, onSelect: () => onOpen(x.id) })));
  // The folded crumb: its icon, name and a clear ⌄; a dot while another page waits; the tooltip lists the pages.
  const elsewhere = tabs.some((x) => x.id !== shown?.id && (x.attention || x.count));
  return (
    // Short of room, in this order (owner 2026-12-30: a long assistant name ran under 「Front page ⌄」): the name truncates
    // (down to its face, one character and the ⌄); the tabs turn into icons, then fold (headRowMode); the root crumb
    // truncates (HEAD_LEAD_CRUMB), then steps aside with its › (data-head-optional; the Shelf pane's icon names the page);
    // the folded page's name truncates, then it keeps only its ⌄; past that the crumbs clip at their edge (headKeep).
    // Nothing is drawn over anything else: the crumbs clip inside their own box and the row clips at its own.
    <div ref={row} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-clip pr-px" data-head-row={mode} data-head-look={look} data-head-tight={keep.tight ? "" : undefined} data-head-cramped={keep.cramped ? "" : undefined}>
      <div ref={lead} className={`flex min-w-0 shrink-[100] items-center gap-0.5 overflow-x-clip [&>:last-child]:min-w-(--head-keep) [&>:last-child]:shrink-[100] ${keep.tight ? "[&>[data-head-optional]]:hidden" : ""}`}
        style={{ minWidth: keep.lead, "--head-keep": `${keep.last}px` } as CSSProperties} data-head-lead="">
        {crumbs}
      </div>
      {shown && mode === "folded" ? (
        <>
          <HeadSep />
          <button
            ref={folded}
            onClick={(e) => pageMenu(e.currentTarget)}
            aria-haspopup="menu"
            aria-current="page"
            aria-label={`${navLabel}: ${shown.label}`}
            data-tip={tabs.map((x) => x.label).join(" · ")}
            className={`press relative flex h-6 items-center gap-1 rounded-md pr-1 pl-1.5 text-ui hover:bg-hover ${keep.cramped ? "shrink-0" : "min-w-0"} ${CURRENT}`}
            data-head-page-menu=""
          >
            {shown.icon && !textOnly && <Icon icon={shown.icon} size="sm" className="shrink-0 text-muted" />}
            <span className={keep.cramped ? "hidden" : "max-w-36 min-w-6 truncate"} data-head-page-name="">{shown.label}</span>
            <Icon name="expand" size="sm" className="shrink-0 text-muted" />
            {elsewhere && <span aria-hidden className={DOT} data-head-page-menu-attention="" />}
          </button>
        </>
      ) : (
        <nav aria-label={navLabel} className={`ml-2 flex shrink-0 items-center ${mode === "icons" ? "" : "gap-0.5"} ${TRACK}`} data-head-tabs="">
          {tabs.map((x) => tabButton(x, mode === "icons"))}
        </nav>
      )}
      <div ref={measureNamed} aria-hidden className={`pointer-events-none invisible absolute flex gap-0.5 ${TRACK}`} style={{ left: -9999 }} data-head-measure="named">
        {tabs.map((x) => tabButton(x, false, true))}
      </div>
      <div ref={measureIcons} aria-hidden className={`pointer-events-none invisible absolute flex ${TRACK}`} style={{ left: -9999 }} data-head-measure="icons">
        {tabs.map((x) => tabButton(x, true, true))}
      </div>
    </div>
  );
}
