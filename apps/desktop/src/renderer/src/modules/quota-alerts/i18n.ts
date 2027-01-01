// Module `quota-alerts` (额度提醒): the host-wide 发送方式 in Settings › Profile. The 本周期提醒 control beside a quota window
// is core (components/QuotaAlertArm, i18n/zh-CN quotaAlerts.*).
export const zhCN = {
  "quota-alerts.title": "额度提醒",
  "quota-alerts.description": "决定主机是否把额度提醒（「约 HH:MM 用完」）发给{{director}}和{{agent}}：始终发送、手动开启（本周期），或不发送（默认）。用量面板和给你的提示不受影响。",
  "quota-alerts.section": "发给{{agent}}的额度提醒",
  "quota-alerts.info": "主机按近期用量估算额度何时用完，并提醒{{director}}和{{agent}}（「约 HH:MM 用完」）。这里只决定这类提醒是否发送；用量面板、预测和给你的提示照常显示。设置保存在主机，对其中所有账号生效。",
  "quota-alerts.mode.label": "发送方式",
  "quota-alerts.mode.always": "始终发送",
  "quota-alerts.mode.thisCycle": "手动开启（本周期）",
  "quota-alerts.mode.off": "不发送",
  "quota-alerts.mode.alwaysHint": "每个额度窗口满足条件时都发送提醒",
  "quota-alerts.mode.thisCycleHint": "只对开启了「本周期提醒」的窗口发送，本周期结束后自动关闭",
  "quota-alerts.mode.offHint": "不发送额度提醒（默认）",
  "quota-alerts.where": "在「用量」的额度（选择「全部主机」时先选择一台主机）或各账号的「额度」中，为需要的窗口开启「本周期提醒」。更改发送方式会关闭已开启的本周期提醒。",
  "quota-alerts.other": "当前为其他方式（{code}）",
  "quota-alerts.unknown": "状态未知（{code}）",
  "quota-alerts.failed": "发送方式未更改：{reason}",
  "quota-alerts.modeChanged": "发送方式已在其他地方更改，已重新读取",
  "quota-alerts.modeChangedUnread": "发送方式已在其他地方更改，但无法重新读取（{code}）",
  "quota-alerts.modeChangedNotRead": "发送方式已在其他地方更改",
};

declare module "../i18nCatalog" {
  interface ModuleMessages extends Messages {}
}
type Messages = typeof zhCN;
