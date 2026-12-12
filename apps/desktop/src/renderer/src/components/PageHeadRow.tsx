// The shared parts of a page's own title-bar head (lib/pageHeads; project page v2, owner 2026-12-03): the crumb
// look, the › separator and a row of page tabs after the crumbs — the 项目 page and the 个人助理 page draw their heads
// with these. Short of room the tabs turn into icons first (owner 2026-12-09: a ~800 px window with the Shelf rail open
// folded them and a new user could not find 设置; 「这个要点开才能看到的，用户也很难用」): every tab an icon with its name in
// the tooltip, the current one icon and name. Only when even the icons do not fit do they fold into a third crumb
// 「› [icon] 概览 ⌄」 with the pages in its menu. The owner may fix the look (Settings › 外观, UiPrefs.pageHeadTabs; owner
// 2026-12-11: 「如果不显示图标，直接平铺汉字我认得更快」): icons, names (no icons) or both; each folds the same way when short.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Icon } from "@cutex-desktop/ui-icons";
import { openMenuFrom } from "../lib/contextMenu";
import { CountBadge } from "./Tag";
import { canObserveResize, sharedResizeObserver } from "../lib/resizeHub";
import { useUiPrefs, type PageHeadTabs } from "../lib/prefs";

/** A crumb button (the root 「项目」): quiet, the page and the project name carry the bar (owner 2026-12-03). */
export const HEAD_CRUMB = "press flex h-6 min-w-0 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-ui text-muted hover:bg-hover hover:text-foreground";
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
 */
export function headRowMode(row: number, lead: number, named: number, icons: number, look: PageHeadTabs = "auto"): HeadRowMode {
  // A fixed look keeps its row while it fits, then folds: "icons" never shows the named row, the others never the icon row.
  if (look === "icons") named = Infinity;
  else if (look !== "auto") icons = Infinity;
  // 8: the nav's margin.
  if (named + 8 <= row - Math.min(lead, LEAD_ROOM.tabs)) return "tabs";
  return icons + 8 <= row - Math.min(lead, LEAD_ROOM.icons) ? "icons" : "folded";
}

/**
 * `crumbs` (after the root crumb), then the tabs; short of room beside the crumbs, icon tabs, then one folded crumb.
 * `navLabel`: the tab row's accessible name.
 */
export function PageHeadRow({ crumbs, tabs, current, onOpen, navLabel }: { crumbs: ReactNode; tabs: readonly HeadTab[]; current: string; onOpen(id: string): void; navLabel: string }) {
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
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const check = () => {
      // The row takes what the head leaves (flex-1). The crumbs count with their text in full (a name shrinks while
      // the tabs show).
      setMode(headRowMode(el.clientWidth, naturalWidth(lead.current), measureNamed.current?.scrollWidth ?? 0, measureIcons.current?.scrollWidth ?? 0, look));
    };
    check();
    if (!canObserveResize()) return;
    const ro = sharedResizeObserver(check);
    ro.observe(el);
    // Another project's name changes the crumbs' width.
    if (lead.current) ro.observe(lead.current);
    return () => ro.disconnect();
    // The icon row's width depends on the current tab (it keeps its name).
  }, [tabs.length, shown?.id, look]);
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
    <div ref={row} className="flex min-w-0 flex-1 items-center gap-0.5" data-head-row={mode} data-head-look={look}>
      <div ref={lead} className="flex min-w-0 shrink items-center gap-0.5">
        {crumbs}
      </div>
      {shown && mode === "folded" ? (
        <>
          <HeadSep />
          <button
            onClick={(e) => pageMenu(e.currentTarget)}
            aria-haspopup="menu"
            aria-current="page"
            aria-label={`${navLabel}: ${shown.label}`}
            data-tip={tabs.map((x) => x.label).join(" · ")}
            className={`press relative flex h-6 min-w-0 shrink-0 items-center gap-1 rounded-md pr-1 pl-1.5 text-ui hover:bg-hover ${CURRENT}`}
            data-head-page-menu=""
          >
            {shown.icon && !textOnly && <Icon icon={shown.icon} size="sm" className="text-muted" />}
            {shown.label}
            <Icon name="expand" size="sm" className="text-muted" />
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
