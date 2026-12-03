// The shared parts of a page's own title-bar head (lib/pageHeads; project page v2, owner 2026-12-03): the crumb
// look, the › separator and a row of page tabs after the crumbs that folds into 「› 概览 ⌄」 (a menu of the pages)
// when it does not fit — the 项目 page and the 个人助理 page draw their heads with these.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Icon } from "@cutex-desktop/ui-icons";
import { openMenuFrom } from "../lib/contextMenu";
import { CountBadge } from "./Tag";
import { canObserveResize, sharedResizeObserver } from "../lib/resizeHub";

/** A crumb button (the root 「项目」): quiet, the page and the project name carry the bar (owner 2026-12-03). */
export const HEAD_CRUMB = "press flex h-6 min-w-0 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-ui text-muted hover:bg-hover hover:text-foreground";
/** The project name in the picker face: bigger and bolder than the crumbs around it. */
export const HEAD_NAME = "min-w-0 truncate text-ui font-semibold text-foreground";

/** The current page (a tab, or the folded 「概览 ⌄」): a filled pill with a thin ring (owner 2026-12-03, look A). */
const CURRENT = "bg-surface-2 font-medium text-foreground ring-1 ring-border";

export const HeadSep = () => <Icon name="forward" size="xs" className="shrink-0 text-subtle" />;

export interface HeadTab {
  id: string;
  label: string;
  /** Shown in the folded page menu. */
  icon?: LucideIcon;
  /** Something waits there: a count after the label (and in the folded menu's hint). */
  count?: number;
}

/**
 * `crumbs` (after the root crumb), then the tabs; folded into a third crumb when the tabs do not fit beside the
 * crumbs. `navLabel`: the tab row's accessible name.
 */
export function PageHeadRow({ crumbs, tabs, current, onOpen, navLabel }: { crumbs: ReactNode; tabs: readonly HeadTab[]; current: string; onOpen(id: string): void; navLabel: string }) {
  const shown = tabs.find((x) => x.id === current) ?? tabs[0];
  // A hidden copy of the tab row gives their natural width.
  const row = useRef<HTMLDivElement>(null);
  const lead = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [fold, setFold] = useState(false);
  useLayoutEffect(() => {
    const el = row.current?.parentElement;
    if (!el) return;
    const check = () => {
      const free = el.clientWidth - (lead.current?.offsetLeft ?? 0) - (lead.current?.offsetWidth ?? 0);
      setFold((measure.current?.scrollWidth ?? 0) + 12 > free);
    };
    check();
    if (!canObserveResize()) return;
    const ro = sharedResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tabs.length]);
  const tabButton = (x: HeadTab, measuring = false) => {
    const on = !measuring && x.id === shown?.id;
    return (
      <button
        key={x.id}
        tabIndex={measuring ? -1 : undefined}
        onClick={measuring ? undefined : () => onOpen(x.id)}
        aria-current={on ? "page" : undefined}
        data-head-tab={measuring ? undefined : x.id}
        className={`press flex h-6 shrink-0 items-center rounded-md px-2 text-ui whitespace-nowrap ${on ? CURRENT : "text-muted hover:bg-hover hover:text-foreground"}`}
      >
        {x.label}
        {!!x.count && <CountBadge count={x.count} tone="attention" className="ml-1" />}
      </button>
    );
  };
  const pageMenu = (anchor: HTMLElement) =>
    openMenuFrom(anchor, tabs.map((x) => ({ label: x.label, icon: x.icon ? <Icon icon={x.icon} size="sm" /> : undefined, hint: x.count ? String(x.count) : undefined, checked: x.id === shown?.id, onSelect: () => onOpen(x.id) })));
  return (
    <div ref={row} className="flex min-w-0 flex-1 items-center gap-0.5" data-head-row={fold ? "folded" : "tabs"}>
      <div ref={lead} className="flex min-w-0 shrink items-center gap-0.5">
        {crumbs}
      </div>
      {shown && fold ? (
        <>
          <HeadSep />
          <button onClick={(e) => pageMenu(e.currentTarget)} aria-haspopup="menu" aria-current="page" className={`press flex h-6 min-w-0 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-ui hover:bg-hover ${CURRENT}`} data-head-page-menu="">
            {shown.label}
            <Icon name="expand" size="xs" className="text-subtle" />
          </button>
        </>
      ) : (
        <nav aria-label={navLabel} className="ml-2 flex min-w-0 items-center gap-0.5" data-head-tabs="">
          {tabs.map((x) => tabButton(x))}
        </nav>
      )}
      <div ref={measure} aria-hidden className="pointer-events-none invisible absolute flex gap-0.5" style={{ left: -9999 }}>
        {tabs.map((x) => tabButton(x, true))}
      </div>
    </div>
  );
}
