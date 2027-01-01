// CPU evidence for freeze records (analysis D:/at/freeze-1230, 2026-12-30). The renderer's freeze report
// (renderer/src/lib/freezeReport) can tell that the page's clock or frames were 2 s late but not why: the page busy with
// many short tasks, the process not scheduled because the machine is saturated, or the GPU not producing frames. Once a
// second main samples each process's CPU (app.getAppMetrics: the main window's renderer, the GPU process, main itself,
// the other web contents together) and the whole machine's busy share (os.cpus deltas) into a short ring. Nothing is
// written while things run: a freeze record (the renderer's, or main's own stall) gets the samples around its window as
// a `cpu` field, numbers only, with the processes' priorities.
//
// Process priority (H1 of the analysis): on Windows the app's main process and the main window's renderer run one
// step above normal (ABOVE_NORMAL, never higher), so agents' builds at normal priority do not starve the owner's
// window. Only a process at normal is raised; one at any other priority is left alone. The renderer is raised only
// while the window is shown: hidden, minimised or in the tray, the renderer this raised goes back to normal (Chromium
// leaves it where it is: review 199725da5 P3-1) and is raised again when the window shows. The GPU process is asked
// too, but in Electron 44 Chromium already starts it at ABOVE_NORMAL (review 199725da5 P3-2, measured), so that ask
// changes nothing there: a GPU priority of -7 in a record is Chromium's, not this code's. Children of a raised process
// do not inherit ABOVE_NORMAL on Windows (only idle / below normal are inherited), so the backend and tools keep normal.
// A failure is silent apart from one log record per role. Linux and macOS are not touched: raising a priority there
// needs privileges (a negative nice) and setpriority on Linux reaches one thread only.
import os from "node:os";

/** One sample: when (epoch ms), the machine's busy share (0–100, null on the first sample) and each role's CPU in
 *  percent of one core since the previous sample. */
export interface CpuSample {
  at: number;
  sys: number | null;
  main: number;
  win: number;
  gpu: number;
  tabs: number;
  other: number;
}

/** The `cpu` field of a freeze record. `t`: the sample's time relative to the freeze's start (ms). */
export interface CpuFields {
  cores: number;
  samples: (Omit<CpuSample, "at"> & { t: number })[];
  /** os.getPriority of each role's process (Windows: 0 normal, -7 above normal, 10 below normal, 19 idle). */
  prio?: Partial<Record<"main" | "win" | "gpu", number>>;
}

export const SAMPLE_MS = 1000;
const RING = 30;
/** Samples this long before the freeze's start and after its end are included (the sample after holds the CPU used
 *  during the freeze: each value covers the second before it). */
const MARGIN_MS = 1500;
const MAX_SAMPLES = 12;

/** The part of app.getAppMetrics this needs. */
export interface MetricLike {
  pid: number;
  type: string;
  cpu: { percentCPUUsage: number };
}

const round = (n: number) => Math.round(n);

/** Groups the metrics by role: Browser (main), the main window's renderer, GPU, other renderers (tabs), the rest.
 *  Electron's percentCPUUsage is a share of the whole machine (a renderer busy on one of 32 cores reads 2.6, measured
 *  2026-12-30): times `cores` it is percent of one core, which tells a renderer pinned on its thread (≈100). */
export function sampleOf(metrics: readonly MetricLike[], windowPid: number | null, at: number, sys: number | null, cores = 1): CpuSample {
  const s: CpuSample = { at, sys, main: 0, win: 0, gpu: 0, tabs: 0, other: 0 };
  for (const m of metrics) {
    const cpu = Number.isFinite(m.cpu?.percentCPUUsage) ? m.cpu.percentCPUUsage * cores : 0;
    if (m.type === "Browser") s.main += cpu;
    else if (windowPid !== null && m.pid === windowPid) s.win += cpu;
    else if (m.type === "GPU") s.gpu += cpu;
    else if (m.type === "Tab") s.tabs += cpu;
    else s.other += cpu;
  }
  s.main = round(s.main); s.win = round(s.win); s.gpu = round(s.gpu); s.tabs = round(s.tabs); s.other = round(s.other);
  return s;
}

type CpuTimes = { user: number; nice: number; sys: number; idle: number; irq: number };

/** The machine's busy share between two os.cpus() reads (null when unknown). */
export function systemBusy(prev: readonly { times: CpuTimes }[] | null, next: readonly { times: CpuTimes }[]): number | null {
  if (!prev || prev.length !== next.length || !next.length) return null;
  let busy = 0;
  let total = 0;
  for (let i = 0; i < next.length; i++) {
    const a = prev[i]!.times;
    const b = next[i]!.times;
    const idle = b.idle - a.idle;
    const all = b.user - a.user + (b.nice - a.nice) + (b.sys - a.sys) + (b.irq - a.irq) + idle;
    busy += all - idle;
    total += all;
  }
  return total > 0 ? round((busy / total) * 100) : null;
}

/** The last RING samples; `around` picks those near a freeze. Pure (tests). */
export class CpuRing {
  private samples: CpuSample[] = [];
  push(sample: CpuSample): void {
    this.samples.push(sample);
    if (this.samples.length > RING) this.samples.shift();
  }
  /** Samples from MARGIN_MS before `start` to MARGIN_MS after `end` (epoch ms), at most MAX_SAMPLES (those nearest the
   *  start kept), as offsets from `start`. */
  around(start: number, end: number): CpuFields["samples"] {
    return this.samples
      .filter((s) => s.at >= start - MARGIN_MS && s.at <= end + MARGIN_MS)
      .slice(0, MAX_SAMPLES)
      .map(({ at, ...rest }) => ({ t: round(at - start), ...rest }));
  }
}

export interface PriorityOs {
  get(pid: number): number;
  set(pid: number, priority: number): void;
}

export type PriorityRole = "main" | "win" | "gpu";

/**
 * Raises a role's process from normal to ABOVE_NORMAL and lowers it back when asked (only a process this raised, and
 * only while it is still where this put it). A process at any other priority is left as it is. A refused process id is
 * not tried again (review 199725da5 P3-3: per process id, so a later process of the same role is still raised and
 * re-raised); the first refusal of a role is reported once. Pure (tests: a stand-in os).
 */
export class PriorityRaise {
  private raised = new Map<PriorityRole, number>();
  private refused = new Set<number>();
  private reported = new Set<PriorityRole>();
  constructor(
    private readonly sys: PriorityOs,
    private readonly report: (role: PriorityRole, code: string) => void,
    private readonly normal = os.constants.priority.PRIORITY_NORMAL,
    private readonly above = os.constants.priority.PRIORITY_ABOVE_NORMAL,
  ) {}

  private current(pid: number): number | null {
    try {
      return this.sys.get(pid);
    } catch {
      return null;
    }
  }

  apply(role: PriorityRole, pid: number | null): void {
    if (!pid || pid <= 0 || this.refused.has(pid)) return;
    // Normal only: a process already above (the GPU process is ABOVE_NORMAL by Chromium's default in Electron 44) or
    // set lower by someone else stays as it is. One this raised that is back at normal is raised again.
    if (this.current(pid) !== this.normal) return;
    try {
      this.sys.set(pid, this.above);
      this.raised.set(role, pid);
    } catch (e) {
      this.refused.add(pid);
      if (this.reported.has(role)) return;
      this.reported.add(role);
      const code = e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : "failed";
      this.report(role, code);
    }
  }

  /** Back to normal: the role's process if this raised it and it is still above normal (a failure is silent). */
  lower(role: PriorityRole, pid: number | null): void {
    const mine = this.raised.get(role);
    if (mine === undefined) return;
    this.raised.delete(role);
    if (!pid || pid !== mine || this.current(pid) !== this.above) return;
    try {
      this.sys.set(pid, this.normal);
    } catch {
      // best effort
    }
  }
}

export interface CpuSamplerOptions {
  metrics(): readonly MetricLike[];
  /** The main window's renderer process id (null while it has none). */
  windowPid(): number | null;
  /** The main window is shown (not hidden, not minimised): its renderer is raised only then. */
  windowShown(): boolean;
  /** Windows only (the caller decides): raise main, the window's renderer and the GPU process to ABOVE_NORMAL. */
  raise: boolean;
  /** Tests: a stand-in for os.getPriority / os.setPriority. */
  priorityOs?: PriorityOs;
  /** One record when a role's priority could not be raised. */
  log(record: { source: "process-priority"; kind: "failed"; message: string; role: PriorityRole; code: string }): void;
}

export interface CpuSampler {
  /** The `cpu` field for a freeze from `start` lasting `ms` (epoch ms), or null with no samples near it. */
  fieldsFor(start: number, ms: number): CpuFields | null;
  stop(): void;
}

const priorityOs: PriorityOs = { get: (pid) => os.getPriority(pid), set: (pid, p) => os.setPriority(pid, p) };

export function startCpuSampler(options: CpuSamplerOptions): CpuSampler {
  const ring = new CpuRing();
  const cores = os.cpus().length;
  let prevTimes: ReturnType<typeof os.cpus> | null = null;
  const raise = options.raise
    ? new PriorityRaise(options.priorityOs ?? priorityOs, (role, code) => {
        try {
          options.log({ source: "process-priority", kind: "failed", message: `${role} priority not raised`, role, code });
        } catch {
          // best effort
        }
      })
    : null;
  let gpuPid: number | null = null;
  const sample = () => {
    try {
      const metrics = options.metrics();
      const times = os.cpus();
      const winPid = options.windowPid();
      ring.push(sampleOf(metrics, winPid, Date.now(), systemBusy(prevTimes, times), cores));
      prevTimes = times;
      gpuPid = metrics.find((m) => m.type === "GPU")?.pid ?? null;
      if (raise) {
        raise.apply("main", process.pid);
        raise.apply("gpu", gpuPid);
        // The window's renderer only while the window is shown; hidden, minimised or in the tray it goes back to normal
        // (review 199725da5 P3-1: Chromium does not lower it on its own) and is raised again when shown.
        if (options.windowShown()) raise.apply("win", winPid);
        else raise.lower("win", winPid);
      }
    } catch {
      // Evidence is best effort.
    }
  };
  sample();
  const timer = setInterval(sample, SAMPLE_MS);
  timer.unref?.();
  return {
    fieldsFor(start, ms) {
      const samples = ring.around(start, start + Math.max(0, ms));
      if (!samples.length) return null;
      const prio: CpuFields["prio"] = {};
      for (const [role, pid] of [["main", process.pid], ["win", options.windowPid()], ["gpu", gpuPid]] as const) {
        if (!pid) continue;
        try {
          prio[role] = os.getPriority(pid);
        } catch {
          // gone
        }
      }
      return { cores, samples, ...(Object.keys(prio).length ? { prio } : {}) };
    },
    stop() {
      clearInterval(timer);
    },
  };
}

/** The window (epoch ms) of a renderer freeze record carried in a log message: `{source: "renderer-freeze", at, ms}`. */
export function freezeWindowOf(message: string): { start: number; ms: number } | null {
  if (!message.startsWith("{") || !message.includes("\"renderer-freeze\"")) return null;
  try {
    const r = JSON.parse(message) as { source?: unknown; at?: unknown; ms?: unknown };
    if (r.source !== "renderer-freeze" || typeof r.at !== "string" || typeof r.ms !== "number") return null;
    const start = Date.parse(r.at);
    return Number.isFinite(start) ? { start, ms: r.ms } : null;
  } catch {
    return null;
  }
}
