// Words for 消息浮窗 (module message-popout): the 在浮窗中打开 action on messages, the popout window (components/MessagePopouts)
// and its settings card (./Settings.tsx).
export const zhCN = {
  "message-popout.title": "消息浮窗",
  "message-popout.description": "在消息的操作栏和右键菜单里加「在浮窗中打开」：把一条消息放进单独的小窗口，显示和对话里一样。",
  "message-popout.open": "在浮窗中打开",
  "message-popout.openInfo": "在单独的小窗口里显示这条消息。点链接或卡片，在主窗口打开。",
  "message-popout.titleAgent": "{name} 的回复",
  "message-popout.titleUser": "发给 {name} 的消息",
  "message-popout.missing": "这条消息已不在对话里，可能已被回退。",
  "message-popout.settings": "消息浮窗",
  "message-popout.reuse": "复用已打开的浮窗",
  "message-popout.reuse.info": "开启：再打开一条消息时，换掉已打开浮窗里的内容并把它移到前台。关闭：每次都开一个新窗口，最多同时 8 个。",
  "message-popout.display": "浮窗位置",
  "message-popout.display.info": "跟随当前窗口：在你正在使用的 Cutex 窗口所在的显示器中央打开。上次的位置：在上一个浮窗关闭或移动后的位置打开。选中的显示器未连接时，按跟随当前窗口打开。",
  "message-popout.display.follow": "跟随当前窗口",
  "message-popout.display.primary": "主显示器",
  "message-popout.display.last": "上次的位置",
};

// Adds these keys to MessageKey (modules/i18nCatalog.ts collects the dictionary itself).
declare module "../i18nCatalog" {
  interface ModuleMessages extends Messages {}
}
type Messages = typeof zhCN;
