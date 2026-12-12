// 显卡加速 (delegation-4edcd1, 2026-12-10): whether Chromium draws this app with the GPU. Found when the Linux client
// lost GPU compositing after an NVIDIA driver upgrade without a reboot (kernel module 595.99.02, library 595.112.07:
// `NVRM: API mismatch`), and a 4K window composited in software made every drag slow. Main reads Chromium's feature
// status and the GPU process's exits (main/gpuStatus.ts); Settings → 关于 shows the status with the raw codes, and
// the window shows a one-time notice per app launch (renderer lib/gpuStatus.ts). Pure rules here, unit-tested.

export const GPU_STATUS_CHANNEL = "cutex-desktop:gpu-status";

export type GpuStatusRequest = { op: "get" } | { op: "claimNotice" };

/** The Chromium features this view reads (app.getGPUFeatureStatus()); the others are not about drawing the window. */
export const GPU_WATCHED_FEATURES = ["gpu_compositing", "rasterization"] as const;

export interface GpuProcessExit {
  /** Electron's `child-process-gone` reason as given ("crashed", "launch-failed", "abnormal-exit", …). */
  reason: string;
  exitCode: number;
  /** Epoch ms. */
  at: number;
}

/** Linux NVIDIA: the loaded kernel module's version and the installed user-space library's. */
export interface NvidiaVersions {
  kernel: string;
  library: string;
}

/** Which hint the evidence supports (null: none needed). */
export type GpuHint = "nvidiaMismatch" | "processLaunchFailed" | "processGone" | "softwareLinux" | "software";

export interface GpuStatusView {
  /**
   * The status is read after the main window has loaded and the GPU process has started: Chromium reports
   * `disabled_software` before that on every machine. false: not known yet.
   */
  settled: boolean;
  platform: string;
  /** The watched features' raw statuses. */
  features: Record<string, string>;
  /** The GPU process's last exit in this launch (null: none). */
  lastExit: GpuProcessExit | null;
  /** Read on Linux while degraded, when both versions are readable. */
  nvidia: NvidiaVersions | null;
  /** The window is composited (or rasterized) in software. */
  degraded: boolean;
  /** The raw evidence, shown as it is: "gpu_compositing: disabled_software", "gpu-process: crashed (exit 139)", … */
  reasons: string[];
  hint: GpuHint | null;
}

export interface GpuStatusBridge {
  get(): Promise<GpuStatusView>;
  /** true once per app launch, and only while degraded: the caller shows the notice. */
  claimNotice(): Promise<boolean>;
  onChange(listener: (view: GpuStatusView) => void): () => void;
}

const enabled = (status: string | undefined): boolean => typeof status === "string" && status.startsWith("enabled");

/**
 * Software drawing: GPU compositing anything but enabled (Chromium then composites on the CPU), or rasterization fallen
 * back to software. `disabled_off` raster with GPU compositing is Chromium's normal CPU raster, not a fallback.
 */
export function gpuDegraded(features: Readonly<Record<string, string>>): boolean {
  const compositing = features.gpu_compositing;
  const raster = features.rasterization;
  return !enabled(compositing) || (typeof raster === "string" && raster.endsWith("_software"));
}

/** "595.99.02" from /proc/driver/nvidia/version ("NVRM version: NVIDIA UNIX … Kernel Module for x86_64  595.99.02  Release Build …") or /sys/module/nvidia/version ("595.99.02"). */
export function nvidiaKernelVersion(text: string | null): string | null {
  if (!text) return null;
  const nvrm = /Kernel Module\b[^\n]*?\s(\d+\.\d+(?:\.\d+)?)\s/.exec(text);
  if (nvrm) return nvrm[1]!;
  const bare = /^\s*(\d+\.\d+(?:\.\d+)?)\s*$/.exec(text);
  return bare ? bare[1]! : null;
}

/** "595.112.07" from a library file name ("libEGL_nvidia.so.595.112.07", "libnvidia-glcore.so.595.112.07"). */
export function nvidiaLibraryVersion(name: string | null): string | null {
  if (!name) return null;
  const m = /\.so\.(\d+\.\d+(?:\.\d+)?)$/.exec(name);
  return m ? m[1]! : null;
}

export function nvidiaMismatch(nvidia: NvidiaVersions | null): boolean {
  return !!nvidia && nvidia.kernel !== nvidia.library;
}

/** The raw evidence lines (always the codes as Chromium / Electron / the files give them, unknown ones too). */
export function gpuReasons(features: Readonly<Record<string, string>>, lastExit: GpuProcessExit | null, nvidia: NvidiaVersions | null): string[] {
  const out: string[] = [];
  for (const key of GPU_WATCHED_FEATURES) {
    const status = features[key];
    if (status === undefined) out.push(`${key}: (missing)`);
    else if (!enabled(status)) out.push(`${key}: ${status}`);
  }
  if (lastExit) out.push(`gpu-process: ${lastExit.reason} (exit ${lastExit.exitCode})`);
  if (nvidiaMismatch(nvidia)) out.push(`nvidia: kernel module ${nvidia!.kernel}, library ${nvidia!.library}`);
  return out;
}

/** The hint the evidence supports, most specific first; null while drawing with the GPU. */
export function gpuHint(degraded: boolean, platform: string, lastExit: GpuProcessExit | null, nvidia: NvidiaVersions | null): GpuHint | null {
  if (!degraded) return null;
  if (nvidiaMismatch(nvidia)) return "nvidiaMismatch";
  if (lastExit?.reason === "launch-failed") return "processLaunchFailed";
  if (lastExit) return "processGone";
  return platform === "linux" ? "softwareLinux" : "software";
}

export function gpuStatusView(input: { settled: boolean; platform: string; features: Readonly<Record<string, string>>; lastExit: GpuProcessExit | null; nvidia: NvidiaVersions | null }): GpuStatusView {
  const features: Record<string, string> = {};
  for (const key of GPU_WATCHED_FEATURES) if (input.features[key] !== undefined) features[key] = input.features[key]!;
  const degraded = input.settled && gpuDegraded(features);
  return {
    settled: input.settled,
    platform: input.platform,
    features,
    lastExit: input.lastExit,
    nvidia: input.nvidia,
    degraded,
    reasons: input.settled ? gpuReasons(features, input.lastExit, input.nvidia) : [],
    hint: gpuHint(degraded, input.platform, input.lastExit, input.nvidia),
  };
}
