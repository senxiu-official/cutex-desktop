// Words for 显卡加速 (shared/gpuStatus.ts): Settings → 关于's row and the one-time notice. The hints say only what the
// evidence shows (the raw codes are shown beside them, unknown ones as they are).
export const zhCN = {
  "gpu.label": "显卡加速",
  "gpu.on": "已启用",
  "gpu.off": "未启用",
  "gpu.pending": "正在读取",
  "gpu.onHint": "界面由显卡绘制",
  "gpu.reasons": "原因代码",
  "gpu.notice": "显卡加速未启用，界面会变慢（{reason}）。{hint}",
  "gpu.notice.details": "详情",
  "gpu.hint.nvidiaMismatch": "显卡驱动的内核模块（{kernel}）与驱动库（{library}）版本不一致，通常是升级驱动后未重启。重启电脑后再打开{{app}}。",
  "gpu.hint.processLaunchFailed": "图形进程未能启动，界面改由 CPU 绘制。重新打开{{app}}会再次尝试。",
  "gpu.hint.processGone": "图形进程已退出，界面改由 CPU 绘制。重新打开{{app}}会再次尝试。",
  "gpu.hint.softwareLinux": "Chromium 未能使用显卡，界面由 CPU 绘制。若最近升级过显卡驱动，重启电脑后再试。",
  "gpu.hint.software": "Chromium 未能使用显卡，界面由 CPU 绘制。",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "gpu.label": "Graphics acceleration",
  "gpu.on": "On",
  "gpu.off": "Off",
  "gpu.pending": "Reading",
  "gpu.onHint": "The window is drawn by the graphics card",
  "gpu.reasons": "Reason codes",
  "gpu.notice": "Graphics acceleration is off, so the window will be slower ({reason}). {hint}",
  "gpu.notice.details": "Details",
  "gpu.hint.nvidiaMismatch": "The graphics driver's kernel module ({kernel}) and library ({library}) versions differ, usually because the driver was upgraded without a restart. Restart the computer, then open {{app}} again.",
  "gpu.hint.processLaunchFailed": "The graphics process failed to start, so the CPU draws the window. Reopening {{app}} tries again.",
  "gpu.hint.processGone": "The graphics process exited, so the CPU draws the window. Reopening {{app}} tries again.",
  "gpu.hint.softwareLinux": "Chromium could not use the graphics card, so the CPU draws the window. If the graphics driver was upgraded recently, restart the computer and try again.",
  "gpu.hint.software": "Chromium could not use the graphics card, so the CPU draws the window.",
};
