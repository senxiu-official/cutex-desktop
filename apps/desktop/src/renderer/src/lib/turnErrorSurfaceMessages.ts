// Turn-error surface (cutex `turn-error-surface`; components/TurnErrorSurface): the agent list badge and
// the conversation header banner for a session whose last turn failed (`activity.lastTurnError`).
export const zhCN = {
  "turnError.title": "上一回合失败",
  "turnError.withReason": "上一回合失败：{reason}",
  "turnError.repeatedWithReason": "连续 {n} 个回合失败：{reason}",
  "turnError.refreshTokenReused": "登录令牌刷新冲突。发送下一条消息时会重新尝试验证。",
  "turnError.unauthorized": "登录未通过验证；如果再次出现，可能需要重新登录",
  "turnError.unauthorizedRepeated": "登录验证未通过。请重新登录。",
  "turnError.view": "查看失败回合",
  "turnError.viewHint": "跳到失败的回合",
  "turnError.relogin": "重新登录",
  "turnError.reloginHint": "打开 Profile「{profile}」的账户设置",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "turnError.title": "The last turn failed",
  "turnError.withReason": "The last turn failed: {reason}",
  "turnError.repeatedWithReason": "{n} turns in a row failed: {reason}",
  "turnError.refreshTokenReused": "sign-in token refresh conflict. Authentication will be retried with the next message.",
  "turnError.unauthorized": "the sign-in was not accepted; if it repeats, the login may need renewing",
  "turnError.unauthorizedRepeated": "sign-in verification failed. Sign in again.",
  "turnError.view": "View failed turn",
  "turnError.viewHint": "Jump to the failed turn",
  "turnError.relogin": "Sign in again",
  "turnError.reloginHint": "Open the account settings of Profile “{profile}”",
};
