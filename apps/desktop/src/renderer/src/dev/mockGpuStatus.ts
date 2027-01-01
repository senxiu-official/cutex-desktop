// Preview mock of 显卡加速 (shared/gpuStatus.ts). Without `?gpu` the preview has no GPU status (the row is hidden, as in
// a plain browser). `?gpu=on`: drawn by the GPU. `?gpu=off`: software compositing, the generic hint and the notice.
// `?gpu=nvidia`: Linux with the NVIDIA kernel module and library at different versions. `?gpu=crash`: the GPU process
// exited. The status settles after 1.5 s, as main's does after the window loads.
import { gpuStatusView, type GpuStatusBridge, type GpuStatusView } from "../../../shared/gpuStatus";

export function mockGpuStatus(): GpuStatusBridge | undefined {
  const mode = new URLSearchParams(location.search).get("gpu");
  if (!mode) return undefined;
  const on = { gpu_compositing: "enabled", rasterization: "enabled" };
  const off = { gpu_compositing: "disabled_software", rasterization: "disabled_software" };
  const settledView = (): GpuStatusView =>
    gpuStatusView({
      settled: true,
      platform: mode === "nvidia" ? "linux" : "win32",
      features: mode === "on" ? on : off,
      lastExit: mode === "crash" ? { reason: "crashed", exitCode: 139, at: Date.now() } : null,
      nvidia: mode === "nvidia" ? { kernel: "595.99.02", library: "595.112.07" } : null,
    });
  let view = gpuStatusView({ settled: false, platform: "win32", features: off, lastExit: null, nvidia: null });
  let claimed = false;
  const listeners = new Set<(view: GpuStatusView) => void>();
  setTimeout(() => {
    view = settledView();
    for (const l of listeners) l(view);
  }, 1500);
  return {
    get: async () => view,
    claimNotice: async () => (view.degraded && !claimed ? (claimed = true) : false),
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
