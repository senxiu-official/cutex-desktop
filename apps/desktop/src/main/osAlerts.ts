// This run's rule for alerts outside its window (shared/osAlerts.ts), read once at startup: a side instance (an agent's
// isolated or QA run) shows no OS notification, opens no 置顶提醒窗, plays no sound (the renderer reads it from the
// shell state) and does not flash the taskbar.
import { osAlertsAllowed } from "../shared/osAlerts";

export const OS_ALERTS: boolean = osAlertsAllowed(process.env);

/** flashFrame, unless this run may not alert (stopping a flash always goes through). */
export function flashFrame(win: { flashFrame?(flag: boolean): void }, on: boolean): void {
  if (on && !OS_ALERTS) return;
  win.flashFrame?.(on);
}
