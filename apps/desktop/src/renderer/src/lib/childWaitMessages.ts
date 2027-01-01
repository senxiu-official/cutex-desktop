// Which child delegations a yielded wait is bound to (lib/childWait; owner-approved 2026-12-11). A returned child is
// 「已交回」, never 「已验收」: cutex wakes the parent when a child returns its result, not when it is accepted.
export const zhCN = {
  "delegation.childWait.one": "等 1 个子委托",
  "delegation.childWait.all": "等全部 {n} 个",
  "delegation.childWait.any": "等任一（共 {n} 个）",
  "delegation.childWait.other": "等 {n} 个子委托（{until}）",
  "delegation.childWait.line": "{head}：{items}",
  "delegation.childWait.sep": " · ",
  "delegation.childWait.returnedCount": "已交回 {n} 个",
  "delegation.childWait.returned": "已交回",
  "delegation.childWait.loading": "读取中",
  "delegation.childWait.unreadable": "无法读取",
  "delegation.childWait.more": "+{n}",
  "delegation.childWait.moreTitle": "另外 {n} 个子委托",
  "delegation.childWait.label": "等待的子委托",
  "delegation.childWait.open": "打开这个子委托",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "delegation.childWait.one": "Waiting on 1 child delegation",
  "delegation.childWait.all": "Waiting on all {n}",
  "delegation.childWait.any": "Waiting on any of {n}",
  "delegation.childWait.other": "Waiting on {n} child delegations ({until})",
  "delegation.childWait.line": "{head}: {items}",
  "delegation.childWait.sep": "; ",
  "delegation.childWait.returnedCount": "{n} returned",
  "delegation.childWait.returned": "Returned",
  "delegation.childWait.loading": "Loading",
  "delegation.childWait.unreadable": "Can't be read",
  "delegation.childWait.more": "+{n}",
  "delegation.childWait.moreTitle": "{n} more child delegations",
  "delegation.childWait.label": "Child delegations it waits on",
  "delegation.childWait.open": "Open this child delegation",
};
