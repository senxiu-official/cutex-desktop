// Turn / message time labels: relative while recent, clock time after (DESIGN §4.15).
import { useEffect, useRef, useState } from "react";
import type { AppLocale } from "../../../shared/locales";
import { subscribeTick } from "./ticker";

type Locale = AppLocale;

const LABELS: Record<Locale, { justNow: string; minAgo: (m: number) => string; yesterday: string }> = {
  "zh-Hant-TW": { justNow: "剛剛", minAgo: (m) => `${m} 分鐘前`, yesterday: "昨天" },
  "zh-Hant-HK": { justNow: "剛剛", minAgo: (m) => `${m} 分鐘前`, yesterday: "昨天" },
  "zh-Hant-MO": { justNow: "剛剛", minAgo: (m) => `${m} 分鐘前`, yesterday: "昨天" },
  "zh-CN": { justNow: "刚刚", minAgo: (m) => `${m} 分钟前`, yesterday: "昨天" },
  "zh-Hant-CN": { justNow: "剛剛", minAgo: (m) => `${m} 分鐘前`, yesterday: "昨天" },
  en: { justNow: "just now", minAgo: (m) => `${m} min ago`, yesterday: "Yesterday" },
  "en-AU": { justNow: "just now", minAgo: (m) => `${m} min ago`, yesterday: "Yesterday" },
  "ru-RU": { justNow: "только что", minAgo: (m) => `${m} мин. назад`, yesterday: "Вчера" },
  "fr-FR": { justNow: "à l’instant", minAgo: (m) => `il y a ${m} min`, yesterday: "Hier" },
  "es-ES": { justNow: "ahora mismo", minAgo: (m) => `hace ${m} min`, yesterday: "Ayer" },
  "pt-BR": { justNow: "agora mesmo", minAgo: (m) => `há ${m} min`, yesterday: "Ontem" },
  "it-IT": { justNow: "proprio ora", minAgo: (m) => `${m} min fa`, yesterday: "Ieri" },
  "de-DE": { justNow: "gerade eben", minAgo: (m) => `vor ${m} Min.`, yesterday: "Gestern" },
  "ja-JP": { justNow: "たった今", minAgo: (m) => `${m} 分前`, yesterday: "昨日" },
  "ko-KR": { justNow: "방금", minAgo: (m) => `${m}분 전`, yesterday: "어제" },
};

const pad = (n: number) => String(n).padStart(2, "0");

/** "刚刚" / "12 分钟前" under an hour, then "11:02", "昨天 18:40", "10-03 18:40", "2025-10-03". */
export function formatWhen(unixSeconds: number, now: number, locale: Locale): string {
  const ms = unixSeconds * 1000;
  const diff = Math.max(0, now - ms);
  const l = LABELS[locale];
  if (diff < 60_000) return l.justNow;
  if (diff < 3_600_000) return l.minAgo(Math.floor(diff / 60_000));
  const d = new Date(ms);
  const today = new Date(now);
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (ms >= dayStart) return clock;
  if (ms >= dayStart - 86_400_000) return `${l.yesterday} ${clock}`;
  if (d.getFullYear() === today.getFullYear()) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A time to come (a deadline): "06:11" today, "11-07 06:11" this year, else "2027-01-02 06:11". */
export function formatAt(unixSeconds: number, now: number): string {
  const d = new Date(unixSeconds * 1000);
  const today = new Date(now);
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === today.toDateString()) return clock;
  if (d.getFullYear() === today.getFullYear()) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
}

/** Full local timestamp for tooltips: "2026-10-06 11:02:15". */
export function formatAbsolute(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Now (ms), re-rendering every second while `active` (live durations). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    return subscribeTick(1000, setNow);
  }, [active]);
  return now;
}

/** Shared clock for relative labels; ticks every 30 s. */
let clockNow = Date.now();
const subscribers = new Set<(n: number) => void>();
setInterval(() => {
  clockNow = Date.now();
  for (const s of subscribers) s(clockNow);
}, 30_000);

/**
 * `formatWhen(unixSeconds, clock, locale)` on the shared clock, re-rendering only when that text changes. A long
 * history shows one per turn: with `useClock` every turn re-rendered on each tick even when its "11-07 06:11"
 * stayed the same (perf 2026-12-01: 400 turns, a ~40 ms task every 30 s).
 */
export function useWhen(unixSeconds: number, locale: Locale): string {
  const [now, setNow] = useState(clockNow);
  const latest = useRef({ unixSeconds, locale, text: "" });
  const text = formatWhen(unixSeconds, now, locale);
  latest.current = { unixSeconds, locale, text };
  useEffect(() => {
    const tick = (n: number) => {
      const { unixSeconds: at, locale: l, text: shown } = latest.current;
      if (formatWhen(at, n, l) !== shown) setNow(n);
    };
    tick(clockNow);
    subscribers.add(tick);
    return () => {
      subscribers.delete(tick);
    };
  }, []);
  return text;
}

export function useClock(active = true): number {
  const [now, setNow] = useState(clockNow);
  useEffect(() => {
    if (!active) return;
    setNow(clockNow);
    subscribers.add(setNow);
    return () => {
      subscribers.delete(setNow);
    };
  }, [active]);
  return now;
}
