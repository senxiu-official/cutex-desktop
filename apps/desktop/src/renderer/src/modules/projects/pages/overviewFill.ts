// 概览 fills the page's height (owner 2026-12-03): measures the page's scroller and each column, then gives the room
// left to the lists with more rows (overviewModel fillCounts). Rows carry data-fill-row="<list>", a list's 「还有 N 个」
// data-fill-footer="<list>", columns data-overview-col. Recomputed on every render and when the scroller or the page
// changes size (lib/resizeHub). A row's height only grows while the page is shown, so the counts settle — as long as
// the model draws what the page draws (owner 2026-12-06, React #185): a list whose 「还有」 line stays when every row
// shows says so (`footerAlways`), each list's footer is measured on its own, and a footer wrapper holds its margins.
// Otherwise reaching a list's total looked nearly free (its footer gone) while the page kept the footer, and the
// counts flipped between two answers on every render.
// Non-component file (Fast Refresh).
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { canObserveResize, sharedResizeObserver } from "../../../lib/resizeHub";
import { FILL_DEFAULT, fillCounts, fillHeight, fillStart, type FillList } from "../overviewModel";

export interface FillSpec {
  key: string;
  /** Rows there are (a list with 0 is not drawn). */
  total: number;
  /** Its column (data-overview-col). */
  col: string;
  /** Its 「还有」 line stays when every row shows (more than it can list, or a count of something else). */
  footerAlways?: boolean;
}

/** A footer's height before one was seen (px). */
const FOOTER_GUESS = 28;

function scrollerOf(el: HTMLElement): HTMLElement | null {
  const view = el.ownerDocument.defaultView;
  if (!view) return null;
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(view.getComputedStyle(p).overflowY)) return p;
  return null;
}

const sameCounts = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/** `ref` goes on the page's root; `shown(key, total)`: how many rows that list shows. */
export function useOverviewFill(specs: readonly FillSpec[]): { ref(el: HTMLElement | null): (() => void) | undefined; shown(key: string, total: number): number } {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const root = useRef<HTMLElement | null>(null);
  const specsNow = useRef(specs);
  specsNow.current = specs;
  const countsNow = useRef(counts);
  countsNow.current = counts;
  const rowPx = useRef<Record<string, number>>({});
  /** Each list's footer height as seen (px); a list whose footer was not seen yet takes the tallest seen. */
  const footerPx = useRef<Record<string, number>>({});
  const trailing = useRef<number | null>(null);
  // Settling guard (owner 2026-12-06, React #185 on 概览): one fill can overflow the screen and the next not, so the
  // counts flip A→B→A forever. On a flip, or after too many changes in one burst, keep the smaller of the two and hold
  // until the scroller's size or the lists change.
  const before = useRef<Record<string, number> | null>(null);
  const held = useRef<string | null>(null);
  const burst = useRef(0);
  const burstReset = useRef(false);

  const measure = useCallback(() => {
    const page = root.current;
    const scroller = page && scrollerOf(page);
    if (!page || !scroller || scroller.clientHeight <= 0) return;
    const situation = `${scroller.clientWidth}x${scroller.clientHeight}|${specsNow.current.map((s) => `${s.key}:${s.total}${s.footerAlways ? "+" : ""}`).join(",")}`;
    if (held.current === situation) return;
    held.current = null;
    const sRect = scroller.getBoundingClientRect();
    const contentTop = sRect.top + scroller.clientTop - scroller.scrollTop;
    for (const f of page.querySelectorAll<HTMLElement>("[data-fill-footer]")) {
      const key = f.dataset.fillFooter ?? "";
      footerPx.current[key] = Math.max(footerPx.current[key] ?? 0, f.getBoundingClientRect().height);
    }
    const anyFooter = Math.max(0, ...Object.values(footerPx.current));
    const cols = [...page.querySelectorAll<HTMLElement>("[data-overview-col]")].map((col) => {
      const rect = col.getBoundingClientRect();
      const lists: FillList[] = [];
      let now = 0;
      for (const s of specsNow.current) {
        if (s.col !== col.dataset.overviewCol || s.total <= 0) continue;
        const rows = col.querySelectorAll<HTMLElement>(`[data-fill-row="${s.key}"]`);
        if (!rows.length) continue;
        let h = rowPx.current[s.key] ?? 0;
        for (const r of rows) h = Math.max(h, r.getBoundingClientRect().height);
        rowPx.current[s.key] = h;
        const l: FillList = { key: s.key, total: s.total, rowPx: h, footerPx: footerPx.current[s.key] || anyFooter || FOOTER_GUESS, footerAlways: s.footerAlways };
        lists.push(l);
        now += fillHeight(l, rows.length);
      }
      const fixed = rect.height - now;
      const least = fixed + lists.reduce((n, l) => n + fillHeight(l, fillStart(l.total)), 0);
      return { top: rect.top, bottom: rect.bottom, lists, least };
    });
    if (!cols.length) return;
    // What follows the columns down to the scroller's end (paddings, the page's own margin): read exactly while the
    // scroller overflows, else the last reading (at first its padding).
    const colsBottom = Math.max(...cols.map((c) => c.bottom));
    if (scroller.scrollHeight > scroller.clientHeight + 1) trailing.current = contentTop + scroller.scrollHeight - colsBottom;
    else if (trailing.current === null) trailing.current = Number.parseFloat(page.ownerDocument.defaultView?.getComputedStyle(scroller).paddingBottom ?? "") || 0;
    // The first screen's bottom, where the columns may end.
    const screenBottom = contentTop + scroller.clientHeight - trailing.current;
    // Columns end together where they can: the screen's bottom, or the longest column's least height.
    const bottom = Math.max(screenBottom, ...cols.map((c) => c.top + c.least));
    const next: Record<string, number> = {};
    for (const c of cols) Object.assign(next, fillCounts(c.lists, bottom - c.top - c.least));
    const current = countsNow.current;
    if (sameCounts(next, current)) return;
    burst.current += 1;
    if (!burstReset.current) {
      burstReset.current = true;
      setTimeout(() => {
        burst.current = 0;
        burstReset.current = false;
      }, 0);
    }
    if ((before.current && sameCounts(next, before.current)) || burst.current > 8) {
      const settled: Record<string, number> = {};
      for (const k of new Set([...Object.keys(next), ...Object.keys(current)])) settled[k] = Math.min(next[k] ?? FILL_DEFAULT, current[k] ?? FILL_DEFAULT);
      held.current = situation;
      before.current = null;
      if (!sameCounts(settled, current)) setCounts(settled);
      return;
    }
    before.current = current;
    setCounts(next);
  }, []);

  useLayoutEffect(measure);

  const ref = useCallback(
    (el: HTMLElement | null) => {
      root.current = el;
      if (!el || !canObserveResize()) return undefined;
      const scroller = scrollerOf(el);
      const ro = sharedResizeObserver(() => measure());
      ro.observe(el);
      if (scroller) ro.observe(scroller);
      return () => ro.disconnect();
    },
    [measure],
  );
  const shown = (key: string, total: number) => Math.min(total, counts[key] ?? FILL_DEFAULT);
  return { ref, shown };
}
