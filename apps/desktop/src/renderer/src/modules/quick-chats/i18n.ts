// 新工作 sidebar entry + draft page (step 3).
export const zhCN = {
  "quick-chats.title": "快速启动",
  "quick-chats.description": "侧栏「快速启动」入口和草稿页",
  "quick-chats.nav": "快速启动",
  "quick-chats.navWith": "用其他账号快速启动",
  "quick-chats.defaultProfile": "默认",
  "quick-chats.hostDefaultMode": "主机默认",
  "quick-chats.hostDefaultsLoading": "正在读取这台主机的快速对话默认权限；不选模式就按主机默认创建",
  "quick-chats.hostDefaultsFailed": "没能读取这台主机的快速对话默认权限；不选模式就按主机默认创建，也可以在这里选一个模式",
  "quick-chats.profilesFailed": "未能读取账号：{error}",
  "quick-chats.navCreating": "正在创建快速对话…",
  "quick-chats.menuHint": "右键点击：用其他账号快速启动",
} as const;

// Adds these keys to MessageKey (modules/i18nCatalog.ts collects the dictionary itself).
declare module "../i18nCatalog" {
  interface ModuleMessages extends Messages {}
}
type Messages = typeof zhCN;
