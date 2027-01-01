// Attention, notices, approvals, alarms, upgrade cards, agent lifecycle, sub-agents, terminals (state surfaces WP-D3 / WP-D6). Owner-approved wording 2026-11-17: .claude/agent-artifacts/state-surfaces-wording-proposal.md.
// W14 ownerNotify.state.awaitingReply; S11 runtime.* (start deadline, lib/runtimeStart); W13 agentLifecycle.* (lib/archiveWords).
export const zhCN = {
  "ownerNotify.state.awaitingReply": "已读，等你回复",
  "ownerNotify.state.awaitingReplyHint": "你已经看过这条通知，它还在等你回复。",
  "runtime.startingHint": "已请求启动，等运行时上线。{time} 前还没确认，会变成「启动未确认」。",
  "runtime.startUnconfirmed": "启动未确认",
  "runtime.startUnconfirmedHint": "{time} 开始启动，到现在还没确认运行时已上线。可以重新读取，或停止它。",
  "runtime.reread": "重新读取",
  "runtime.rereadHint": "重新读取这台主机上{{agent}}的状态。",
  "runtime.stopUnconfirmedHint": "发一个下线请求，只作用于现在这一代运行时；{time} 开始的那次启动不会被撤回。",
  "agentLifecycle.archivedRestorable": "已归档（可恢复）",
  "agentLifecycle.archivedRestorableHint": "这个{{agent}}已归档，可以恢复。",
  "agentLifecycle.permanentlyRetired": "已永久退役",
  "agentLifecycle.permanentlyRetiredHint": "此{{agent}}已永久退役，无法恢复。",
  "agentLifecycle.archiveConflict": "归档状态已变化，请刷新列表后重试。",
  "agentLifecycle.notDurable": "此{{agent}}未持久保存，无法恢复。",
};

export const en: Record<keyof typeof zhCN, string> = {
  "ownerNotify.state.awaitingReply": "Read; awaiting your reply",
  "ownerNotify.state.awaitingReplyHint": "You've seen this notice; it is still waiting for your reply.",
  "runtime.startingHint": "Start requested; waiting for the runtime to come online. If not confirmed by {time}, it becomes Start unconfirmed.",
  "runtime.startUnconfirmed": "Start unconfirmed",
  "runtime.startUnconfirmedHint": "The start began at {time} and the runtime hasn't been confirmed online since. Re-read, or stop it.",
  "runtime.reread": "Re-read",
  "runtime.rereadHint": "Read this host's {{agent}} states again.",
  "runtime.stopUnconfirmedHint": "Sends an offline request for the current runtime generation only; the start from {time} isn't withdrawn.",
  "agentLifecycle.archivedRestorable": "Archived (restorable)",
  "agentLifecycle.archivedRestorableHint": "This {{agent}} is archived and can be restored.",
  "agentLifecycle.permanentlyRetired": "Permanently retired",
  "agentLifecycle.permanentlyRetiredHint": "This {{agent}} is permanently retired and cannot be restored.",
  "agentLifecycle.archiveConflict": "The archive state has changed. Refresh the list and try again.",
  "agentLifecycle.notDurable": "This {{agent}} was not saved as a persistent session and cannot be restored.",
};
