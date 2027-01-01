// Shared page chrome so every non-conversation page has the same gutters and width. The page
// title lives in the title bar (breadcrumb), never repeated inside the page.
import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PageToolbarSlotContext } from "../lib/pageToolbarSlot";
import { PageHeadSlotContext, SettingsShellContext } from "../lib/settingsShellContext";
import { useShellNav } from "../lib/useShellNav";
import { ShellNav } from "./settings/SettingsShell";
import { useSizeFlags, widthAtLeast } from "../lib/sizeFlags";
import { useOwnerWindow } from "../lib/ownerContext";
import { ReturnStack, controlSpot, findControl, type ControlSpot } from "../lib/pageReturn";

/** Scrolling content column: same width and padding on Tasks, Services, Projects, Settings….
 *  Scrollbars are overlays (lib/overlayScrollbarManager.ts) and take no width, so content never
 *  shifts sideways when a page grows past the viewport height. */
// ---- hold the old page until the new one is ready (owner 2026-10-19) ----

/** The longest the old page is held while the new one loads (ms). */
const HOLD_MAX = 800;
let holdBody: ((from: Element | null) => void) | null = null;

/**
 * Call right before switching what the page column shows (another settings page, another Settings host):
 * a still copy of the column stays on screen until the new content has no `[data-settings-loading]` left
 * (or HOLD_MAX), so it replaces the old one at once instead of building up. `from`: the control used, when
 * it sits in a card (`section[id]`) — that card is kept where it was once the new page shows.
 */
export function holdPageBody(from: Element | null = null): void {
  holdBody?.(from);
}

/**
 * The page column's two widths (owner 2026-12-03, a wide Shelf showed 委托 as a strip in the middle): "reading" for
 * forms and text (settings, new project, start cards) — 48rem; "wide" for lists, tables and boards (the project page's
 * tabs, 委托, 服务, 作业, 工作流, 审批) — up to WIDE_PAGE_REM, still centred on a very wide window.
 */
export type PageWidth = "reading" | "wide";
export const WIDE_PAGE_REM = 96;
const WIDTH_CLASS: Record<PageWidth, { alone: string; withAside: string }> = {
  reading: { alone: "max-w-3xl", withAside: "max-w-[71rem]" },
  wide: { alone: "max-w-[96rem]", withAside: "max-w-[96rem]" },
};

/** No scroller: a column outside the settings shell has no section nav. */
const NO_SCROLLER = { current: null };

/** The column is wide enough for the page (48rem) and an aside (20rem) side by side, with gaps and padding. */
const BODY_FLAGS = { wide: widthAtLeast(73) };

/**
 * A page's scrolling column. `aside` (a live preview, settings 左侧栏): beside the page while the column is
 * wide enough, sticky as the page scrolls; after the page otherwise (owner 2026-10-18). Width measured with
 * lib/sizeFlags (no CSS size containers, see there).
 */
export function PageBody({ children, scrollKey, nested = false, aside, width = "reading", shell = false }: {
  children: ReactNode;
  /**
   * The settings shell (owner 2026-12-16: 「顶栏变成始终固定，顶栏下面给导航」): the page header (components/settings/Form
   * SettingsPage) stays put above the column, the row of the page's sections under it (components/settings/SettingsShell),
   * then the scroller.
   */
  shell?: boolean;
  /** "reading" (default): 48rem; "wide": lists / tables / boards up to WIDE_PAGE_REM. */
  width?: PageWidth;
  scrollKey?: string;
  /** This page is a sub-page (it has a way back): back to the page it was opened from restores that page's place. */
  nested?: boolean;
  aside?: ReactNode;
}) {
  const win = useOwnerWindow();
  // A new `scrollKey` (another settings page / profile / host in the same column) starts at the top — except back
  // from a sub-page, which puts the parent's offset and focus back (lib/pageReturn, owner 2026-11-28).
  const scroller = useRef<HTMLDivElement | null>(null);
  const [sizeRef, flags] = useSizeFlags(BODY_FLAGS);
  const returns = useRef(new ReturnStack());
  const shown = useRef(scrollKey);
  const top = useRef(0);
  const opener = useRef<{ spot: ControlSpot; at: number } | null>(null);
  useLayoutEffect(() => {
    const box = scroller.current;
    const prev = shown.current;
    shown.current = scrollKey;
    if (!box || prev === scrollKey) return;
    // The control that opened this page: a click in the column just before the switch (not an older one).
    const spot = opener.current && performance.now() - opener.current.at < 1500 ? opener.current.spot : null;
    opener.current = null;
    const back = scrollKey === undefined || prev === undefined ? null : returns.current.go({ key: prev, top: top.current, spot }, scrollKey, nested);
    box.scrollTop = 0;
    top.current = 0;
    if (!back) return;
    // The parent renders anew (lazy parts show [data-settings-loading]): wait until it is tall enough, then restore.
    const started = performance.now();
    let frame = 0;
    const restore = () => {
      const now = scroller.current;
      if (!now || shown.current !== back.key) return;
      const ready = !now.querySelector("[data-settings-loading]") && now.scrollHeight - now.clientHeight >= back.top;
      if (!ready && performance.now() - started < HOLD_MAX) return void (frame = win.requestAnimationFrame(restore));
      if (!placed) {
        placed = true;
        now.scrollTop = back.top;
        top.current = now.scrollTop;
      }
      // The opening row may come with data a moment later: keep looking for it a little longer, unless the owner has
      // already moved focus somewhere.
      if (!back.spot) return;
      const doc = now.ownerDocument;
      if (doc.activeElement && doc.activeElement !== doc.body && !now.contains(doc.activeElement)) return;
      const row = findControl(now, back.spot);
      if (row) return void row.focus({ preventScroll: true });
      if (performance.now() - started < 2 * HOLD_MAX) frame = win.requestAnimationFrame(restore);
    };
    let placed = false;
    frame = win.requestAnimationFrame(restore);
    return () => win.cancelAnimationFrame(frame);
  }, [scrollKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const wide = !!aside && flags.wide;
  const nav = useShellNav(shell ? scroller : NO_SCROLLER);
  const [head, setHead] = useState<HTMLDivElement | null>(null);
  const veil = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const take = (from: Element | null) => {
      const box = scroller.current;
      const cover = veil.current;
      if (!box || !cover || !box.firstElementChild) return;
      const card = from?.closest<HTMLElement>("section[id]") ?? null;
      const anchor = card ? { id: card.id, top: card.getBoundingClientRect().top } : null;
      const copy = box.firstElementChild.cloneNode(true) as HTMLElement;
      copy.style.transform = `translateY(${-box.scrollTop}px)`;
      cover.replaceChildren(copy);
      cover.hidden = false;
      // The new page builds up hidden under the copy. The copy has no base of its own (owner 2026-12-04: with 亚克力 an
      // opaque --bg veil showed solid black, then the card's see-through material): the column's card shows through.
      box.style.visibility = "hidden";
      const started = performance.now();
      let calm = 0;
      const check = () => {
        const loading = !!scroller.current?.querySelector("[data-settings-loading]");
        calm = loading ? 0 : calm + 1;
        if (calm < 2 && performance.now() - started < HOLD_MAX) return void win.requestAnimationFrame(check);
        const el = anchor && win.document.getElementById(anchor.id);
        const now = scroller.current;
        if (el && now) now.scrollTop += el.getBoundingClientRect().top - anchor.top;
        box.style.visibility = "";
        if (now) now.style.visibility = "";
        cover.hidden = true;
        cover.replaceChildren();
      };
      // Wait for the switch to render first.
      win.requestAnimationFrame(() => win.requestAnimationFrame(check));
    };
    holdBody = take;
    return () => {
      if (holdBody === take) holdBody = null;
    };
  }, []);
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const columnClass = `mx-auto px-6 ${wide ? `grid ${WIDTH_CLASS[width].withAside} grid-cols-[minmax(0,1fr)_20rem] items-start gap-x-6` : WIDTH_CLASS[width].alone}`;
  const body = (
    <div className="relative flex min-h-0 min-w-0 flex-1">
    <div
      ref={(el) => {
        scroller.current = el;
        return sizeRef(el);
      }}
      // `isolate` (owner 2026-11-26: on 设置 → 模块 the tags trailed the row text while scrolling): the scroller is its
      // own stacking context, so positioned / clipped descendants (a chip's root, a truncated title) paint into its
      // scrolled contents. Without it Chromium gave each of them a layer of its own ("Overlap") that moved apart
      // from the text. It already clips its contents, so nothing escapes the change.
      className="isolate min-w-0 flex-1 overflow-y-auto"
      onScroll={(e) => {
        top.current = e.currentTarget.scrollTop;
      }}
      onClickCapture={(e) => {
        const spot = controlSpot(e.target, e.currentTarget);
        opener.current = spot ? { spot, at: performance.now() } : null;
      }}
    >
      {/* With a fixed toolbar above (PageToolbar fixed), the column starts right under it: the row's own 16 px is the gap. */}
      <div data-page-width={width} className={`${columnClass} py-5`}>
        <div className="min-w-0">{children}</div>
        {aside && <aside className={wide ? "sticky top-2" : "mt-2"}>{aside}</aside>}
      </div>
    </div>
      {/* The held still copy (holdPageBody): over the column, not interactive, gone once the new page is ready. */}
      <div ref={veil} hidden aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" data-page-hold="" />
    </div>
  );
  if (!shell) return (
    <PageToolbarSlotContext value={bar}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col [&:has(>[data-page-toolbar-slot]:not(:empty))>div>div>[data-page-width]]:pt-0" data-page-column="">
        {/* The fixed toolbar row (filters, status, search): out of the scroller, so it stays while the list scrolls and
            the scrollbar belongs to the list alone. Empty (no fixed toolbar): no box at all. */}
        <div ref={setBar} className={`mx-auto w-full shrink-0 px-6 pt-5 empty:hidden ${wide ? WIDTH_CLASS[width].withAside : WIDTH_CLASS[width].alone}`} data-page-toolbar-slot="" />
        {body}
      </div>
    </PageToolbarSlotContext>
  );
  return (
    <SettingsShellContext value={nav.api}>
      <PageHeadSlotContext value={head}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-settings-shell="">
          {/* Nothing to show (a page with no header and fewer than two sections): no head, no rule. */}
          <div className={`${columnClass} w-full shrink-0 pt-2 [&:has([data-settings-header])]:pt-5 [&:not(:has([data-settings-header],[data-settings-shell-nav]))]:hidden`} data-page-head="">
            <div className="min-w-0 border-b border-border/60">
              <div ref={setHead} />
              <ShellNav nav={nav} className="-mt-1 -mx-2" rowClassName="pb-2" />
            </div>
          </div>
          {body}
        </div>
      </PageHeadSlotContext>
    </SettingsShellContext>
  );
}

/** The row under the title bar for filters / search / page actions (right-aligned). */
/**
 * A whole page with nothing to show (owner-approved audit rule 2026-12-17, docs/ui/states.md): one centred sentence, a
 * quieter second line when it helps, a small button when there is a next step; no decorative icon.
 */
export function PageEmpty({ children, hint, action, className = "", ...data }: { children: ReactNode; hint?: ReactNode; action?: ReactNode; className?: string } & { [key: `data-${string}`]: string | undefined }) {
  return (
    <div {...data} data-page-empty="" className={`flex flex-col items-center gap-1 px-4 py-12 text-center ${className}`}>
      <p className="text-ui text-muted">{children}</p>
      {hint && <p className="text-meta text-subtle">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/**
 * A page's toolbar row above its content: 16 px under it, at least 28 px high. `align="start"` for a row of filters
 * read from the left (the project page's tabs, docs/ui/page-layout.md); the default packs it to the right.
 */
export function PageToolbar({ children, align = "end", className = "", fixed = false, ...data }: { children?: ReactNode; align?: "start" | "end"; className?: string; /** In the page column's fixed row above the scroller (PageBody), not scrolled away with the list. */ fixed?: boolean } & DataAttrs) {
  const row = <div {...data} className={`mb-4 flex min-h-7 min-w-0 flex-wrap items-center gap-2 ${align === "end" ? "justify-end" : ""} ${className}`}>{children}</div>;
  return fixed ? <PageFixed>{row}</PageFixed> : row;
}

/**
 * Anything that belongs in the page column's fixed row (PageBody): a page's filter / search bar, in the order rendered.
 * Outside a PageBody (a part shown inside another layout) it stays where it is.
 */
export function PageFixed({ children }: { children?: ReactNode }) {
  const slot = useContext(PageToolbarSlotContext);
  return slot === undefined ? <>{children}</> : slot ? createPortal(children, slot) : null;
}

/** A page's sections, top to bottom: 24 px apart, nothing else in between (docs/ui/page-layout.md). */
export function PageSections({ children, className = "", ...data }: { children?: ReactNode; className?: string } & DataAttrs) {
  return <div {...data} className={`flex min-w-0 flex-col gap-6 ${className}`}>{children}</div>;
}

/**
 * The column of a page that scrolls inside itself (a timeline keeping its place, a list beside its detail): PageBody's
 * gutters, width and top edge, filling the height instead of scrolling (docs/ui/page-layout.md 「铺满」).
 */
export function PageFill({ children, width = "wide", ...data }: { children?: ReactNode; width?: PageWidth } & DataAttrs) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div {...data} data-page-width={width} className={`mx-auto flex min-h-0 w-full flex-1 flex-col px-6 pt-5 ${WIDTH_CLASS[width].alone}`}>{children}</div>
    </div>
  );
}

type DataAttrs = { [key: `data-${string}`]: string | undefined };

/** Secondary list on the left of a page (Settings tabs, project list). */
export function SubNav({ children }: { children: ReactNode }) {
  return <nav className="w-52 shrink-0 overflow-y-auto border-r border-border p-2">{children}</nav>;
}

export const SUBNAV_ITEM = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-ui/[inherit]";
export const SUBNAV_ON = "bg-surface-2 text-foreground";
export const SUBNAV_OFF = "text-muted hover:bg-surface-2/60 hover:text-foreground";
