// 后台页面保留 (owner 2026-12-06): what main tells the renderer's keep-alive policy (renderer lib/keepAlivePolicy,
// main/keepAliveSignals.ts). Memory in MiB.
export interface KeepAliveSignals {
  /** This machine's memory (自动 picks a tier by it). */
  totalMB: number;
  freeMB: number;
  /** Memory is short (with hysteresis): only pages on screen or protected stay. */
  pressure: boolean;
  /** 离开: every owner window hidden / minimized, or the screen locked, for 5 minutes. */
  away: boolean;
}
