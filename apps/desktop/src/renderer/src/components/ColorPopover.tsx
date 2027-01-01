// A colour as one small button: the colour in use, its palette (components/ColorChoices, BadgeTintPicker…) in a popover
// (owner 2026-12-18 for 编辑信息's badge colour; 2026-12-29 for 账号 › 外观 › 颜色 and every other settings row that laid
// the whole palette out on the page). The popover stays open while colours are tried; Escape or a press outside closes
// it, and Escape there closes nothing else (components/Menu Popover, focusContent).
// The palette is drawn in the popover's own layer, outside the row: a change in it counts as the button's for Settings'
// unsaved-change tracking (lib/settingsDrafts actsFor).
import { useRef, type ReactNode } from "react";
import { actsFor } from "../lib/settingsDrafts";
import { Popover } from "./Menu";

/** A swatch for 「no colour」: a diagonal line on the surface. */
export const NO_COLOR = "linear-gradient(to top right, var(--surface) calc(50% - 1px), var(--fg-subtle) 50%, var(--surface) calc(50% + 1px))";

export function ColorPopover({ color, label, state, mark, disabled = false, children, ...data }: {
  /** What the button shows (a CSS colour or gradient). */
  color: string;
  /** What the colour is for: the button's name. */
  label: string;
  /** The choice in words when the colour alone does not say it (自动, 无). */
  state?: string;
  /** Drawn on the colour (自动's A). */
  mark?: ReactNode;
  disabled?: boolean;
  /** The palette. */
  children: ReactNode;
} & { [d: `data-${string}`]: string | undefined }) {
  const origin = useRef<HTMLSpanElement>(null);
  const name = state ? `${label} · ${state}` : label;
  return (
    <span ref={origin} className="inline-flex shrink-0" {...data}>
      <Popover align="right" width="w-max" focusContent disabled={disabled} triggerProps={{ "data-color-popover-trigger": "" }} triggerTitle={name} triggerLabel={name}
        triggerClassName="press flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md border border-border bg-background hover:bg-surface-2 disabled:opacity-50"
        trigger={<span data-color-popover-swatch="" className="flex size-5 items-center justify-center rounded-full border border-foreground/20" style={{ background: color }}>{mark}</span>}>
        {() => <div ref={(el) => { if (el && origin.current) actsFor(el, origin.current); }} className="w-[17rem] max-w-full p-2" data-color-popover="">{children}</div>}
      </Popover>
    </span>
  );
}
