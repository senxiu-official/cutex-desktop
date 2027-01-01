// The renderer's error-log messages (shell op logError → main/errorLog). Its own file so tests reach it without the
// main entry.

/** A renderer log message, at most 2000 characters. A reported record (JSON) that is longer stays valid JSON: its
 *  head as a string with the full length, never a cut-off object (review 2026-12-28 R2). */
export function rendererLogMessage(message: unknown, kind: unknown, limit = 2000): string {
  const raw = String(message ?? "");
  if (raw.length <= limit) return raw;
  if (kind !== "reported") return raw.slice(0, limit);
  // Escaping (quotes, backslashes) lengthens the head: shorten it until the whole message fits.
  let keep = limit - 120;
  let out = JSON.stringify({ source: "truncated", length: raw.length, head: raw.slice(0, keep) });
  while (out.length > limit && keep > 0) {
    keep = Math.max(0, keep - Math.max(16, out.length - limit));
    out = JSON.stringify({ source: "truncated", length: raw.length, head: raw.slice(0, keep) });
  }
  return out;
}
