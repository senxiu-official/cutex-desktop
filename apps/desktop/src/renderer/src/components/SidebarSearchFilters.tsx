// The sidebar's 筛选名单 controls (owner 2026-12-14, search entries design A; was the sidebar search, design A of
// owner 2026-11-27): 筛选 — one button with how many conditions are set, its popover (a `.float` over the list, nothing
// moves) with the one roster condition, 只看这个工作目录; the condition as a removable chip while the popover is closed;
// and the 消息搜索 button beside the field, which opens the search page with or without text. Message-history
// conditions (含已归档 / 发送方 / 类型 / 时间) live on the page only. The directory is lib/sessionSearchStore's `dir`.
import { useEffect, useRef } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { setDirFilter, useSessionSearch } from "../lib/sessionSearchStore";
import { bindingLabel } from "../lib/keybindings";
import { openModifiers } from "../lib/openModifiers";
import { openMessageSearch, type MessageSearchOpen } from "../lib/messageSearch";
import type { SessionSearchHosts } from "../lib/useSessionSearchHosts";
import { InfoMark } from "./InfoMark";
import { DirFilterRow } from "./SidebarSessionSearch";

export function FilterToggle({ open, onToggle }: { open: boolean; onToggle(): void }) {
  const { t } = useI18n();
  const n = useSessionSearch((s) => (s.dir ? 1 : 0));
  const label = n ? t("searchX.filtersCount", { n }) : t("searchX.filters");
  return (
    <button type="button" data-search-filters-toggle="" aria-expanded={open} aria-haspopup="dialog" aria-label={label} data-tip={t("searchX.filtersTip")} onClick={onToggle}
      className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-ctl px-1.5 text-caption hover:bg-hover ${open ? "bg-accent/10 text-accent" : n ? "text-accent" : "text-muted"}`}>
      <Icon name="options" size="sm" />
      {n > 0 && <span className="tabular-nums" data-search-filters-count="">{n}</span>}
    </button>
  );
}

/**
 * 消息搜索 beside the field: opens the search page (main area; Ctrl/⌘ or middle click: in a Shelf), with `search()`'s
 * text and host when there are any (owner 2026-12-14: the page must open without typing first).
 */
export function MessageSearchButton({ search }: { search(): MessageSearchOpen }) {
  const { t } = useI18n();
  const label = t("searchX.messageSearch");
  const keys = bindingLabel("messageSearch");
  const open = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; button?: number; currentTarget: HTMLElement }) => openMessageSearch(search(), openModifiers(e), e.currentTarget);
  return (
    <button type="button" data-sidebar-message-search="" aria-label={label} aria-keyshortcuts={keys || undefined} data-tip={keys ? `${t("searchX.messageSearchTip")} (${keys})` : t("searchX.messageSearchTip")}
      onClick={open} onAuxClick={(e) => e.button === 1 && open(e)} onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      className="inline-flex h-6 shrink-0 items-center rounded-ctl px-1.5 text-muted hover:bg-hover hover:text-foreground">
      <Icon name="messageSearch" size="sm" />
    </button>
  );
}

/** Clicks here do not close the popover: the 筛选 button (it toggles) and the field beside it. */
const KEEPS_OPEN = "[data-search-filters-toggle], [data-sidebar-search]";

/** The popover under the field's row (its parent is `relative`): a `.float` over the list, the list does not move. */
export function SearchFilterPanel({ hosts, cwdsOf, focus, onClose, onMore }: { hosts: SessionSearchHosts; cwdsOf: (hostId: string) => string[]; focus: string; onClose(): void; onMore(e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; currentTarget: HTMLElement }): void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // A press outside (in this window: the sidebar may be in a popped-out one) or Esc closes it.
  useEffect(() => {
    const doc = ref.current?.ownerDocument;
    if (!doc) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || ref.current?.contains(target) || target.closest?.(KEEPS_OPEN)) return;
      close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (!ref.current?.contains(doc.activeElement) && !doc.activeElement?.closest?.("[data-search-filters-toggle]")) return;
      e.preventDefault();
      close.current();
      doc.querySelector<HTMLElement>("[data-search-filters-toggle]")?.focus();
    };
    doc.addEventListener("pointerdown", onDown, true);
    doc.addEventListener("keydown", onKey);
    return () => {
      doc.removeEventListener("pointerdown", onDown, true);
      doc.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <div ref={ref} role="dialog" aria-label={t("searchX.filters")} data-search-filters="" className="float absolute top-full right-2 z-30 -mt-1 flex w-[min(17rem,calc(100%-1rem))] flex-col gap-2 px-3 py-2.5">
      <div className="flex min-w-0 flex-col gap-1" data-search-filter-group="dir">
        <div className="flex items-center gap-1 text-caption font-semibold text-muted">
          {t("searchX.dir")}
          <InfoMark text={t("searchX.dirHint")} />
        </div>
        <DirFilterRow hosts={hosts} cwdsOf={cwdsOf} focus={focus} />
      </div>
      <button type="button" data-search-filters-more="" onClick={onMore} className="self-start border-t border-border pt-1.5 text-left text-caption text-accent hover:underline">
        {t("searchX.moreOnPage")}
      </button>
    </div>
  );
}

/** The set condition while the popover is closed (nothing when none is set: the sidebar stays quiet). */
export function SearchFilterChips() {
  const { t } = useI18n();
  const dir = useSessionSearch((s) => s.dir);
  if (!dir) return null;
  return (
    <div data-search-chips="" className="flex min-w-0 flex-wrap gap-1 px-2.5 pb-1.5">
      <span className="inline-flex h-5 min-w-0 max-w-full items-center gap-0.5 rounded-full bg-accent/10 pr-0.5 pl-2 text-caption text-accent" data-search-chip="dir" data-tip={dir.path}>
        <span className="truncate">{t("searchX.chipDir", { path: dir.path.split(/[\\/]/).filter(Boolean).pop() ?? dir.path })}</span>
        <button type="button" aria-label={t("searchX.remove")} data-tip={t("searchX.remove")} onClick={() => void setDirFilter(null)} className="inline-flex size-4 shrink-0 items-center justify-center rounded-full hover:bg-accent/15"><Icon name="close" size="xs" /></button>
      </span>
    </div>
  );
}
