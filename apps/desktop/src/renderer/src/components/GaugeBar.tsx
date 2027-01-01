// One quota bar used everywhere a percentage quota is shown (composer popover, profile page,
// Settings → 用量): used vs limit, colour shifting to warn / danger near the limit. With its gauge (owner 2026-12-12,
// every window bar): the even-pace triangle above, and short ticks under it, one per unit of the window (5h: 6 ticks,
// 5 segments; 7d / week: 8 ticks, 7 segments; lib/quota quotaWindowSegments) — none for a balance or an unknown length.
import { useI18n } from "../i18n";
import { useClock } from "../lib/time";
import { fillColor, formatBalance, gaugeLabel, quotaEvenPaceRemaining, quotaWindowSegments, resetsIn, usedRatio, type QuotaGauge, type QuotaView } from "../lib/quota";

/** `view="remaining"`: the bar fills with what is left and warms as it runs out (lib/quota fillColor). */
export function GaugeBar({ ratio, className = "h-1.5 w-full", view = "used", gauge, color, quiet = false }: { ratio: number; className?: string; view?: QuotaView; gauge?: QuotaGauge;
  /** The fill's colour when the caller knows more than the level (lib/quotaForecast quotaBarColor: the forecast's
   *  tone); default fillColor. */
  color?: string;
  /** The quota popover's row (owner 2026-12-18, direction A): the ticks a little stronger (readable in dark). The fill
   *  keeps its colour (owner 2026-12-21: the neutral grey bar is gone); the triangle and the ticks stay (2026-12-12). */
  quiet?: boolean }) {
  const r = Math.min(1, Math.max(0, ratio));
  const fill = color ?? fillColor(r, view);
  return (
    <div className={`${className} relative rounded-full bg-surface-2`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r * 100)}>
      <div className="h-full rounded-full" data-gauge-fill="" style={{ width: `${r * 100}%`, background: fill }} />
      {gauge && <EvenPaceMarker gauge={gauge} view={view} />}
      {gauge && <WindowTicks gauge={gauge} quiet={quiet} />}
    </div>
  );
}

/**
 * An overlay: its tip meets the track; its four pixels fit in the existing row padding. Where an even pace would have
 * the bar now: what is left (view "remaining"), or what is used (view "used").
 */
function EvenPaceMarker({ gauge, view }: { gauge: QuotaGauge; view: QuotaView }) {
  const { t } = useI18n();
  const now = useClock();
  const left = quotaEvenPaceRemaining(gauge, now);
  if (left === null) return null;
  const pace = view === "used" ? 1 - left : left;
  const title = t(view === "used" ? "quota.evenPaceUsed" : "quota.evenPace", { percent: Math.round(pace * 100) });
  return <span data-quota-even-pace className="absolute -top-1 h-1 w-1.5 -translate-x-1/2 text-muted" style={{ left: `${pace * 100}%` }} title={title}>
    <svg className="block" width="6" height="4" viewBox="0 0 6 4" aria-hidden><path d="M0 0h6L3 4z" fill="currentColor" /></svg>
  </span>;
}

/**
 * Short ticks under the track, both ends included (5h: 6, 7d: 8), quiet so the bar and the triangle stay the thing to
 * read. Each sits inside the track's width (the ends flush with its edges). Decoration only: the meter says the value.
 */
function WindowTicks({ gauge, quiet }: { gauge: QuotaGauge; quiet?: boolean }) {
  const segments = gauge.kind === "window" ? quotaWindowSegments(gauge.windowLabel) : null;
  if (segments === null) return null;
  return (
    <span aria-hidden data-quota-ticks={segments} className="pointer-events-none absolute inset-x-0 top-full mt-px block h-[3px]">
      {Array.from({ length: segments + 1 }, (_, i) => {
        const at = (i / segments) * 100;
        return <span key={i} data-quota-tick="" className={`absolute top-0 h-full w-px bg-subtle ${quiet ? "opacity-70" : "opacity-45"}`} style={{ left: `${at}%`, transform: `translateX(-${at}%)` }} />;
      })}
    </span>
  );
}

/** Compact gauge: "GLM 5h · 已用 38% · 2h 18m" with a small bar underneath (balances: text only). */
export function GaugeChip({ gauge: g }: { gauge: QuotaGauge }) {
  const { t } = useI18n();
  const ratio = usedRatio(g);
  return (
    <span className={`inline-flex min-w-28 flex-col gap-1 tabular-nums ${g.stale ? "opacity-60" : ""}`} title={g.error ?? undefined}>
      <span className="text-xs text-muted">
        {gaugeLabel(g)}
        {" · "}
        {g.kind === "balance" ? formatBalance(g.balance) : ratio === null ? "—" : t("composer.quota.used", { percent: Math.round(ratio * 100) })}
        {g.resetAt ? ` · ${resetsIn(g.resetAt)}` : ""}
        {g.error ? <span className="text-danger"> !</span> : null}
      </span>
      {g.kind !== "balance" && ratio !== null && <GaugeBar ratio={ratio} gauge={g} className="h-1 w-full" />}
    </span>
  );
}
