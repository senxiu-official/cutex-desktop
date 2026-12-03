// The shared colour picker (owner 2026-12-03): lib/colorRange's swatches, then a custom colour (colour well + hex
// field). Each picker puts its own choices first (`leading`: 自动, cutex's named project colours, Profile 颜色…) and
// may add colours already in use (`recent`). It hands back lowercase `#rrggbb`; a hex typed applies once it is valid, a
// colour well pick when the system picker closes (no save per drag step).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { cleanHexColor, isCustomColor, SHARED_COLORS, sameHexColor } from "../lib/colorRange";

const RING = "ring-2 ring-foreground ring-offset-2 ring-offset-surface";
/** A typed colour applies only once all six digits are there (a short `#abc` on the way to `#abcdef` must not). */
const fullHex = (v: string) => (/^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);

export function ColorChoices({ value, onChange, leading, hide = [], recent = [], onPreview, disabled = false, fallback = "#4c8dff" }: {
  /** The chosen colour (any hex case); null / a name: no swatch is selected. */
  value: string | null;
  /** `el`: the control that changed (Settings' change tracking, lib/settingsDrafts settingsControlChanged). */
  onChange(hex: string, el: HTMLElement): void;
  leading?: ReactNode;
  /** Swatches drawn by `leading` already (cutex's named project colours): left out here. */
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
    <button key={hex} type="button" disabled={disabled} onClick={(e) => onChange(hex, e.currentTarget)} aria-pressed={sameHexColor(chosen, hex)} aria-label={label} data-tip={label}
      data-color-swatch={hex}
      onPointerEnter={() => onPreview?.(hex)} onPointerLeave={() => onPreview?.(null)} onFocus={() => onPreview?.(hex)} onBlur={() => onPreview?.(null)}
      className={`press-solid h-5 w-5 shrink-0 rounded-full border border-foreground/20 hover:brightness-110 disabled:opacity-50 ${sameHexColor(chosen, hex) ? RING : ""}`} style={{ background: hex }} />
  );
  const shown = SHARED_COLORS.filter(([, hex]) => !hide.some((h) => sameHexColor(h, hex)));
  return (
    <div className="flex min-w-0 flex-col gap-2" data-color-choices="">
      {leading && <div className="flex flex-wrap items-center gap-2">{leading}</div>}
      <div className="flex max-w-[264px] flex-wrap items-center gap-2" data-color-swatches="">
        {shown.map(([name, hex]) => swatch(hex, t(`section.color.${name}` as MessageKey)))}
      </div>
      <div className="flex flex-wrap items-center gap-2" data-color-custom={custom ? chosen! : ""}>
        <span className="text-xs text-muted">{t("section.lookCustom")}</span>
        <label title={t("section.lookCustom")} className={`relative h-5 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border border-foreground/20 ${custom ? RING : ""}`}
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
