export const zhCN = {
  "background-terminals.title": "后台终端",
  "background-terminals.description": "查看{{agent}}的后台终端、CPU 和内存使用情况，并终止终端",
  "background-terminals.statusTitle": "后台终端",
  "background-terminals.count": "{n} 个后台终端",
  "background-terminals.running": "运行中",
  "background-terminals.started": "开始于 {time}",
  "background-terminals.startedUnknown": "开始时间未提供",
  "background-terminals.agentOutputOnly": "仅可在对应{{agent}}的会话中查看输出。",
  "background-terminals.output": "输出",
  "background-terminals.terminate": "终止进程",
  "background-terminals.terminateAgain": "再次选择「终止进程」以确认",
  "background-terminals.unconfirmed": "结果未确认",
  "background-terminals.unconfirmedHint": "{{agent}}已断开连接，终端进程的状态尚未确认。可停止跟踪。",
  "background-terminals.stopTracking": "停止跟踪",
  "background-terminals.stopTrackingTip": "仅在此设备上移除这一行，不会终止终端进程。之后收到的状态不会使其重新出现。",
  "background-terminals.stoppedTracking": "已停止跟踪",
  "background-terminals.terminateOffline": "无法终止进程：{{agent}}已断开连接",
} as const;

// Adds these keys to MessageKey (modules/i18nCatalog.ts collects the dictionary itself).
declare module "../i18nCatalog" {
  interface ModuleMessages extends Messages {}
}
type Messages = typeof zhCN;
