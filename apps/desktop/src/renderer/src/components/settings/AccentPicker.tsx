// 外观 → 强调色 (owner 2026-11-25): eight preset dots (one radio group), then the shared colour range and a custom colour
// (components/ColorChoices, as every other colour picker; owner 2026-12-03); lib/accent turns the pick into light / dark
// values that stay readable as text, applied at once.
import { useI18n, type MessageKey } from "../../i18n";
import { ACCENT_PRESETS, accentSeed, isAccentPreset, type AccentPref } from "../../lib/accent";
import { ColorChoices } from "../ColorChoices";
import { radioKeyTarget, useRowA11y } from "../../lib/formA11y";
import { settingsControlChanged } from "../../lib/settingsDrafts";

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

export function AccentPicker({ value, onChange, label, onPoint }: { value: AccentPref; onChange(v: AccentPref): void; label?: string; /** The preset under the pointer / keyboard focus (null: none), for a live preview. */ onPoint?(v: AccentPref | null): void }) {
  const { t } = useI18n();
  const aria = useRowA11y(label);
  const custom = !isAccentPreset(value);
  const customSeed = custom ? accentSeed(value) : null;
  const count = ACCENT_PRESETS.length;
  // A custom colour (a shared swatch or one of the owner's own) leaves the radio group with its first preset focusable.
  const selected = custom ? 0 : ACCENT_PRESETS.findIndex((p) => p.id === value);
  const pickAt = (i: number, el: HTMLElement) => settingsControlChanged(el, onChange(ACCENT_PRESETS[i]!.id));
  const presets = (
    <div role="radiogroup" {...aria} data-accent-picker="" className="relative flex flex-wrap items-center gap-1.5" onMouseLeave={onPoint && (() => onPoint(null))} onBlur={onPoint && ((e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onPoint(null); })}>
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
            className={`press-solid relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${RING}`}
          >
            <span aria-hidden className={`h-[18px] w-[18px] rounded-full ${on ? "ring-2 ring-foreground/70 ring-offset-2 ring-offset-surface" : "ring-1 ring-black/10"}`} style={{ background: p.seed }} />
          </button>
        );
      })}
    </div>
  );
  return (
    <div data-accent-choices="" className="flex justify-end">
      <ColorChoices value={customSeed} leading={presets} fallback={ACCENT_PRESETS[0].seed} onPreview={onPoint && ((hex) => onPoint(hex as AccentPref | null))}
        onChange={(hex, el) => settingsControlChanged(el, onChange(hex as AccentPref))} />
    </div>
  );
}
