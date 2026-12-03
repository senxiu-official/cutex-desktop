// A token count for tiles, rows and summaries: 1,234 / 12.3k / 4.5M / 1.2B. Owner 2026-12-02: token amounts read k / M in
// every language — Intl's compact notation wrote 「1.2万」 in Chinese. Counts of other things (turns, files) are not tokens.
export function formatTokenCount(n: number, locale?: string): string {
  const one = (v: number) => `${+v.toFixed(1)}`;
  if (n >= 1e9) return `${one(n / 1e9)}B`;
  if (n >= 1e6) return `${one(n / 1e6)}M`;
  if (n >= 1e4) return `${one(n / 1e3)}k`;
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
  } catch {
    return String(Math.round(n));
  }
}
