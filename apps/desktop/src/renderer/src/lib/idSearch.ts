// Finding a project or an agent by its ID (owner 2026-12-06): a renamed project keeps its ID (cutex-desktop-side shown
// as 「cutex-waveline」) and agents name projects and each other by ID, so the sidebar search matches IDs too.
// Ctrl+K already lists both IDs among an item's terms (modules/quick-switch/items).

/** A project ID typed whole or in part (`q` lower-cased and trimmed): IDs are slugs like `cutex-desktop-side`. */
export function projectIdMatches(id: string, q: string): boolean {
  return q.length >= 2 && id.toLowerCase().includes(q);
}

/**
 * An agent ID (`cutex.<uuid>`) typed whole, or as agents quote it: its end (「cutex.…340097」, 「…340097」, six
 * characters or more) or a long enough start. A short start (「cutex.」) would match every agent.
 */
export function agentIdMatches(id: string, q: string): boolean {
  const s = id.toLowerCase();
  if (!q) return false;
  if (s === q) return true;
  const tail = q.replace(/^(cutex\.)?(…|\.\.\.)/, "");
  if (tail !== q && tail.length >= 6) return s.endsWith(tail);
  return (q.length >= 6 && s.endsWith(q)) || (q.length >= 12 && s.startsWith(q));
}
