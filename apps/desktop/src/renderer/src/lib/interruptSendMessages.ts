// Words for 打断并发送 with several 插话 (lib/inputLedger/interruptSelection; cutex interrupt-send-many-v1). Tips and
// notices only: no new Next Up state, label or button. Owner-approved 2026-11-20 (zh-CN / en / zh-Hant); the record is
// docs/design/next-up-registry.md 三之四 (change log 2.4).
export const zhCN = {
  "interruptSend.oneTip": "中断当前回合，马上发这条",
  "interruptSend.manyTip": "中断当前回合，马上发这 {n} 条插话",
  "interruptSend.manyUnsupported": "对方运行时还不能一次发多条插话，没有中断",
  "interruptSend.oneAtATime": "这台主机一次只能打断并发送一条插话，请在行上选",
  "interruptSend.notSubmitted": "这批未发送，原因见各行",
  "interruptBatch.waitBusy": "这批等对方空下来后一起发",
  "interruptBatch.waitPlan": "这批等对方退出计划模式后一起发",
  "interruptBatch.groupIncomplete": "同批有消息已不在，其余未发送，可逐条重新发送",
  "interruptBatch.historyUnavailable": "读不到对方历史，这批未发送",
  "interruptBatch.recoveryRequired": "对方需先恢复，这批未发送",
  "interruptBatch.hookBlocked": "被对方的钩子拦截，这批未发送",
  "interruptBatch.notSentOther": "这批未发送：{reason}",
  "interruptBatch.heldOther": "这批暂缓发送",
  "interruptBatch.retryBlocked": "可能已接收，不能重新发送，只能放弃",
  "interruptBatch.retryTip": "确定未发送过，用原消息重新发送一次",
  "interruptSend.tooMany": "未读插话太多（超过 {max} 条），没有中断",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "interruptSend.oneTip": "Interrupt the current turn and send this now",
  "interruptSend.manyTip": "Interrupt the current turn and send these {n} steers now",
  "interruptSend.manyUnsupported": "The runtime can't send several steers at once yet; nothing was interrupted",
  "interruptSend.oneAtATime": "This host interrupts and sends one steer at a time; pick it on its row",
  "interruptSend.notSubmitted": "The batch wasn't sent; see each row",
  "interruptBatch.waitBusy": "This batch goes together once the {{agent}} is free",
  "interruptBatch.waitPlan": "This batch goes together once the {{agent}} leaves plan mode",
  "interruptBatch.groupIncomplete": "Part of the batch is gone; the rest weren't sent — resend each",
  "interruptBatch.historyUnavailable": "Couldn't read the {{agent}}'s history; the batch wasn't sent",
  "interruptBatch.recoveryRequired": "The {{agent}} needs recovery first; the batch wasn't sent",
  "interruptBatch.hookBlocked": "Stopped by the {{agent}}'s hook; the batch wasn't sent",
  "interruptBatch.notSentOther": "The batch wasn't sent: {reason}",
  "interruptBatch.heldOther": "The batch is held",
  "interruptBatch.retryBlocked": "May already be taken; can't resend, only dismiss",
  "interruptBatch.retryTip": "Definitely not sent; sends the original once",
  "interruptSend.tooMany": "Too many unread steers (over {max}); nothing was interrupted",
};
