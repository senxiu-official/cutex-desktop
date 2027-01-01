// Big counts in a narrow place (the 改动 chip and tab, owner 2026-12-03): exact below 10 000, then the locale's
// compact form — 「14.8万」 / 「148K」 — with the exact number left for the hover.
const formats = new Map<string, Intl.NumberFormat>();

export function compactCount(n: number, locale: string): string {
  if (Math.abs(n) < 10_000) return n.toLocaleString(locale);
  let format = formats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
    formats.set(locale, format);
  }
  return format.format(n);
}
