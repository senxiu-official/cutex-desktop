export const zhCN = {
  "alarms.title": "闹钟",
  "alarms.description": "查看和取消{{agent}}设置的提醒",
  "alarms.statusTitle": "闹钟",
  "alarms.pending": "{n} 个待响",
  "alarms.next": "下次 {t}",
  "alarms.chip": "{n} · {t}",
  "alarms.recentOnly": "{n} 个已响",
  "alarms.recent": "已响 / 已取消 · {n}",
  "alarms.rel.now.future": "马上",
  "alarms.rel.now.past": "刚刚",
  "alarms.rel.min.future": "{n} 分钟后",
  "alarms.rel.min.past": "{n} 分钟前",
  "alarms.rel.hour.future": "{n} 小时后",
  "alarms.rel.hour.past": "{n} 小时前",
  "alarms.rel.day.future": "{n} 天后",
  "alarms.rel.day.past": "{n} 天前",
  "alarms.self": "给自己",
  "alarms.owner": "{{owner}}",
  "alarms.state.queued": "已交给消息队列",
  "alarms.queuedHint": "闹钟到时后，消息已排队。送达和已读状态尚未确认。可在「接下来」中处理。",
  "alarms.viewMessage": "查看这条消息",
  "alarms.messageNotFound": "未找到此闹钟的消息",
  "alarms.state.cancelled": "已取消",
  "alarms.state.retired_lost": "已清退（丢失）",
  "alarms.state.other": "其他状态（{state}）",
  "alarms.retiredBy": "{at} 由 {actor} 清退",
  "alarms.retiredUnknownActor": "未知",
  "alarms.retiredReason.queued_without_durable_bus_record": "消息曾交给队列，但队列没有保留记录。此闹钟不会再次发送该消息。",
  "alarms.retiredReason.other": "清退原因：{reason}",
  "alarms.cancel": "取消",
  "alarms.cancelConfirm": "再次选择「取消」以取消此闹钟",
  "alarms.alreadySent": "闹钟已经交给消息队列，不能再取消",
  "alarms.cancelFailed": "取消闹钟失败：{error}",
  "alarms.retrying": "发送失败，30 秒后重试：{error}",
  "alarms.unavailable": "读取闹钟失败",
} as const;

// Adds these keys to MessageKey (modules/i18nCatalog.ts collects the dictionary itself).
declare module "../i18nCatalog" {
  interface ModuleMessages extends Messages {}
}
type Messages = typeof zhCN;
