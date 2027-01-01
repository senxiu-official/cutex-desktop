// 通知设置 deep links (owner 2026-12-07, notification settings reorganisation): every popup's settings entry
// (the 置顶提醒窗's ⚙ 「全部设置…」, the 通知中心's header and rows) opens Settings › 通知 on the host the
// notification came from, at the row of its event (lib/notifyTargets says where). The first page holds 回合完成;
// every other event's row (主人通知's too) is on the 高级规则 sub-page. Unknown or missing targets: the page itself.
import { useApp } from "../store";
import { deliveredNotifyTarget, notifySettingsPlace, type NotifySettingsTarget } from "./notifyTargets";
import { setSettingsHost } from "./settingsHost";
import { requestSettingsReveal } from "./settingsSearchView";

/** Opens Settings › 通知 at a notification's host and event row (lib/cleanupNav pattern). */
export function openNotifySettings(target: NotifySettingsTarget = {}): void {
  if (target.hostId) setSettingsHost(target.hostId);
  const { sub, anchor } = notifySettingsPlace(target.event);
  useApp.getState().openSettings("notifications", sub ? { sub } : undefined);
  if (anchor) requestSettingsReveal(anchor);
}

/**
 * The 置顶提醒窗's 「全部设置…」 (shell command `notifySettings`): an owner_notify alert names its host and
 * event; an event alert names its delivery key, looked up here. An older main sends neither: the page.
 */
export function openNotifySettingsFromAlert(target: { hostId?: string; event?: string; alertKey?: string } | undefined): void {
  const delivered = target?.alertKey ? deliveredNotifyTarget(target.alertKey) : null;
  openNotifySettings(delivered ?? { ...(target?.hostId ? { hostId: target.hostId } : {}), ...(target?.event ? { event: target.event } : {}) });
}
