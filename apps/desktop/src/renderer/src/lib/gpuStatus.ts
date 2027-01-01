// 显卡加速 in the window (shared/gpuStatus.ts, main/gpuStatus.ts): the view for Settings → 关于, and the one-time
// notice per app launch — main hands the claim out once, so a reload or a second window does not repeat it. The
// notice is the window's toast (lib/shelves showShelfNotice) with 详情 → 关于; no OS notification.
import { create } from "zustand";
import type { GpuHint, GpuStatusBridge, GpuStatusView } from "../../../shared/gpuStatus";
import { bridge } from "../bridge";
import { translate, type MessageKey } from "../i18n";
import { showShelfNotice } from "./shelves";

/** The notice stays longer than a Shelf toast: it comes at startup, often before the owner looks. */
export const GPU_NOTICE_MS = 20_000;

export const useGpuStatus = create<{ view: GpuStatusView | null }>(() => ({ view: null }));

const HINT_KEYS = {
  processLaunchFailed: "gpu.hint.processLaunchFailed",
  processGone: "gpu.hint.processGone",
  softwareLinux: "gpu.hint.softwareLinux",
  software: "gpu.hint.software",
} as const satisfies Record<Exclude<GpuHint, "nvidiaMismatch">, MessageKey>;

/** The hint's words; the NVIDIA one names both versions. */
export function gpuHintText(view: Pick<GpuStatusView, "hint" | "nvidia">): string | null {
  const hint: GpuHint | null = view.hint;
  if (!hint) return null;
  if (hint === "nvidiaMismatch") return translate("gpu.hint.nvidiaMismatch", { kernel: view.nvidia?.kernel ?? "?", library: view.nvidia?.library ?? "?" });
  return translate(HINT_KEYS[hint]);
}

/** The notice's text: the first raw reason and the hint. */
export function gpuNoticeText(view: GpuStatusView): string {
  return translate("gpu.notice", { reason: view.reasons[0] ?? "?", hint: gpuHintText(view) ?? "" }).trim();
}

/**
 * Follows main's view and shows the notice once when it reads degraded. `api` and `openAbout` come in for tests.
 * Returns the stop.
 */
export function startGpuStatus(api: GpuStatusBridge | undefined = bridge.gpuStatus, openAbout: () => void = () => void 0): () => void {
  if (!api) return () => {};
  let live = true;
  const take = (view: GpuStatusView) => {
    if (!live) return;
    useGpuStatus.setState({ view });
    if (!view.settled || !view.degraded) return;
    void api.claimNotice().then((mine) => {
      if (mine && live) showShelfNotice(gpuNoticeText(view), { label: translate("gpu.notice.details"), run: openAbout }, { ms: GPU_NOTICE_MS, wrap: true });
    }, () => {});
  };
  const off = api.onChange(take);
  void api.get().then(take, () => {});
  return () => {
    live = false;
    off();
  };
}
