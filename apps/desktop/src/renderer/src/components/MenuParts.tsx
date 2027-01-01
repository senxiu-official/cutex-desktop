// The parts around menu rows (UI audit P0-3, docs/ui/menu.md §6): one separator, one section title, one float head
// and one key cap, instead of two or four hand-written kinds. The row itself is lib/menuRow MENU_ROW.
import type { ReactNode } from "react";

/** A line between groups of rows. */
export function MenuSeparator() {
  return <div role="separator" data-menu-separator="" className="mx-2 my-1 h-px bg-border" />;
}

/** A group's small title above its rows (not bold, not upper-case; 040 §2.1 / popover style §6). */
export function MenuSection({ children }: { children: ReactNode }) {
  return <div data-menu-section="" className="px-2.5 pt-1.5 pb-0.5 text-caption/[inherit] text-subtle">{children}</div>;
}

/**
 * A float's head (040 §2.1: 12 × 10; docs/ui popover style §6): the title — a small grey title, or an entity's identity
 * passed as `title` — then a count, then at most one quiet action on the right. No paragraph under it: notes go in an
 * InfoMark.
 */
export function FloatHead({ title, count, right, className = "" }: { title: ReactNode; count?: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div data-float-head="" className={`flex shrink-0 items-center gap-2 px-3 py-2.5 ${className}`}>
      <span data-float-head-title="" className="flex min-w-0 items-center gap-1.5 truncate text-meta font-medium text-subtle">{title}</span>
      {count}
      <span className="ml-auto flex shrink-0 items-center gap-1">{right}</span>
    </div>
  );
}

/**
 * A key cap. `hint` (default): a quiet outlined cap beside a label (title bar buttons, ⌘K rows). `key`: a filled cap in
 * a shortcut list, where the key is the content.
 */
export function Kbd({ children, tone = "hint", className = "" }: { children: ReactNode; tone?: "hint" | "key"; className?: string }) {
  const look = tone === "key"
    ? "h-6 bg-surface-2 px-1.5 text-foreground"
    : "px-1 leading-[15px] text-subtle";
  return <kbd data-kbd={tone} className={`inline-flex shrink-0 items-center rounded border border-border font-mono text-caption/[inherit] ${look} ${className}`}>{children}</kbd>;
}
