// 峰谷时段 (owner 2026-12-11): whether the agent's provider prices lower right now (DeepSeek's off-peak hours), from cutex
// `usage-price-periods`. One read per host / profile / model, shared by every header showing it; read again when the
// period ends (its `until`) or after REREAD_MS. Nothing on hosts without the capability. Non-component file.
import { useEffect, useState, useSyncExternalStore } from "react";
import { PRICE_PERIODS_FEATURE, type PricePeriod, type PricePeriods } from "../../../shared/pricePeriods";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { api, apiFor } from "../bridge";
import { featuresOf, useApp } from "../store";

/** Read again at least this often (a period can change by a holiday the host learns of later). */
const REREAD_MS = 15 * 60_000;

type Entry = { at: number; value: PricePeriod | null; loading: boolean };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

const ms = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** The period that applies: the first provider cutex returns for this profile / model, if it says when it ends. */
export function periodOf(r: PricePeriods | null | undefined): PricePeriod | null {
  const p = r?.providers?.[0];
  return p && (p.period === "offpeak" || p.period === "standard") ? p : null;
}

/** The period still holds at `now` (its `until` not passed). */
export const periodCurrent = (p: PricePeriod, now: number): boolean => {
  const until = ms(p.until);
  return until === null || until > now;
};

/** When the next off-peak period starts for a standard period: `nextOffpeakAt`, else the period's own end. */
export const nextOffpeakOf = (p: PricePeriod): string | null => (p.period === "standard" ? (p.nextOffpeakAt ?? p.until ?? null) : null);

function load(key: string, hostId: string, focus: string, profile: string | null, model: string | null): void {
  const prev = entries.get(key);
  const now = Date.now();
  if (prev && (prev.loading || (now - prev.at < REREAD_MS && (!prev.value || periodCurrent(prev.value, now))))) return;
  entries.set(key, { at: prev?.at ?? 0, value: prev?.value ?? null, loading: true });
  (hostId === focus ? api : apiFor(hostId))
    .usagePricePeriods({ profile, model })
    .then(
      (r) => entries.set(key, { at: Date.now(), value: periodOf(r), loading: false }),
      () => entries.set(key, { at: Date.now(), value: null, loading: false }),
    )
    .finally(emit);
}

/** The price period of an agent's profile / model now; null: none (no capability, no such pricing, or not read yet). */
export function usePricePeriod(hostId: string | null, profile: string | null, model: string | null): PricePeriod | null {
  const focus = useApp((s) => s.hosts?.active ?? LOCAL_HOST_ID);
  const on = useApp((s) => (hostId ? featuresOf(s, hostId).has(PRICE_PERIODS_FEATURE) : false)) && !!hostId && !!(profile || model);
  const key = on ? `${hostId}|${profile ?? ""}|${model ?? ""}` : "";
  // Re-renders when the period ends, so an ended period is read again (and never shown past its end).
  const [tick, setTick] = useState(0);
  const value = useSyncExternalStore(subscribe, () => (key ? entries.get(key)?.value ?? null : null));
  useEffect(() => {
    if (on) load(key, hostId!, focus, profile, model);
  }, [on, key, hostId, focus, profile, model, tick]);
  const until = value ? ms(value.until) : null;
  useEffect(() => {
    if (until === null) return;
    // setTimeout holds at most ~24.8 days; a period ending later is read again by REREAD_MS on the next render anyway.
    const wait = Math.min(Math.max(0, until - Date.now()) + 1000, 2 ** 31 - 1);
    const timer = setTimeout(() => setTick((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [until]);
  return on && value && periodCurrent(value, Date.now()) ? value : null;
}

export function resetPricePeriodsForTests(): void {
  entries.clear();
}

type PeriodKey = "pane.spend.offpeak" | "pane.spend.offpeakNoDiscount" | "pane.spend.discount" | "pane.spend.nextOffpeak";

/** "16:30" in local time; "12-12 09:00" when it is not today. */
export function periodTime(iso: string, now: Date): string | null {
  const t = ms(iso);
  if (t === null) return null;
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? hm : `${p(d.getMonth() + 1)}-${p(d.getDate())} ${hm}`;
}

/**
 * The tip line: 「低价时段（5 折）至 16:30」 or 「下一个低价时段 18:00 开始」 (local time); null when cutex gave no time.
 * `zhDiscount`: Chinese words the multiplier as 折 (0.5 → 5), other languages as % off (0.5 → 50).
 */
export function periodNote(p: PricePeriod, t: (key: PeriodKey, params?: Record<string, string>) => string, zhDiscount: boolean, now = new Date()): string | null {
  if (p.period === "offpeak") {
    const time = p.until ? periodTime(p.until, now) : null;
    if (!time) return null;
    const d = typeof p.discount === "number" && p.discount > 0 && p.discount < 1 ? p.discount : null;
    if (d === null) return t("pane.spend.offpeakNoDiscount", { time });
    const n = zhDiscount ? String(Math.round(d * 100) / 10) : String(Math.round((1 - d) * 100));
    return t("pane.spend.offpeak", { discount: t("pane.spend.discount", { n }), time });
  }
  const next = nextOffpeakOf(p);
  const time = next ? periodTime(next, now) : null;
  return time ? t("pane.spend.nextOffpeak", { time }) : null;
}
