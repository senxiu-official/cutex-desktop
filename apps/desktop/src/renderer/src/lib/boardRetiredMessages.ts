// Words for the one-time note after 项目看板 was retired (lib/boardRetired).
export const zhCN = {
  "boardRetired.notice": "项目看板已并入「项目 → 全部项目」，不再单独打开窗口。每个项目的进展、成员和待处理事项都在那里。",
  "boardRetired.open": "打开全部项目",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "boardRetired.notice": "The project board is now part of Projects → All projects and no longer opens its own window. Each project's progress, members and items waiting for you are there.",
  "boardRetired.open": "Open All projects",
};
