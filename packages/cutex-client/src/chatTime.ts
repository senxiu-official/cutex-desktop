// Time labels between chat messages (owner 2026-12-09, personal assistant chat): a centred small time label only where
// more than five minutes passed since the previous message, worded by distance — today 「05:23」, yesterday
// 「昨天 05:23」, within a week 「周二 05:23」, older 「12月8日 05:23」, another year 「2025年12月8日 05:23」. Pure (no DOM,
// no clock of its own): the desktop and Waveline pass the time, now, locale and time zone.

/** More than this between two messages starts a new time label. */
export const CHAT_TIME_GAP_MS = 5 * 60_000;

/** A message (or a turn of messages) in time, epoch ms: when it started and, when known, when it ended. */
export interface ChatTimeSpan { at: number | null | undefined; end?: number | null }

/**
 * For each message, whether a time label goes before it: the first one with a known time, then each one that starts
 * more than `gapMs` after the previous one ended (or started, when its end is unknown). A message with no known time
 * gets no label and does not move the reference.
 */
export function chatTimeBreaks(spans: readonly ChatTimeSpan[], gapMs: number = CHAT_TIME_GAP_MS): boolean[] {
  let last: number | null = null;
  return spans.map(({ at, end }) => {
    if (at === null || at === undefined || !Number.isFinite(at)) return false;
    const show = last === null || at - last > gapMs;
    const until = end !== null && end !== undefined && Number.isFinite(end) ? Math.max(at, end) : at;
    last = Math.max(last ?? until, until);
    return show;
  });
}

export type ChatTimeDistance = "today" | "yesterday" | "week" | "date" | "year";

export interface ChatTimeOptions {
  /** BCP 47 locale (the owner's UI locale). */
  locale: string;
  /** IANA time zone; default the runtime's. */
  timeZone?: string;
  /** The word for yesterday in `locale` (「昨天」 / 「Yesterday」). */
  yesterday: string;
}

interface Ymd { y: number; m: number; d: number }

function ymd(at: number, timeZone: string | undefined): Ymd {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? NaN);
  return { y: n("year"), m: n("month"), d: n("day") };
}

/** Whole calendar days from `a` to `b` (both local dates in the time zone). */
const dayIndex = (v: Ymd) => Math.floor(Date.UTC(v.y, v.m - 1, v.d) / 86_400_000);

/** How far `at` is from `now`, by calendar days in the time zone. A time after now counts as today. */
export function chatTimeDistance(at: number, now: number, timeZone?: string): ChatTimeDistance {
  const a = ymd(at, timeZone), b = ymd(now, timeZone);
  const days = dayIndex(b) - dayIndex(a);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  return a.y === b.y ? "date" : "year";
}

/** The label: 「05:23」, 「昨天 05:23」, 「周二 05:23」, 「12月8日 05:23」, 「2025年12月8日 05:23」 (en: 「Tue 05:23」, 「Dec 8 05:23」…). */
export function chatTimeLabel(at: number, now: number, options: ChatTimeOptions): string {
  const { locale, timeZone } = options;
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  const distance = chatTimeDistance(at, now, timeZone);
  if (distance === "today") return time;
  if (distance === "yesterday") return `${options.yesterday} ${time}`;
  if (distance === "week") return `${new Intl.DateTimeFormat(locale, { timeZone, weekday: "short" }).format(at)} ${time}`;
  const date = new Intl.DateTimeFormat(locale, distance === "date" ? { timeZone, month: "short", day: "numeric" } : { timeZone, year: "numeric", month: "short", day: "numeric" }).format(at);
  return `${date} ${time}`;
}

/** The exact time for a tooltip: date and time with seconds, in the locale and time zone. */
export function chatTimeExact(at: number, options: Pick<ChatTimeOptions, "locale" | "timeZone">): string {
  return new Intl.DateTimeFormat(options.locale, { timeZone: options.timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(at);
}

/** A turn's working time split for words (「23 秒」, 「1 分 30 秒」, 「2 小时 5 分」): the caller translates the units. */
export function chatDurationParts(seconds: number): { h: number; m: number; s: number } {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h ? { h, m, s: 0 } : { h: 0, m, s };
}
