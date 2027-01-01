// The one-time note on Settings → 账号 after 「Profile」 was renamed (owner 2026-12-15): components/settings/AccountRenameNotice.
export const zhCN = {
  "accountRename.notice": "「Profile」已改名为「账号」：这个叫法对{{agent}}更自然，功能不变。",
  "accountRename.dismiss": "关闭提示",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "accountRename.notice": "“Profile” is now called “Account”: the word reads more naturally to {{agents}}, and nothing else changes.",
  "accountRename.dismiss": "Dismiss",
};
