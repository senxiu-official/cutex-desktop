// Service view cache, main side (owner 2026-11-18: switching agent A → B → A reloaded a service page and lost its place).
// The renderer keeps the most recent service pages mounted across conversations (modules/browser/viewCache.ts); when it
// lets one go it first asks main to remember where the page was (rememberView), and on that tab's next load to put it back
// (restoreView). Main reads and sets only the top-level scroll position, with fixed scripts in an isolated world (never
// page or agent code, no new admission); the address stays the tab's own (main's display URL, never a ticket).
import { freemem, totalmem } from "node:os";

/** Isolated world of the fixed view scripts (apart from pause-media 1006 and owner-navigation 1012). */
export const VIEW_WORLD = 1013;
const MAX_MEMOS = 32;
const MAX_SCROLL = 10_000_000;

export interface ViewMemo { display: string; x: number; y: number }

const clampScroll = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(MAX_SCROLL, Math.max(0, Math.round(v))) : 0);

/** The read script's answer as a position (null: not one). */
export function readScroll(answer: unknown): { x: number; y: number } | null {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return null;
  const a = answer as { x?: unknown; y?: unknown };
  if (typeof a.x !== "number" || typeof a.y !== "number") return null;
  return { x: clampScroll(a.x), y: clampScroll(a.y) };
}

// A hidden card's page sits in a 1×1 box, where its text wraps again and the scroll position means another place
// (2026-12-06, isolated app: a tab left at 2400 read 5060 while hidden and came back there after a reload). So each
// document keeps its last position from while it was laid out at its real size, and a read in the small box answers that.
const VIEW_LAID_OUT = "innerWidth >= 80 && innerHeight >= 80";
/** Installed once per document (dom-ready): the last laid-out position, on every scroll. */
export const VIEW_TRACK_SCRIPT = `(() => { if (self.__cutexViewTrack) return; self.__cutexViewTrack = true;
  const keep = () => { if (${VIEW_LAID_OUT}) self.__cutexView = { x: scrollX, y: scrollY }; };
  addEventListener("scroll", keep, { passive: true }); keep(); })()`;
/** The position now when laid out, else the last laid-out one (null: none known; an earlier memo stays). */
export const VIEW_READ_SCRIPT = `(() => (${VIEW_LAID_OUT}) ? { x: scrollX, y: scrollY } : (self.__cutexView ?? null))()`;

/** Scrolls to (x, y) once the document is tall enough (or after ~3 s); answers the position reached. */
export function viewRestoreScript(x: number, y: number): string {
  const tx = clampScroll(x), ty = clampScroll(y);
  return `(async () => { for (let i = 0; i < 15; i++) { const h = document.documentElement ? document.documentElement.scrollHeight : 0;
    if (h >= ${ty} + innerHeight / 2 || i === 14) { scrollTo(${tx}, ${ty}); return scrollY; } await new Promise((r) => setTimeout(r, 200)); } return scrollY; })()`;
}

/** Remembered positions per host + tab (bounded; the oldest goes first). In memory, this app run only. */
export class ViewMemos {
  private memos = new Map<string, ViewMemo>();
  private key(hostId: string, tabKey: string): string { return `${hostId}\u0000${tabKey}`; }
  set(hostId: string, tabKey: string, memo: ViewMemo): void {
    const key = this.key(hostId, tabKey);
    this.memos.delete(key);
    this.memos.set(key, memo);
    while (this.memos.size > MAX_MEMOS) this.memos.delete(this.memos.keys().next().value!);
  }
  /** The memo for this tab when it still shows the same address (taken: one restore per memo). */
  take(hostId: string, tabKey: string, display: string): ViewMemo | null {
    const key = this.key(hostId, tabKey), memo = this.memos.get(key);
    if (!memo) return null;
    this.memos.delete(key);
    return memo.display === display ? memo : null;
  }
  forget(hostId: string, tabKey?: string): void {
    for (const key of [...this.memos.keys()]) if (key === this.key(hostId, tabKey ?? "") || (tabKey === undefined && key.startsWith(`${hostId}\u0000`))) this.memos.delete(key);
  }
}

/** The machine is short of memory: free memory under 1 GiB or under 8% of all. */
export function memoryPressure(free = freemem(), total = totalmem()): boolean {
  return free < 1024 ** 3 || free < total * 0.08;
}

// ── One memory sampler for 后台页面保留 (owner 2026-12-06, renderer lib/keepAlivePolicy) ───────────────────────────
// Main reads the machine's free memory and every process's private memory once a minute (and when asked after a
// change), never per page. Pressure has hysteresis: two low readings in a row turn it on (free under 1 GiB or under 8 %),
// a severe one (free under 512 MiB) at once; three good readings in a row turn it off. A process whose memory cannot be
// read is unknown (null), never zero.

export interface MemoryReading { freeMB: number; totalMB: number; privateMB: ReadonlyMap<number, number | null> }

export class MemoryPressureGauge {
  private low = 0;
  private good = 0;
  pressure = false;
  /** One reading; returns whether pressure changed. */
  read(freeMB: number, totalMB: number): boolean {
    const was = this.pressure;
    const severe = freeMB < 512;
    if (memoryPressure(freeMB * 1024 ** 2, totalMB * 1024 ** 2)) { this.low++; this.good = 0; }
    else { this.good++; this.low = 0; }
    if (severe || this.low >= 2) this.pressure = true;
    else if (this.good >= 3) this.pressure = false;
    return was !== this.pressure;
  }
}

/** The last reading's private memory of a process (MiB; null: unknown). */
export function processPrivateMB(reading: MemoryReading | null, pid: number | null): number | null {
  if (!reading || pid === null) return null;
  return reading.privateMB.get(pid) ?? null;
}
