// 显卡加速 (shared/gpuStatus.ts): main reads Chromium's GPU feature status once the main window has loaded (before
// that it reads `disabled_software` everywhere), again on `gpu-info-update`, and records the GPU process's exits
// (`child-process-gone`). On Linux, while degraded, it compares the NVIDIA kernel module's version with the installed
// library's (read-only files; a mismatch = a driver upgraded without a reboot). The renderer asks for the view and
// claims the one-time notice per app launch. Electron and the file system come in as deps (tests stub them).
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { GPU_WATCHED_FEATURES, gpuStatusView, nvidiaKernelVersion, nvidiaLibraryVersion, type GpuProcessExit, type GpuStatusRequest, type GpuStatusView, type NvidiaVersions } from "../shared/gpuStatus";

/** Where the NVIDIA user-space libraries live on the common distributions. */
export const NVIDIA_LIBRARY_DIRS = ["/usr/lib/x86_64-linux-gnu", "/usr/lib64", "/usr/lib", "/usr/lib/aarch64-linux-gnu"];
const KERNEL_FILES = ["/proc/driver/nvidia/version", "/sys/module/nvidia/version"];

export interface GpuStatusDeps {
  platform: string;
  featureStatus: () => Record<string, string>;
  readText?: (path: string) => string | null;
  readLink?: (path: string) => string | null;
  listDir?: (path: string) => string[] | null;
  now?: () => number;
  onChange?: (view: GpuStatusView) => void;
}

const safe = <T>(fn: () => T): T | null => {
  try {
    return fn();
  } catch {
    return null;
  }
};

const defaultFs = {
  readText: (path: string) => safe(() => readFileSync(path, "utf8")),
  readLink: (path: string) => safe(() => readlinkSync(path)),
  listDir: (path: string) => safe(() => readdirSync(path)),
};

/** Both NVIDIA versions, or null when either is not readable (no NVIDIA driver, another layout). */
export function readNvidiaVersions(fs: { readText: (path: string) => string | null; readLink: (path: string) => string | null; listDir: (path: string) => string[] | null }): NvidiaVersions | null {
  let kernel: string | null = null;
  for (const file of KERNEL_FILES) if ((kernel = nvidiaKernelVersion(fs.readText(file)))) break;
  if (!kernel) return null;
  for (const dir of NVIDIA_LIBRARY_DIRS) {
    let library = nvidiaLibraryVersion(fs.readLink(`${dir}/libEGL_nvidia.so.0`));
    if (!library) {
      const glcore = fs.listDir(dir)?.find((name) => /^libnvidia-glcore\.so\.\d/.test(name));
      library = nvidiaLibraryVersion(glcore ?? null);
    }
    if (library) return { kernel, library };
  }
  return null;
}

export class GpuStatusMonitor {
  private settled = false;
  private lastExit: GpuProcessExit | null = null;
  private nvidia: NvidiaVersions | null | undefined;
  private noticeClaimed = false;
  private last = "";

  constructor(private readonly deps: GpuStatusDeps) {}

  /** The main window has loaded: the feature status means something from now on. */
  settle(): void {
    this.settled = true;
    this.update();
  }

  /** app `gpu-info-update`. */
  infoUpdated(): void {
    if (this.settled) this.update();
  }

  /** app `child-process-gone`: only the GPU process's. */
  processGone(details: { type: string; reason: string; exitCode: number }): void {
    if (details.type !== "GPU") return;
    this.lastExit = { reason: details.reason, exitCode: details.exitCode, at: (this.deps.now ?? Date.now)() };
    this.update();
  }

  view(): GpuStatusView {
    const features = this.features();
    const base = { settled: this.settled, platform: this.deps.platform, features, lastExit: this.lastExit, nvidia: null };
    if (!gpuStatusView(base).degraded || this.deps.platform !== "linux") return gpuStatusView(base);
    // Read once per launch: the versions do not change under a running process that matters here.
    if (this.nvidia === undefined) this.nvidia = readNvidiaVersions({ readText: this.deps.readText ?? defaultFs.readText, readLink: this.deps.readLink ?? defaultFs.readLink, listDir: this.deps.listDir ?? defaultFs.listDir });
    return gpuStatusView({ ...base, nvidia: this.nvidia });
  }

  /** true once per app launch while degraded (the window shows the notice then). */
  claimNotice(): boolean {
    if (this.noticeClaimed || !this.view().degraded) return false;
    this.noticeClaimed = true;
    return true;
  }

  private features(): Record<string, string> {
    const all = safe(() => this.deps.featureStatus()) ?? {};
    const out: Record<string, string> = {};
    for (const key of GPU_WATCHED_FEATURES) if (typeof all[key] === "string") out[key] = all[key];
    return out;
  }

  private update(): void {
    const view = this.view();
    const key = JSON.stringify(view);
    if (key === this.last) return;
    this.last = key;
    this.deps.onChange?.(view);
  }
}

export function handleGpuStatusRequest(monitor: GpuStatusMonitor, request: GpuStatusRequest): GpuStatusView | boolean {
  if (request?.op === "claimNotice") return monitor.claimNotice();
  return monitor.view();
}
