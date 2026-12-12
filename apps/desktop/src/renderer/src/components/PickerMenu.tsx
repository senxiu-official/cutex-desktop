import { isImeComposing } from "../lib/ime";
// A picker with the title-bar host switcher's look and keys (components/HostSwitcher): the button shows what is chosen
// with ⌄; the menu has sections (a thin rule and a caption between them), a ✓ on the chosen row and an optional › at a
// row's end for another place of that item. ↑ / ↓ / Enter / Esc inside; the cursor starts on the chosen row; a click
// outside closes it. First used by the 个人助理 page (owner 2026-11-29: 「像左上角的主机选择」).
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useTrackOverlay } from "../lib/openOverlays";
import { useOwnerWindow } from "../lib/ownerContext";
import { FloatMore, useRowsBelow } from "./FloatMore";

export interface PickerRow {
  key: string;
  /** Icon or avatar before the label. */
  lead?: ReactNode;
  label: ReactNode;
  /** Subtle text after the label (state, host). */
  sub?: ReactNode;
  /** Badges before the ✓. */
  trail?: ReactNode;
  selected?: boolean;
  onPick(): void;
  /** › at the row's end: another place for this item (the switcher's 管理主机). */
  chevron?: { label: string; run(): void };
  /** Test / probe attributes for the row. */
  attrs?: Record<string, string>;
}

export interface PickerSection {
  key: string;
  title?: string;
  rows: readonly PickerRow[];
}

export function PickerMenu({ face, tip, label, sections, attrs, size = "sm", portal = false }: {
  /** What the button shows (the chosen item). */
  face: ReactNode;
  tip?: string;
  /** Accessible name of the button. */
  label: string;
  sections: readonly PickerSection[];
  attrs?: Record<string, string>;
  /** `md`: a page title's size (the switcher in the title bar is `sm`). */
  size?: "sm" | "md";
  /**
   * Draw the menu in the window's body, placed under the button: for a picker in a bar that the content beside it
   * paints over (a Shelf pane's title bar: the pane bodies are a separate layer).
   */
  portal?: boolean;
}) {
  const win = useOwnerWindow();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const below = useRowsBelow(list, ":scope > [role=menuitem]");
  useTrackOverlay(open);
  const rows = sections.flatMap((s) => s.rows);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const pick = (row: PickerRow | undefined) => {
    if (!row) return;
    setOpen(false);
    row.onPick();
  };

  useEffect(() => {
    if (!open) return;
    setCursor(Math.max(0, rowsRef.current.findIndex((r) => r.selected)));
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      const count = rowsRef.current.length;
      if (e.key === "Escape") setOpen(false);
      else if (e.key === "ArrowDown") setCursor((c) => (c + 1) % count);
      else if (e.key === "ArrowUp") setCursor((c) => (c - 1 + count) % count);
      else if (e.key === "Enter") pick(rowsRef.current[cursorRef.current]);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    win.document.addEventListener("mousedown", onDown);
    win.document.addEventListener("keydown", onKey, true);
    return () => {
      win.document.removeEventListener("mousedown", onDown);
      win.document.removeEventListener("keydown", onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  let index = 0;
  const renderRow = (row: PickerRow) => {
    const i = index++;
    return (
      <div key={row.key} role="menuitem" tabIndex={-1} aria-checked={row.selected || undefined} onMouseEnter={() => setCursor(i)} onClick={() => pick(row)} {...row.attrs}
        className={`press flex w-full cursor-default items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${i === cursor ? "bg-surface-2" : "hover:bg-surface-2"}`}>
        {row.lead}
        <span className="min-w-0 flex-1 truncate">
          {row.label}
          {row.sub && <span className="text-subtle"> · {row.sub}</span>}
        </span>
        {row.trail}
        <span className="w-3.5 shrink-0 text-accent">{row.selected && <Check size={13} />}</span>
        {row.chevron ? (
          <button type="button" data-tip={row.chevron.label} aria-label={row.chevron.label} data-picker-chevron=""
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
              row.chevron!.run();
            }}
            className="press-icon shrink-0 rounded p-1 text-subtle hover:bg-surface hover:text-foreground">
            <ChevronRight size={13} />
          </button>
        ) : (
          <span className="w-6 shrink-0" />
        )}
      </div>
    );
  };

  const [at, setAt] = useState<CSSProperties | null>(null);
  useEffect(() => {
    if (!open || !portal) return;
    const r = ref.current?.getBoundingClientRect();
    if (r) setAt({ position: "fixed", left: Math.max(8, Math.min(r.left, win.innerWidth - 328)), top: r.bottom });
  }, [open, portal, win]);
  const menu = (
    <div ref={list} role="menu" style={portal ? (at ?? { position: "fixed", visibility: "hidden" }) : undefined} className={`float float-scroll z-[160] mt-1 max-h-[70vh] w-80 overflow-y-auto p-1 ${portal ? "" : "absolute top-full left-0"}`}>
      {sections.map((s, k) => (
        <Fragment key={s.key}>
          {k > 0 && <div className="my-1 border-t border-border" />}
          {s.title && <div className="px-2.5 pt-1.5 pb-0.5 text-caption/[inherit] text-subtle">{s.title}</div>}
          {s.rows.map(renderRow)}
        </Fragment>
      ))}
      <FloatMore n={below} list={list} />
    </div>
  );

  return (
    // flex: a <button> is as wide as its face unless it is a flex item, so in a narrow bar (a Shelf's project head with
    // 「（自动）」) the name would not truncate and the face would run under the next crumb.
    <div ref={ref} className="relative flex min-w-0">
      <button type="button" data-tip={tip} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} {...attrs}
        className={`press flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${size === "md" ? "-ml-2 text-title/[inherit] font-semibold text-foreground" : "text-xs text-muted"} ${open ? "bg-surface-2 text-foreground" : ""}`}>
        {face}
        <ChevronDown size={size === "md" ? 14 : 12} className="shrink-0 text-subtle" />
      </button>
      {open && (portal ? createPortal(menu, win.document.body) : menu)}
    </div>
  );
}
