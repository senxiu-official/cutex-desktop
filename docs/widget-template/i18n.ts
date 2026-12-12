// Template (docs/widget-authoring-guide.md): copy to modules/<id>/i18n.ts and rename `my-widget` everywhere.
// Traditional Chinese is generated from zhCN: run `node scripts/generate-hant-regions.mjs` (repo root) after any change.
// `description` is what the owner reads in Settings → 模块: say what it does for them, in their words.
// Name an agent only as {{agent}} / {{agents}} (terms.test), with no space next to Chinese text.
export const zhCN = {
  "my-widget.title": "我的小组件",
  "my-widget.description": "这个模块做什么（设置 → 模块里显示）",
  "my-widget.widget": "我的小组件",
  "my-widget.widgetHint": "这个小组件显示什么（添加小组件菜单里显示）",
  "my-widget.label": "标题",
  "my-widget.rows": "最多显示几条",
  "my-widget.order": "排序",
  "my-widget.orderNewest": "最新的在前",
  "my-widget.orderName": "按名字",
  "my-widget.compact": "紧凑显示",
  "my-widget.empty": "还没有内容",
  "my-widget.count": "共 {n} 条",
};
declare module "../i18nCatalog" {
  interface ModuleMessages extends Messages {}
}
type Messages = typeof zhCN;

export const en: Record<keyof typeof zhCN, string> = {
  "my-widget.title": "My widget",
  "my-widget.description": "What this module does (shown in Settings → Modules)",
  "my-widget.widget": "My widget",
  "my-widget.widgetHint": "What this widget shows (shown in the Add widget menu)",
  "my-widget.label": "Title",
  "my-widget.rows": "Most rows shown",
  "my-widget.order": "Order",
  "my-widget.orderNewest": "Newest first",
  "my-widget.orderName": "By name",
  "my-widget.compact": "Compact",
  "my-widget.empty": "Nothing yet",
  "my-widget.count": "{n} in all",
};
