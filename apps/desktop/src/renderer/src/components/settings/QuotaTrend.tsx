// Settings → Profiles → 额度 → 额度变化 (owner 2026-12-10): the profile's quota over the last 30 (or 7) days from
// cutex's 15-minute snapshots (lib/quotaTrend). Read once when shown (no polling); hosts without `usage-ledger`
// show nothing. Percent windows share one axis with faint reset marks; each balance has its own chart.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { USAGE_LEDGER_FEATURE } from "../../../../shared/quotaAttribution";
import { useI18n } from "../../i18n";
import { useOwnerWindow } from "../../lib/ownerContext";
import { useQuotaTrendHistory } from "../../lib/quotaForecast";
import { balanceScale, buildQuotaTrend, nearestPoint, TREND_RANGES, type BalanceSeries, type TrendRange, type TrendSeries } from "../../lib/quotaTrend";
import { useTargetFeatures, useTargetHostId, useTargetQuotas } from "../../lib/targetHost";
import { Segmented, SettingRow } from "./Form";

/** Theme colours, in the order of the gauges. */
const COLORS = ["var(--accent)", "var(--warn)", "var(--ok)", "var(--attention)", "var(--fg-muted)"];
const DAY = 86400;
/** Always read 30 days; 7 is the same answer cut shorter. */
const READ_DAYS = 30;

function useWidth() {
  const win = useOwnerWindow();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new win.ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, [win]);
  return [ref, width] as const;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const dayLabel = (ts: number) => { const d = new Date(ts * 1000); return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const timeLabel = (ts: number) => { const d = new Date(ts * 1000); return `${dayLabel(ts)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

export function QuotaTrend({ profile }: { profile: string }) {
  const enabled = useTargetFeatures().has(USAGE_LEDGER_FEATURE);
  return enabled ? <Trend profile={profile} /> : null;
}

function Trend({ profile }: { profile: string }) {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const gauges = useTargetQuotas()[profile];
  const [range, setRange] = useState<TrendRange>(30);
  const snapshots = useQuotaTrendHistory(hostId, profile, READ_DAYS, true);
  // The range ends now; minutes are enough (the chart does not move while open).
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const from = now - range * DAY;
  const trend = useMemo(() => (snapshots ? buildQuotaTrend(snapshots, gauges ?? [], from) : null), [snapshots, gauges, from]);
  const empty = trend && !trend.percent.length && !trend.balances.length;
  return (
    <>
      <SettingRow agents="none" source="host" label={t("quotaTrend.title")} info={t("quotaTrend.info")} hint={t("quotaTrend.hint")}>
        <Segmented value={String(range) as `${TrendRange}`} options={TREND_RANGES.map((d) => ({ value: String(d) as `${TrendRange}`, label: t("quotaTrend.days", { n: d }) }))} onChange={(v) => setRange(Number(v) as TrendRange)} label={t("quotaTrend.title")} />
      </SettingRow>
      <div className="px-4 pb-3" data-testid="quota-trend">
        {snapshots === undefined && <p className="py-6 text-center text-xs text-subtle">{t("quotaTrend.loading")}</p>}
        {snapshots === null && <p className="py-6 text-center text-xs text-subtle">{t("quotaTrend.unavailable")}</p>}
        {empty && <p className="py-6 text-center text-xs text-subtle">{t("quotaTrend.empty", { n: range })}</p>}
        {trend && trend.percent.length > 0 && <Chart kind="percent" series={trend.percent} resets={trend.resets} from={from} to={now} range={range} />}
        {trend?.balances.map((b) => <Chart key={b.gaugeId} kind="balance" series={[b]} resets={[]} from={from} to={now} range={range} />)}
      </div>
    </>
  );
}

function Chart({ kind, series, resets, from, to, range }: { kind: "percent" | "balance"; series: TrendSeries[]; resets: number[]; from: number; to: number; range: TrendRange }) {
  const { t } = useI18n();
  const [wrap, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const balance = kind === "balance" ? (series[0] as BalanceSeries) : null;
  const H = kind === "percent" ? 180 : 120;
  const pad = { l: balance ? 58 : 38, r: 10, t: 8, b: 20 };
  const iw = Math.max(1, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const values = series.flatMap((s) => s.segments.flat().map((p) => p[1]));
  const scale = balance ? balanceScale(Math.min(...values), Math.max(...values)) : { min: 0, max: 100, step: 25 };
  const fmt = (v: number) => (balance ? `${balance.prefix}${v.toLocaleString(undefined, { minimumFractionDigits: balance.decimals, maximumFractionDigits: balance.decimals })}${balance.suffix}` : `${Math.round(v)}%`);
  const axisFmt = (v: number) => (balance ? `${balance.prefix}${Math.abs(v) >= 10_000 ? `${Math.round(v / 1000)}k` : v.toLocaleString()}` : `${v}%`);
  const x = (ts: number) => pad.l + ((ts - from) / (to - from)) * iw;
  const y = (v: number) => pad.t + ih - ((v - scale.min) / (scale.max - scale.min)) * ih;
  const ticks: number[] = [];
  for (let v = scale.min; v <= scale.max + 1e-9; v += scale.step) ticks.push(v);
  // Day marks at local midnight: every day for 7 days, every 5 for 30.
  const every = range === 7 ? 1 : 5;
  const days: number[] = [];
  const first = new Date(from * 1000);
  first.setHours(24, 0, 0, 0);
  for (let d = first.getTime() / 1000, i = 0; d < to; d += DAY, i++) if (i % every === 0) days.push(d);
  const color = (i: number) => (balance ? COLORS[0]! : COLORS[i % COLORS.length]!);
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rel = (e.clientX - e.currentTarget.getBoundingClientRect().left - pad.l) / iw;
    setHover(rel < 0 || rel > 1 ? null : from + rel * (to - from));
  };
  const rows = hover === null ? [] : series.map((s, i) => ({ s, i, p: nearestPoint(s, hover) }));
  const at = rows.find((r) => r.p)?.p?.[0] ?? hover;
  const label = (s: TrendSeries) => (s.rawKind ? `${s.name} (${s.rawKind})` : s.name);
  return (
    <div className={kind === "balance" ? "mt-3" : ""}>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        {series.map((s, i) => (
          <span key={s.gaugeId} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: color(i) }} />
            {label(s)}
          </span>
        ))}
        {kind === "percent" && resets.length > 0 && (
          <span className="flex items-center gap-1.5 text-subtle">
            <span className="inline-block h-3 border-l border-dashed border-current opacity-60" />
            {t("quotaTrend.reset")}
          </span>
        )}
      </div>
      <div ref={wrap} className="relative" style={{ height: H }} onMouseLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={H} onMouseMove={onMove} className="block select-none" role="img" aria-label={series.map(label).join(", ")}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeDasharray={v === scale.min ? undefined : "3 4"} />
                <text x={pad.l - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="var(--fg-subtle)">{axisFmt(v)}</text>
              </g>
            ))}
            {days.map((d) => (
              <text key={d} x={x(d)} y={H - 5} textAnchor="middle" fontSize={10} fill="var(--fg-subtle)">{dayLabel(d)}</text>
            ))}
            {resets.map((r) => (
              <line key={r} x1={x(r)} x2={x(r)} y1={pad.t} y2={pad.t + ih} stroke="var(--fg-subtle)" strokeOpacity={0.3} strokeDasharray="2 3" />
            ))}
            {/* Short windows (5h) first, thin: a month of their resets is a dense band under the weekly lines. */}
            {series.map((s, i) => ({ s, i })).sort((a, b) => Number(!!b.s.short) - Number(!!a.s.short)).map(({ s, i }) => (
              <g key={s.gaugeId} opacity={s.short ? 0.75 : 1}>
                {s.segments.map((seg, j) =>
                  seg.length === 1 ? (
                    <circle key={j} cx={x(seg[0]![0])} cy={y(seg[0]![1])} r={1.8} fill={color(i)} />
                  ) : (
                    <path key={j} d={seg.map((p, k) => `${k ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ")} fill="none" stroke={color(i)} strokeWidth={s.short ? 1 : 1.8} strokeLinejoin="round" strokeLinecap="round" />
                  ),
                )}
              </g>
            ))}
            {hover !== null && at !== null && (
              <g pointerEvents="none">
                <line x1={x(at)} x2={x(at)} y1={pad.t} y2={pad.t + ih} stroke="var(--fg-subtle)" strokeOpacity={0.5} />
                {rows.map((r) => r.p && <circle key={r.s.gaugeId} cx={x(r.p[0])} cy={y(r.p[1])} r={3.2} fill="var(--surface)" stroke={color(r.i)} strokeWidth={2} />)}
              </g>
            )}
          </svg>
        )}
        {hover !== null && at !== null && (
          <div className="float pointer-events-none absolute top-1 z-10 min-w-56 whitespace-nowrap px-2.5 py-1.5 text-xs" style={x(at) > width / 2 ? { right: width - x(at) + 10 } : { left: x(at) + 10 }} data-testid="quota-trend-tip">
            <div className="mb-1 font-medium tabular-nums">{timeLabel(at)}</div>
            {rows.map((r) => {
              const reset = r.p ? r.s.resets.get(r.p[0]) : null;
              return (
                <div key={r.s.gaugeId} className="flex items-baseline gap-2">
                  <span className="inline-block h-0.5 w-2.5 shrink-0 self-center rounded-full" style={{ background: color(r.i) }} />
                  <span className="text-muted">{label(r.s)}</span>
                  <span className="ml-auto pl-3 tabular-nums">{r.p ? fmt(r.p[1]) : t("quotaTrend.noReading")}</span>
                  {kind === "percent" && <span className="min-w-28 pl-2 text-right text-subtle tabular-nums">{reset ? t("quotaTrend.resetAt", { at: timeLabel(reset) }) : ""}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

