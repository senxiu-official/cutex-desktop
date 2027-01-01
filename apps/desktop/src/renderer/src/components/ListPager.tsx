// The bar under a list that is its page (docs/ui/long-list.md §3, owner 2026-12-19): 「第 a–b 条，共 M 条」, ‹ pages ›
// and 每页 20 / 50 / 100 / 全部 (remembered per list, lib/listPages). It stays at the bottom of the screen while the page
// scrolls. HostListPager: a list the host pages (cursors) — the same bar with ‹ › only, the size is the request's limit.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { pageNumbers, PAGE_SIZES, scrollListTop, type PagedList, type PageSize } from "../lib/listPages";
import { useSurfaceBehind } from "../lib/surfaceBehind";
import { Select } from "./settings/Form";

const STEP = "flex h-7 min-w-7 items-center justify-center rounded-md border border-border px-1.5 text-caption tabular-nums text-muted hover:bg-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-accent/60";
const CURRENT = "border-accent/60 bg-accent/10 text-foreground";

function Bar({ children, range }: { children: React.ReactNode; range: string }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const bg = useSurfaceBehind(el);
  return (
    <nav ref={setEl} className="sticky bottom-0 z-[5] -mx-1 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 py-2" style={bg ? { background: bg, boxShadow: "0 -1px 0 var(--color-border)" } : undefined} data-list-pager="">
      <span className="text-xs tabular-nums text-subtle" data-list-pager-range="">{range}</span>
      <span className="ml-auto flex flex-wrap items-center gap-1">{children}</span>
    </nav>
  );
}

function SizeSelect({ size, onSize, sizes }: { size: PageSize; onSize(size: PageSize): void; sizes: readonly PageSize[] }) {
  const { t } = useI18n();
  const at = useRef<HTMLSpanElement>(null);
  // Back to the list's start once the rows of the new size are drawn (review 5e8bb1fa5 P2-4): scrolling before they are
  // drawn left the browser's scroll anchoring to keep the old rows in view, mid-list. Again a frame later, after the
  // anchoring adjustment.
  const changed = useRef(false);
  useEffect(() => {
    const el = at.current;
    if (!changed.current || !el) return;
    changed.current = false;
    scrollListTop(el);
    const win = el.ownerDocument.defaultView;
    const frame = win?.requestAnimationFrame(() => scrollListTop(el));
    return () => { if (frame !== undefined) win?.cancelAnimationFrame(frame); };
  }, [size]);
  return (
    <span ref={at} role="toolbar" aria-label={t("list.pager.size")} className="ml-2 flex items-center gap-1.5 text-xs text-subtle">
      {t("list.pager.size")}
      <Select<string> size="sm" width="w-auto" label={t("list.pager.size")} value={String(size)} data-list-page-size=""
        options={sizes.map((n) => ({ value: String(n), label: n === 0 ? t("list.pager.all") : String(n) }))}
        onChange={(v) => { changed.current = true; onSize(Number(v) as PageSize); }} />
    </span>
  );
}

/** The pager of a list held in full (usePagedList). Nothing while every row fits the smallest page. */
export function ListPager({ list }: { list: Pick<PagedList<unknown>, "matched" | "rows" | "from" | "page" | "pages" | "setPage" | "size" | "setSize"> }) {
  const { t } = useI18n();
  const total = list.matched.length;
  if (total <= PAGE_SIZES[0]) return null;
  // Another page starts at its first row: a list scrolled past its top comes back to it (its bar stays where it is).
  const turn = (from: HTMLElement, page: number) => { list.setPage(page); scrollListTop(from); };
  const range = list.rows.length ? t("list.pager.range", { from: list.from + 1, to: list.from + list.rows.length, total }) : t("list.pager.none", { total });
  return (
    <Bar range={range}>
      {list.pages > 1 && <>
        <button type="button" className={STEP} disabled={list.page <= 1} aria-label={t("list.pager.prev")} title={t("list.pager.prev")} onClick={(e) => turn(e.currentTarget, list.page - 1)} data-list-page-prev=""><Icon name="back" size="xs" /></button>
        {pageNumbers(list.page, list.pages).map((n, i) => n === "gap"
          ? <span key={`gap${i}`} className="px-0.5 text-caption text-subtle">…</span>
          : <button key={n} type="button" className={`${STEP} ${n === list.page ? CURRENT : ""}`} aria-current={n === list.page ? "page" : undefined} aria-label={t("list.pager.page", { n })} onClick={(e) => turn(e.currentTarget, n)} data-list-page={n}>{n}</button>)}
        <button type="button" className={STEP} disabled={list.page >= list.pages} aria-label={t("list.pager.next")} title={t("list.pager.next")} onClick={(e) => turn(e.currentTarget, list.page + 1)} data-list-page-next=""><Icon name="collapsed" size="xs" /></button>
      </>}
      <SizeSelect size={list.size} onSize={list.setSize} sizes={PAGE_SIZES} />
    </Bar>
  );
}

/** The pager of a list the host pages: ‹ › only; `total` when the host says it. 全部 is not offered (one request); `max`:
 *  the host's own limit (sizes above it are not offered). */
export function HostListPager({ from, count, total, hasPrev, hasNext, onPrev, onNext, size, onSize, max }: {
  from: number; count: number; total?: number; hasPrev: boolean; hasNext: boolean; onPrev(): void; onNext(): void; size: PageSize; onSize(size: PageSize): void; max?: number;
}) {
  const { t } = useI18n();
  if (!hasPrev && !hasNext && count <= PAGE_SIZES[0]) return null;
  const range = !count ? t("list.pager.empty") : total === undefined ? t("list.pager.rangeOpen", { from: from + 1, to: from + count }) : t("list.pager.range", { from: from + 1, to: from + count, total });
  return (
    <Bar range={range}>
      <button type="button" className={STEP} disabled={!hasPrev} aria-label={t("list.pager.prev")} title={t("list.pager.prev")} onClick={(e) => { onPrev(); scrollListTop(e.currentTarget); }} data-list-page-prev=""><Icon name="back" size="xs" /></button>
      <button type="button" className={STEP} disabled={!hasNext} aria-label={t("list.pager.next")} title={t("list.pager.next")} onClick={(e) => { onNext(); scrollListTop(e.currentTarget); }} data-list-page-next=""><Icon name="collapsed" size="xs" /></button>
      <SizeSelect size={size} onSize={onSize} sizes={PAGE_SIZES.filter((n) => n !== 0 && (max === undefined || n <= max))} />
    </Bar>
  );
}
