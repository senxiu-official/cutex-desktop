// Short relative times for the services list (owner 2026-12-03: the table needed a horizontal scrollbar; full dates made
// 空闲后休眠 / 最近访问 wide): 「3 小时前」 / 「2 天后」, the absolute time in the tooltip.
const formats = new Map<string, Intl.RelativeTimeFormat>();

/** `iso` relative to `now` (past or future), short; "" when unreadable. */
export function relativeAt(iso: string | null | undefined, now: number, locale: string): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return "";
  let format = formats.get(locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    formats.set(locale, format);
  }
  const seconds = (ms - now) / 1000;
  const abs = Math.abs(seconds);
  const [unit, span] = abs >= 86400 ? (["day", 86400] as const) : abs >= 3600 ? (["hour", 3600] as const) : abs >= 60 ? (["minute", 60] as const) : (["second", 1] as const);
  return format.format(Math.trunc(seconds / span), unit);
}

/** The tooltip: the absolute local time. */
export function absoluteAt(iso: string | null | undefined): string | undefined {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toLocaleString() : undefined;
}
