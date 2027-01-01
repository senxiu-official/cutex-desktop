import { useId, useState } from "react";
import { useI18n } from "../i18n";
import { displayWidth } from "../lib/badgeWidth";

/**
 * A soft display-width limit: keep the complete draft, including an IME's phonetic spelling. `counter="inline"`
 * (编辑信息, owner 2026-12-18): the count sits at the field's end (「2/4」), the rule itself is for the caller's ⓘ.
 */
export function BadgeTextInput({ value, onChange, maxWidth = 4, onCompositionChange, className, counter = "line", ...props }: {
  value: string; onChange(value: string): void; maxWidth?: number; onCompositionChange?(composing: boolean): void; counter?: "line" | "inline";
  className?: string; id?: string; "aria-label"?: string; placeholder?: string; disabled?: boolean; autoFocus?: boolean;
}) {
  const { t } = useI18n();
  const [composing, setComposing] = useState(false);
  const hintId = useId();
  const width = composing ? null : displayWidth(value);
  const invalid = !composing && (width! > maxWidth || /[\s\p{Cc}]/u.test(value));
  const input = <input {...props} value={value} className={counter === "inline" ? `${className ?? ""} pr-11` : className} aria-describedby={hintId} aria-invalid={invalid || undefined}
    onCompositionStart={() => { setComposing(true); onCompositionChange?.(true); }}
    onCompositionEnd={(event) => { onChange(event.currentTarget.value); setComposing(false); onCompositionChange?.(false); }}
    onChange={(event) => onChange(event.target.value)} />;
  if (counter === "inline") return <div className="min-w-0 flex-1">
    <div className="relative">
      {input}
      <span aria-hidden data-badge-count="" className={`pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-caption tabular-nums ${invalid ? "text-danger-text" : "text-subtle"}`}>{composing ? "…" : `${width}/${maxWidth}`}</span>
    </div>
    <p id={hintId} className="sr-only" aria-live="polite">{composing ? "…" : t("info.badgeWidth", { n: width!, max: maxWidth })}</p>
    {invalid && <p role="alert" className="mt-1 text-caption/[inherit] text-danger-text">{t("input.badgeInvalid")}</p>}
  </div>;
  return <div className="min-w-0 flex-1">
    {input}
    <p id={hintId} className={`mt-1 text-caption/[inherit] ${invalid ? "text-danger" : "text-subtle"}`} aria-live="polite">
      {composing ? "…" : t("info.badgeWidth", { n: width!, max: maxWidth })}
    </p>
    {invalid && <p role="alert" className="text-caption/[inherit] text-danger">{t("input.badgeInvalid")}</p>}
  </div>;
}
