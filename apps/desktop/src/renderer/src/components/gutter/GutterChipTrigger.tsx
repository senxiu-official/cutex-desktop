// The quick bar's labelled trigger (变量, 备忘, 书签; UI audit 2026-12-17 F): one look for every item that draws its own
// trigger — the icon at `sm`, the label, a neutral count when there is one, `data-tip` (never a native title) and
// `aria-haspopup`. Open: the neutral selected face (no light accent). `active`: the item has something in effect (its
// icon and label read as foreground).
import type { ReactNode } from "react";
import { CountBadge } from "../Tag";

type DataAttributes = { [key: `data-${string}`]: string | number | undefined };

export function GutterChipTrigger({ open, toggle, label, icon, count, tip, active, ...data }: {
  open: boolean; toggle(): void; label: string; icon: ReactNode;
  count?: number; tip?: string; active?: boolean;
} & DataAttributes) {
  return (
    <button type="button" onClick={toggle} aria-expanded={open} aria-haspopup="dialog" aria-label={label} data-tip={tip ?? label} {...data}
      className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs ${open ? "bg-selected text-foreground" : active ? "text-foreground hover:bg-hover" : "text-subtle hover:bg-hover hover:text-muted"}`}>
      {icon}
      <span>{label}</span>
      {!!count && <CountBadge count={count} tone="neutral" />}
    </button>
  );
}
