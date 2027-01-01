// A cross-host agent reference as tool text writes it (owner 2026-12-05: `remote-reviewer@secondary` read as one bold
// name): the name and the host, so the row shows the name and a muted `@host` mark (components/Parties WhoHost).

/** `name@host` → its parts; anything else (a plain name, an e-mail-like string with spaces) → null. */
export function splitHostName(name: string | null | undefined): { name: string; host: string } | null {
  const m = name ? /^([^@\s]+)@([A-Za-z0-9][A-Za-z0-9._-]{0,63})$/.exec(name.trim()) : null;
  return m ? { name: m[1]!, host: m[2]! } : null;
}
