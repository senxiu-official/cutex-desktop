// 后台页面保留's signals from main (owner 2026-12-06; renderer lib/keepAlivePolicy): one memory sampler for the whole
// app (once a minute: the machine's free memory and every process's private memory; pressure with hysteresis,
// browser/viewMemo MemoryPressureGauge), and 离开 — every owner window hidden or minimized, or the screen locked, for 5
// minutes (losing focus, another app in front or no input are not enough). Coming back ends it at once. The renderer
// reads the state once (shell op keepAliveSignals) and then follows the `keepAliveSignals` event (sent on a change).
import { app, powerMonitor } from "electron";
import { freemem, totalmem } from "node:os";
import { ownerWindowShown } from "./appWindows";
import { MemoryPressureGauge, type MemoryReading } from "./browser/viewMemo";
import type { KeepAliveSignals } from "../shared/keepAlive";

export const KEEP_SAMPLE_MS = 60_000;
export const AWAY_AFTER_MS = 5 * 60_000;
const AWAY_CHECK_MS = 15_000;
const MIB = 1024 ** 2;

/** 离开 from presence readings (pure): away once nothing was present for AWAY_AFTER_MS; present again ends it. */
export class AwayTracker {
  private since: number | null = null;
  away = false;
  /** Returns whether `away` changed. */
  update(present: boolean, now: number): boolean {
    const was = this.away;
    if (present) { this.since = null; this.away = false; }
    else { this.since ??= now; this.away = now - this.since >= AWAY_AFTER_MS; }
    return was !== this.away;
  }
}

const gauge = new MemoryPressureGauge();
const awayTracker = new AwayTracker();
let reading: MemoryReading | null = null;
let locked = false;

/** The last reading (null before the first). */
export function memoryReading(): MemoryReading | null { return reading; }
/** Memory is short now (hysteresis; false before the sampler runs). */
export function memoryPressureNow(): boolean { return gauge.pressure; }

export function keepAliveSignals(): KeepAliveSignals {
  return { totalMB: Math.round(totalmem() / MIB), freeMB: Math.round((reading?.freeMB ?? freemem() / MIB)), pressure: gauge.pressure, away: awayTracker.away };
}

/** An owner window is on screen (a window that cannot answer counts as shown: never 离开 by mistake). */
function shownNow(): boolean {
  try { return ownerWindowShown(); } catch { return true; }
}

/** One reading; never throws into its caller (window creation, a timer): process memory it cannot read is unknown. */
function sample(): boolean {
  const privateMB = new Map<number, number | null>();
  try {
    for (const m of app.getAppMetrics()) {
      const kb = m.memory?.privateBytes ?? m.memory?.workingSetSize;
      privateMB.set(m.pid, typeof kb === "number" && Number.isFinite(kb) ? Math.round(kb / 1024) : null);
    }
  } catch { /* unknown, never zero */ }
  reading = { freeMB: freemem() / MIB, totalMB: totalmem() / MIB, privateMB };
  return gauge.read(reading.freeMB, reading.totalMB);
}

/** Starts the sampler and the 离开 watch; `send` gets the whole state after a change. Returns the stop. */
export function startKeepAliveSignals(send: (signals: KeepAliveSignals) => void): () => void {
  const changed = (yes: boolean) => { if (yes) send(keepAliveSignals()); };
  const presence = () => changed(awayTracker.update(!locked && shownNow(), Date.now()));
  const onLock = () => { locked = true; presence(); };
  const onUnlock = () => { locked = false; presence(); };
  // After sleep: read presence first (a window shown again is not away), then memory.
  const onResume = () => { presence(); changed(sample()); };
  changed(sample());
  const sampler = setInterval(() => changed(sample()), KEEP_SAMPLE_MS);
  const watch = setInterval(presence, AWAY_CHECK_MS);
  sampler.unref?.(); watch.unref?.();
  const power = typeof powerMonitor?.on === "function" ? powerMonitor : null;
  power?.on("lock-screen", onLock);
  power?.on("unlock-screen", onUnlock);
  power?.on("resume", onResume);
  return () => {
    clearInterval(sampler); clearInterval(watch);
    power?.removeListener("lock-screen", onLock);
    power?.removeListener("unlock-screen", onUnlock);
    power?.removeListener("resume", onResume);
  };
}

/** A window was shown / hidden / minimized / restored: check presence now instead of at the next tick. */
export function keepAlivePresenceChanged(send: (signals: KeepAliveSignals) => void): void {
  if (awayTracker.update(!locked && shownNow(), Date.now())) send(keepAliveSignals());
}
