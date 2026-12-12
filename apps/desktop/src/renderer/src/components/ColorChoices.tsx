// The shared colour picker (owner 2026-12-03): lib/colorRange's swatches, then a custom colour (colour well + hex
// field). Each picker puts its own choices first (`presets`: 自动, cutex's named project colours, the accent presets…;
// `leading` for anything that is not a swatch) and may add colours already in use (`recent`). It hands back lowercase
// `#rrggbb`; a hex typed applies once it is valid, a colour well pick when the system picker closes (no save per drag
// step).
// One swatch grid for every colour picker (owner 2026-12-09, 外观 › 强调色): every swatch the same size (the selected
// ring drawn outside it, never resizing it), one gap between rows and columns, the grid as wide as its column allows
// up to SWATCHES_PER_ROW; a picker's own group (presets) sits on the same grid above a divider.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { cleanHexColor, isCustomColor, SHARED_COLORS, sameHexColor } from "../lib/colorRange";

/** The one swatch size (24 px), as a class. */
export const SWATCH = "h-6 w-6 shrink-0 rounded-full";
/** The selected mark: a ring outside the swatch (box-shadow; the swatch keeps its size). */
export const SWATCH_RING = "ring-2 ring-foreground ring-offset-2 ring-offset-surface";
/** At most this many swatches on a row, however wide the column. */
export const SWATCHES_PER_ROW = 16;
/** 16 × 1.5rem + 15 × 0.5rem gaps. */
const GRID_MAX = "max-w-[31.5rem]";
/** The grid itself, as a class (a radiogroup that keeps its own element: BadgeTintPicker). */
export const SWATCH_GRID = `grid w-full ${GRID_MAX} grid-cols-[repeat(auto-fill,1.5rem)] gap-2`;

type Data = { [attr: `data-${string}`]: string | boolean | undefined };
export type SwatchAlign = "start" | "end";

/** The grid: 24 px tracks, 8 px gaps, as many columns as fit (up to SWATCHES_PER_ROW); `end`: flush with the row's right edge. */
export function SwatchGrid({ align = "start", className = "", children, ...rest }: HTMLAttributes<HTMLDivElement> & Data & { align?: SwatchAlign }) {
  return (
    <div data-swatch-grid="" {...rest} className={`${SWATCH_GRID} ${align === "end" ? "justify-end group-data-[narrow]/card:justify-start" : "justify-start"} ${className}`}>
      {children}
    </div>
  );
}

/** One swatch: `color` fills it (a CSS colour or gradient); `children` draw on it (自动's A, a check). */
export function Swatch({ color, selected, label, className = "", style, children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "color"> & Data & { color: string; selected: boolean; label: string }) {
  return (
    <button type="button" aria-label={label} data-tip={label} data-swatch="" {...rest}
      className={`press-solid ${SWATCH} flex items-center justify-center border border-foreground/20 hover:brightness-110 disabled:opacity-50 ${selected ? SWATCH_RING : ""} ${className}`}
      style={{ background: color, ...style }}>
      {children}
    </button>
  );
}

/** A full `#rrggbb` (a short `#abc` on the way to `#abcdef` must not apply). */
const fullHex = (v: string) => (/^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);

export function ColorChoices({ value, onChange, leading, presets, presetsGrid, align = "start", hide = [], recent = [], onPreview, disabled = false, fallback = "#4c8dff" }: {
  /** The chosen colour (any hex case); null / a name: no swatch is selected. */
  value: string | null;
  /** `el`: the control that changed (Settings' change tracking, lib/settingsDrafts settingsControlChanged). */
  onChange(hex: string, el: HTMLElement): void;
  /** Controls that are not swatches (a 「Profile 颜色」 button), on a line above the grid. */
  leading?: ReactNode;
  /** The picker's own swatches (Swatch, or buttons of SWATCH size): a group on the same grid, above a divider. */
  presets?: ReactNode;
  /** Attributes of the presets' grid (a radiogroup's role and handlers). */
  presetsGrid?: HTMLAttributes<HTMLDivElement> & Data;
  /** `end`: right-aligned with the other controls of a settings row. */
  align?: SwatchAlign;
  /** Swatches drawn by `presets` already (cutex's named project colours): left out here. */
  hide?: readonly string[];
  /** Colours in use elsewhere (other folders' custom ones): one click to reuse. */
  recent?: readonly string[];
  /** The colour under the pointer (null: none), for a live preview. */
  onPreview?(hex: string | null): void;
  disabled?: boolean;
  /** The colour well's start when nothing is chosen. */
  fallback?: string;
}) {
  const { t } = useI18n();
  const chosen = cleanHexColor(value);
  const [draft, setDraft] = useState(chosen ?? "");
  useEffect(() => setDraft(chosen ?? ""), [chosen]);
  const typed = fullHex(draft);
  const custom = isCustomColor(chosen, [...hide, ...recent]);
  const well = useRef<HTMLInputElement>(null);
  const commit = useRef(onChange);
  commit.current = onChange;
  const preview = useRef(onPreview);
  preview.current = onPreview;
  useEffect(() => {
    const el = well.current;
    if (!el) return;
    // The native `change` fires when the system picker closes; React's onChange fires per drag step.
    const done = () => { const c = cleanHexColor(el.value); preview.current?.(null); if (c) commit.current(c, el); };
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, []);
  const swatch = (hex: string, label: string) => (
    <Swatch key={hex} color={hex} label={label} selected={sameHexColor(chosen, hex)} disabled={disabled} aria-pressed={sameHexColor(chosen, hex)} data-color-swatch={hex}
      onClick={(e) => onChange(hex, e.currentTarget)}
      onPointerEnter={() => onPreview?.(hex)} onPointerLeave={() => onPreview?.(null)} onFocus={() => onPreview?.(hex)} onBlur={() => onPreview?.(null)} />
  );
  const shown = SHARED_COLORS.filter(([, hex]) => !hide.some((h) => sameHexColor(h, hex)));
  return (
    <div className={`flex w-full min-w-0 flex-col gap-2 ${align === "end" ? "items-end group-data-[narrow]/card:items-start" : "items-start"}`} data-color-choices="">
      {leading && <div className="flex flex-wrap items-center gap-2">{leading}</div>}
      {presets && (
        <>
          <SwatchGrid align={align} data-color-presets="" {...presetsGrid}>{presets}</SwatchGrid>
          <div aria-hidden className={`h-px w-full ${GRID_MAX} bg-border/70`} />
        </>
      )}
      <SwatchGrid align={align} data-color-swatches="">
        {shown.map(([name, hex]) => swatch(hex, t(`section.color.${name}` as MessageKey)))}
      </SwatchGrid>
      <div className="flex flex-wrap items-center gap-2" data-color-custom={custom ? chosen! : ""}>
        <span className="text-xs text-muted">{t("section.lookCustom")}</span>
        <label title={t("section.lookCustom")} className={`relative ${SWATCH} cursor-pointer overflow-hidden border border-foreground/20 ${custom ? SWATCH_RING : ""}`}
          style={{ background: custom ? chosen! : "conic-gradient(#ff5555, #ffdb55, #50cd77, #4cbbff, #9864ff, #ff55af, #ff5555)" }}>
          <input ref={well} type="color" disabled={disabled} value={cleanHexColor(draft) ?? chosen ?? cleanHexColor(fallback) ?? "#4c8dff"} aria-label={t("section.lookCustom")} data-color-well=""
            onChange={(e) => { setDraft(e.target.value); onPreview?.(cleanHexColor(e.target.value)); }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default" />
        </label>
        <input type="text" value={draft} disabled={disabled} maxLength={7} spellCheck={false} placeholder="#RRGGBB" aria-label={t("section.lookCustomHex")} aria-invalid={!!draft && !typed} data-color-hex=""
          onChange={(e) => { setDraft(e.target.value); const c = fullHex(e.target.value); if (c && !sameHexColor(c, chosen)) onChange(c, e.currentTarget); }}
          className="w-[86px] rounded-md border border-border bg-background px-2 py-0.5 font-mono text-xs text-foreground outline-none focus:border-accent disabled:opacity-50" />
        {recent.map((hex) => swatch(hex, hex))}
      </div>
      {draft && !typed && <p className="text-caption text-danger">{t("section.lookCustomInvalid")}</p>}
    </div>
  );
}
