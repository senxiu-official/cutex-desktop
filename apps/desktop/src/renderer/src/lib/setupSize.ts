export function formatDownload(bytes: number | null, locale: string): string | null {
  if (bytes === null) return null;
  const units = ["B", "KB", "MB", "GB"];
  const i = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1000))) : 0;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: i >= 2 ? 1 : 0 }).format(bytes / 1000 ** i)} ${units[i]}`;
}
