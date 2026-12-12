// 显卡加速 (delegation-4edcd1): the pure rules (shared/gpuStatus.ts), main's monitor with a stubbed Chromium feature
// status, GPU process exits and driver files (main/gpuStatus.ts), and the renderer's one-time notice (lib/gpuStatus.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { gpuDegraded, gpuHint, gpuReasons, gpuStatusView, nvidiaKernelVersion, nvidiaLibraryVersion, type GpuStatusBridge, type GpuStatusView } from "../src/shared/gpuStatus";
import { GpuStatusMonitor, handleGpuStatusRequest, readNvidiaVersions } from "../src/main/gpuStatus";

vi.mock("../src/renderer/src/bridge", () => ({ bridge: {}, api: {} }));
const { startGpuStatus, gpuNoticeText, GPU_NOTICE_MS } = await import("../src/renderer/src/lib/gpuStatus");
const { useShelfToast, dismissShelfToast } = await import("../src/renderer/src/lib/shelves");
const { translate } = await import("../src/renderer/src/i18n");

const ON = { gpu_compositing: "enabled", rasterization: "enabled", webgl: "enabled" };
const SOFTWARE = { gpu_compositing: "disabled_software", rasterization: "disabled_software", webgl: "disabled_off" };
const NVRM = "NVRM version: NVIDIA UNIX Open Kernel Module for x86_64  595.99.02  Release Build  (dvs-builder@U22-I3-AF05-06-2)  Wed Aug 26 05:20:50 UTC 2026\nGCC version:  gcc version 15.2.0\n";

describe("shared rules", () => {
  it("degraded: compositing not enabled, or raster fallen back to software", () => {
    expect(gpuDegraded(ON)).toBe(false);
    expect(gpuDegraded({ gpu_compositing: "enabled_on", rasterization: "disabled_off" })).toBe(false);
    expect(gpuDegraded(SOFTWARE)).toBe(true);
    expect(gpuDegraded({ gpu_compositing: "enabled", rasterization: "unavailable_software" })).toBe(true);
    expect(gpuDegraded({ gpu_compositing: "some_future_code" })).toBe(true);
    expect(gpuDegraded({})).toBe(true);
  });

  it("reasons are the raw codes, unknown ones too", () => {
    expect(gpuReasons(ON, null, null)).toEqual([]);
    expect(gpuReasons({ gpu_compositing: "some_future_code" }, { reason: "launch-failed", exitCode: 1, at: 0 }, { kernel: "1.0", library: "1.1" })).toEqual([
      "gpu_compositing: some_future_code",
      "rasterization: (missing)",
      "gpu-process: launch-failed (exit 1)",
      "nvidia: kernel module 1.0, library 1.1",
    ]);
  });

  it("parses the NVIDIA versions", () => {
    expect(nvidiaKernelVersion(NVRM)).toBe("595.99.02");
    expect(nvidiaKernelVersion("595.99.02\n")).toBe("595.99.02");
    expect(nvidiaKernelVersion("nothing here")).toBeNull();
    expect(nvidiaKernelVersion(null)).toBeNull();
    expect(nvidiaLibraryVersion("libEGL_nvidia.so.595.112.07")).toBe("595.112.07");
    expect(nvidiaLibraryVersion("libEGL_nvidia.so.0")).toBeNull();
  });

  it("hints only what the evidence supports, most specific first", () => {
    const exit = (reason: string) => ({ reason, exitCode: 9, at: 0 });
    expect(gpuHint(false, "linux", exit("crashed"), { kernel: "1", library: "2" })).toBeNull();
    expect(gpuHint(true, "linux", exit("crashed"), { kernel: "1", library: "2" })).toBe("nvidiaMismatch");
    expect(gpuHint(true, "linux", null, { kernel: "2", library: "2" })).toBe("softwareLinux");
    expect(gpuHint(true, "win32", exit("launch-failed"), null)).toBe("processLaunchFailed");
    expect(gpuHint(true, "darwin", exit("crashed"), null)).toBe("processGone");
    expect(gpuHint(true, "win32", null, null)).toBe("software");
  });

  it("is not degraded before it settles (Chromium reads software before the window loads)", () => {
    const view = gpuStatusView({ settled: false, platform: "linux", features: SOFTWARE, lastExit: null, nvidia: null });
    expect(view).toMatchObject({ degraded: false, reasons: [], hint: null });
    expect(view.features).toEqual({ gpu_compositing: "disabled_software", rasterization: "disabled_software" });
  });
});

function files(map: Record<string, string>, links: Record<string, string> = {}, dirs: Record<string, string[]> = {}) {
  return { readText: (p: string) => map[p] ?? null, readLink: (p: string) => links[p] ?? null, listDir: (p: string) => dirs[p] ?? null };
}

describe("main monitor (stubbed GPU status)", () => {
  it("reads the NVIDIA versions from the module file and the library symlink, else the glcore file", () => {
    expect(readNvidiaVersions(files({ "/proc/driver/nvidia/version": NVRM }, { "/usr/lib/x86_64-linux-gnu/libEGL_nvidia.so.0": "libEGL_nvidia.so.595.112.07" }))).toEqual({ kernel: "595.99.02", library: "595.112.07" });
    expect(readNvidiaVersions(files({ "/sys/module/nvidia/version": "580.1.2\n" }, {}, { "/usr/lib64": ["libfoo.so", "libnvidia-glcore.so.580.1.2"] }))).toEqual({ kernel: "580.1.2", library: "580.1.2" });
    expect(readNvidiaVersions(files({}))).toBeNull();
    expect(readNvidiaVersions(files({ "/proc/driver/nvidia/version": NVRM }))).toBeNull();
  });

  it("settles, follows gpu-info-update and GPU process exits, and emits only on a change", () => {
    let features: Record<string, string> = SOFTWARE;
    const views: GpuStatusView[] = [];
    const m = new GpuStatusMonitor({ platform: "win32", featureStatus: () => features, now: () => 42, onChange: (v) => views.push(v) });
    expect(m.view()).toMatchObject({ settled: false, degraded: false });
    m.infoUpdated();
    expect(views).toHaveLength(0);
    m.settle();
    expect(views.at(-1)).toMatchObject({ settled: true, degraded: true, hint: "software", reasons: ["gpu_compositing: disabled_software", "rasterization: disabled_software"] });
    m.infoUpdated();
    expect(views).toHaveLength(1);
    m.processGone({ type: "Utility", reason: "crashed", exitCode: 1 });
    expect(views).toHaveLength(1);
    m.processGone({ type: "GPU", reason: "crashed", exitCode: 139 });
    expect(views.at(-1)).toMatchObject({ hint: "processGone", lastExit: { reason: "crashed", exitCode: 139, at: 42 } });
    features = ON;
    m.infoUpdated();
    expect(views.at(-1)).toMatchObject({ degraded: false, hint: null, reasons: ["gpu-process: crashed (exit 139)"] });
  });

  it("on Linux names the driver mismatch; reads the files only while degraded", () => {
    const readText = vi.fn((p: string) => (p === "/proc/driver/nvidia/version" ? NVRM : null));
    let features: Record<string, string> = ON;
    const m = new GpuStatusMonitor({ platform: "linux", featureStatus: () => features, readText, readLink: (p) => (p.endsWith("libEGL_nvidia.so.0") ? "libEGL_nvidia.so.595.112.07" : null), listDir: () => null });
    m.settle();
    expect(m.view().degraded).toBe(false);
    expect(readText).not.toHaveBeenCalled();
    features = SOFTWARE;
    expect(m.view()).toMatchObject({ degraded: true, hint: "nvidiaMismatch", nvidia: { kernel: "595.99.02", library: "595.112.07" } });
    expect(m.view().reasons).toContain("nvidia: kernel module 595.99.02, library 595.112.07");
  });

  it("a feature status that throws reads as missing, not a crash", () => {
    const m = new GpuStatusMonitor({ platform: "win32", featureStatus: () => { throw new Error("not ready"); } });
    m.settle();
    expect(m.view()).toMatchObject({ degraded: true, reasons: ["gpu_compositing: (missing)", "rasterization: (missing)"] });
  });

  it("hands out the notice once per launch, and only while degraded", () => {
    let features: Record<string, string> = ON;
    const m = new GpuStatusMonitor({ platform: "win32", featureStatus: () => features });
    expect(handleGpuStatusRequest(m, { op: "claimNotice" })).toBe(false);
    m.settle();
    expect(m.claimNotice()).toBe(false);
    features = SOFTWARE;
    expect(handleGpuStatusRequest(m, { op: "claimNotice" })).toBe(true);
    expect(m.claimNotice()).toBe(false);
    expect(handleGpuStatusRequest(m, { op: "get" })).toMatchObject({ degraded: true });
  });
});

function fakeBridge(initial: GpuStatusView) {
  let claimed = false;
  const listeners = new Set<(v: GpuStatusView) => void>();
  const api: GpuStatusBridge = {
    get: vi.fn(async () => initial),
    claimNotice: vi.fn(async () => (claimed ? false : (claimed = true))),
    onChange: (l) => (listeners.add(l), () => listeners.delete(l)),
  };
  return { api, emit: (v: GpuStatusView) => listeners.forEach((l) => l(v)) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("renderer notice", () => {
  afterEach(() => {
    dismissShelfToast();
    vi.useRealTimers();
  });

  const pending = gpuStatusView({ settled: false, platform: "linux", features: SOFTWARE, lastExit: null, nvidia: null });
  const off = gpuStatusView({ settled: true, platform: "linux", features: SOFTWARE, lastExit: null, nvidia: { kernel: "595.99.02", library: "595.112.07" } });

  it("waits for the settled status, then shows one notice with the raw reason, the hint and 详情", async () => {
    const { api, emit } = fakeBridge(pending);
    const openAbout = vi.fn();
    const stop = startGpuStatus(api, openAbout);
    await flush();
    expect(useShelfToast.getState().toast).toBeNull();
    emit(off);
    await flush();
    const toast = useShelfToast.getState().toast;
    expect(toast?.text).toBe(gpuNoticeText(off));
    expect(toast?.text).toContain("gpu_compositing: disabled_software");
    expect(toast?.text).toContain("595.112.07");
    expect(toast?.action?.label).toBe(translate("gpu.notice.details"));
    toast?.action?.run();
    expect(openAbout).toHaveBeenCalledOnce();
    dismissShelfToast();
    emit(off);
    await flush();
    expect(useShelfToast.getState().toast).toBeNull();
    expect(api.claimNotice).toHaveBeenCalledTimes(2);
    stop();
  });

  it("stays longer than a Shelf toast", async () => {
    vi.useFakeTimers();
    const { api } = fakeBridge(off);
    const stop = startGpuStatus(api, () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(useShelfToast.getState().toast).not.toBeNull();
    await vi.advanceTimersByTimeAsync(GPU_NOTICE_MS - 100);
    expect(useShelfToast.getState().toast).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(useShelfToast.getState().toast).toBeNull();
    stop();
  });

  it("no notice while the GPU draws; nothing at all without the bridge", async () => {
    const { api } = fakeBridge(gpuStatusView({ settled: true, platform: "win32", features: ON, lastExit: null, nvidia: null }));
    const stop = startGpuStatus(api, () => {});
    await flush();
    expect(useShelfToast.getState().toast).toBeNull();
    expect(api.claimNotice).not.toHaveBeenCalled();
    stop();
    expect(() => startGpuStatus(undefined)()).not.toThrow();
  });
});
