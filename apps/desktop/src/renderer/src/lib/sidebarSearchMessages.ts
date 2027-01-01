// The sidebar's 筛选名单 (owner 2026-12-14, search entries design A; components/SidebarSearchFilters, components/Sidebar):
// the field, 筛选 and its popover / chip, the 消息搜索 button and 「在消息记录里搜「…」」. New keys fall back to English in
// other locales.
export const zhCN = {
  "searchX.field": "筛选名单",
  "searchX.filters": "筛选",
  "searchX.filtersCount": "筛选（{n}个条件）",
  "searchX.filtersTip": "筛选：只看某个工作目录",
  "searchX.dir": "只看这个工作目录",
  "searchX.dirHint": "名单里只留在这个目录工作的{{agents}}",
  "searchX.pathShort": "绝对路径",
  "searchX.remove": "去掉这个条件",
  "searchX.chipDir": "目录：{path}",
  "searchX.findIn": "在消息记录里搜「{q}」",
  "searchX.messageSearch": "消息搜索",
  "searchX.messageSearchTip": "消息搜索：搜对话里写过的内容",
  "searchX.moreOnPage": "在消息搜索页按发送方、类型、时间筛选",
};

export const en: Record<keyof typeof zhCN, string> = {
  "searchX.field": "Filter roster",
  "searchX.filters": "Filters",
  "searchX.filtersCount": "Filters ({n} set)",
  "searchX.filtersTip": "Filters: one working directory only",
  "searchX.dir": "Only this working directory",
  "searchX.dirHint": "The roster keeps only the {{agents}} working in this directory",
  "searchX.pathShort": "Absolute path",
  "searchX.remove": "Remove this filter",
  "searchX.chipDir": "Folder: {path}",
  "searchX.findIn": "Search messages for “{q}”",
  "searchX.messageSearch": "Message search",
  "searchX.messageSearchTip": "Message search: what conversations wrote",
  "searchX.moreOnPage": "Filter by sender, type or time on Message search",
};
