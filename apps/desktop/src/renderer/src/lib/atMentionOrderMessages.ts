// 「@ 列表顺序」 (owner 2026-11-28; lib/prefs atMentionOrder, settings 输入区 → @ 提及). New keys fall back to English in other locales.
export const zhCN = {
  "settings.atMention": "@ 提及",
  "settings.atMentionOrder": "@ 列表顺序",
  "settings.atMentionOrder.agents": "{{agent}}在前",
  "settings.atMentionOrder.profiles": "Profile 在前",
  "settings.atMentionOrderHint": "@ 列表里先列哪一组（只输入 @ 和输入名字时都适用），名字完全相同的排在组内最前；文件路径总在最后；p@、m@ 不变",
};

export const en: Record<keyof typeof zhCN, string> = {
  "settings.atMention": "@ mentions",
  "settings.atMentionOrder": "@ list order",
  "settings.atMentionOrder.agents": "{{agents}} first",
  "settings.atMentionOrder.profiles": "Profiles first",
  "settings.atMentionOrderHint": "Which group the @ list shows first, for a plain @ and for a typed name; an exact name match comes first in its group; file paths stay last; p@ and m@ are unchanged",
};
