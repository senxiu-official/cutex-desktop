// The time on a bubble's header line (owner 2026-11-30 preview v3): the request bubble and the delegation bubble.
const pad = (n: number) => String(n).padStart(2, "0");

/** 「14:20」 today, 「11-29 14:20」 before (local time); null when unknown. */
export function bubbleTime(at: string | null | undefined, now: Date = new Date()): string | null {
  const ms = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === now.toDateString() ? clock : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
}
