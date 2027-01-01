// 会话中的表格 (owner 2026-12-15): with the height cap on (UiPrefs.chatTables = capped), every table of a Markdown root
// that the cap cuts off gets 「展开全部（共 N 行）」 / 「收起」 centred under it, in place (the owner: 原地展开, not a
// fullscreen view — streamdown's own fullscreen button is off, components/Markdown); it opens only that table.
// The button is portalled into streamdown's wrapper (after its own controls), so copy / download / fullscreen stay; the
// button stays where it was on screen (lib/markdownTables keepInPlace) and the history treats it as a manual toggle.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { Icon } from "@cutex-desktop/ui-icons";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { keepInPlace, TABLE_OPEN_ATTR, tableCut, tableScroller, tableWrappers } from "../lib/markdownTables";

// text-muted is the app's muted text here too: styles.css gives [data-table-toggle] back the app's --color-muted (inside
// .markdown it is streamdown's shadcn background).
const PILL = "flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs text-muted shadow-sm hover:text-foreground";

const sameList = (a: readonly HTMLElement[], b: readonly HTMLElement[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function MarkdownTableToggles({ root }: { root: HTMLElement | null }) {
  const [wrappers, setWrappers] = useState<HTMLElement[]>([]);
  useEffect(() => {
    if (!root) return;
    const scan = () => setWrappers((prev) => {
      const next = tableWrappers(root);
      return sameList(prev, next) ? prev : next;
    });
    scan();
    const view = root.ownerDocument.defaultView;
    const Watch = view?.MutationObserver;
    const mo = Watch ? new Watch(scan) : null;
    mo?.observe(root, { childList: true, subtree: true });
    return () => mo?.disconnect();
  }, [root]);
  return <>{wrappers.map((w, i) => <TableToggle key={i} wrapper={w} />)}</>;
}

function TableToggle({ wrapper }: { wrapper: HTMLElement }) {
  const { t } = useI18n();
  // A manual expand / collapse (lib/userLayoutToggle): the history following its bottom stays on it, with no kept room.
  const userToggle = useUserLayoutToggle();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [cut, setCut] = useState(false);
  const [rows, setRows] = useState(0);
  const [open, setOpen] = useState(() => wrapper.hasAttribute(TABLE_OPEN_ATTR));
  const scrollerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const span = wrapper.ownerDocument.createElement("span");
    span.setAttribute("data-table-toggle", "");
    wrapper.appendChild(span);
    setHost(span);
    const scroller = tableScroller(wrapper);
    scrollerRef.current = scroller;
    const view = wrapper.ownerDocument.defaultView;
    const check = () => {
      setCut(!!scroller && tableCut(scroller));
      setRows(scroller?.querySelector("tbody")?.rows.length ?? 0);
    };
    check();
    const Observer = view?.ResizeObserver;
    const ro = scroller && Observer ? new Observer(check) : null;
    if (scroller && ro) {
      ro.observe(scroller);
      const table = scroller.querySelector("table");
      if (table) ro.observe(table);
    }
    return () => {
      ro?.disconnect();
      span.remove();
      setHost(null);
    };
  }, [wrapper]);
  if (!host || (!cut && !open)) return null;
  const toggle = (button: HTMLElement) => {
    const next = !open;
    userToggle(() => keepInPlace(button, () => {
      if (next) wrapper.setAttribute(TABLE_OPEN_ATTR, "");
      else wrapper.removeAttribute(TABLE_OPEN_ATTR);
    }));
    setOpen(next);
    // Measured now, not on the next resize callback: closing must not drop the button for a frame.
    const scroller = scrollerRef.current;
    if (scroller) setCut(tableCut(scroller));
  };
  // The long-message fold's pill (components/Foldable): centred on the table's bottom edge, always shown.
  return createPortal(
    <button
      type="button"
      className={PILL}
      aria-expanded={open}
      data-tip={t(open ? "markdown.table.collapseTip" : "markdown.table.expandTip")}
      onClick={(e) => toggle(e.currentTarget)}
    >
      <Icon name={open ? "collapseAll" : "expandAll"} size="xs" />
      {open ? t("markdown.table.collapse") : t("markdown.table.expandRows", { n: rows })}
    </button>,
    host,
  );
}
