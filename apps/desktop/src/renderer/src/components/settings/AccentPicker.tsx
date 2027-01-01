// 外观 → 强调色 (owner 2026-11-25): eight preset dots (one radio group, the first group of the shared swatch grid;
// owner 2026-12-09: one size and gap for all), then the shared colour range and a custom colour
// (components/ColorChoices, as every other colour picker; owner 2026-12-03), all behind the colour in use
// (components/ColorPopover, owner 2026-12-29); lib/accent turns the pick into light / dark
// values that stay readable as text, applied at once.
import type { FocusEvent } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { ACCENT_PRESETS, accentSeed, isAccentPreset, type AccentPref } from "../../lib/accent";
import { ColorChoices, SWATCH, SWATCH_RING } from "../ColorChoices";
import { ColorPopover } from "../ColorPopover";
import { radioKeyTarget, useRowA11y } from "../../lib/formA11y";
import { settingsControlChanged } from "../../lib/settingsDrafts";

// Keyboard focus as an outline outside the selected ring (both can show at once).
const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-[5px] focus-visible:outline-accent";

export function AccentPicker({ value, onChange, label, onPoint }: { value: AccentPref; onChange(v: AccentPref): void; label?: string; /** The preset under the pointer / keyboard focus (null: none), for a live preview. */ onPoint?(v: AccentPref | null): void }) {
  const { t } = useI18n();
  const aria = useRowA11y(label);
  const custom = !isAccentPreset(value);
  const customSeed = custom ? accentSeed(value) : null;
  const count = ACCENT_PRESETS.length;
  // A custom colour (a shared swatch or one of the owner's own) leaves the radio group with its first preset focusable.
  const selected = custom ? 0 : ACCENT_PRESETS.findIndex((p) => p.id === value);
  const pickAt = (i: number, el: HTMLElement) => settingsControlChanged(el, onChange(ACCENT_PRESETS[i]!.id));
  // The presets: the first group of the shared swatch grid (same size and gaps as the range under them).
  const presets = (
    <>
      {ACCENT_PRESETS.map((p, i) => {
        const on = p.id === value;
        const name = t(`appearance.accent.${p.id}` as MessageKey);
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={name}
            title={name}
            tabIndex={i === selected ? 0 : -1}
            data-accent-choice={p.id}
            onClick={(e) => pickAt(i, e.currentTarget)}
            onMouseEnter={onPoint && (() => onPoint(p.id))}
            onFocus={onPoint && (() => onPoint(p.id))}
            onKeyDown={(e) => {
              const next = radioKeyTarget(e.key, i, count);
              if (next === null) return;
              e.preventDefault();
              (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
              pickAt(next, e.currentTarget);
            }}
            className={`press-solid ${SWATCH} border border-foreground/20 hover:brightness-110 ${on ? SWATCH_RING : ""} ${FOCUS}`}
            style={{ background: p.seed }}
          />
        );
      })}
    </>
  );
  const group = { role: "radiogroup", ...aria, "data-accent-picker": "", onMouseLeave: onPoint && (() => onPoint(null)), onBlur: onPoint && ((e: FocusEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onPoint(null); }) };
  return (
    <ColorPopover color={accentSeed(value)} label={label ?? t("appearance.accent")} state={custom ? undefined : t(`appearance.accent.${value}` as MessageKey)} data-accent-choices="">
      <ColorChoices value={customSeed} presets={presets} presetsGrid={group} fallback={ACCENT_PRESETS[0].seed} onPreview={onPoint && ((hex) => onPoint(hex as AccentPref | null))}
        onChange={(hex, el) => settingsControlChanged(el, onChange(hex as AccentPref))} />
    </ColorPopover>
  );
}
