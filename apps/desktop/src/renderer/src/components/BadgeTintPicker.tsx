import { useRef, type KeyboardEvent } from "react";
import { useI18n } from "../i18n";
import { BADGE_TINTS, badgeColor, type BadgeTint } from "../lib/sessionBadge";
import { projectColor } from "../lib/sidebar";
import { ColorChoices, SWATCH, SWATCH_GRID, SWATCH_RING } from "./ColorChoices";

/** A badge's colour. `hex` (the host has `agent-badge-tint-hex`, r318): the shared colour picker, lowercase `#rrggbb`;
 *  a named tint shows as its colour. Otherwise cutex takes the five names only, offered as one radio group. */
export function BadgeTintPicker({ value, onChange, hex = false, className = "" }: { value: BadgeTint; onChange(tint: BadgeTint): void; hex?: boolean; className?: string }) {
  const { t } = useI18n();
  const group = useRef<HTMLDivElement>(null);
  if (hex) {
    return (
      <div role="group" aria-label={t("info.badgeTint")} data-badge-tint-hex="" className={className}>
        <ColorChoices value={projectColor(badgeColor(value))} onChange={(c) => onChange(c as BadgeTint)} />
      </div>
    );
  }
  const at = (BADGE_TINTS as readonly string[]).indexOf(value);
  const move = (e: KeyboardEvent, step: number) => {
    e.preventDefault();
    const next = BADGE_TINTS[(Math.max(at, step > 0 ? -1 : 0) + step + BADGE_TINTS.length) % BADGE_TINTS.length]!;
    onChange(next);
    group.current?.querySelector<HTMLElement>(`[data-tint="${next}"]`)?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={t("info.badgeTint")} className={`${SWATCH_GRID} ${className}`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") move(e, 1);
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(e, -1);
      }}>
      {BADGE_TINTS.map((tint, i) => {
        const name = t(`info.badgeTint.${tint}`);
        const on = tint === value;
        return (
          // A hex tint (set where the host took it) checks none; the first stays reachable by Tab.
          <button key={tint} type="button" role="radio" aria-checked={on} aria-label={name} data-tip={name} data-tint={tint} tabIndex={on || (at < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(tint)}
            // The shared swatch (components/ColorChoices): one size, the selected ring outside it.
            className={`${SWATCH} border border-foreground/20 outline-none focus-visible:outline-2 focus-visible:outline-offset-[5px] focus-visible:outline-accent ${on ? SWATCH_RING : ""}`}
            style={{ background: projectColor(badgeColor(tint)) }} />
        );
      })}
    </div>
  );
}
