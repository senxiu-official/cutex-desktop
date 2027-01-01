// English strings of ./i18n.ts, apart from the zh-CN source so they stay out of the entry chunk.
import type { zhCN } from "./i18n";

export const en: Record<keyof typeof zhCN, string> = {
  "quota-alerts.title": "Quota alerts",
  "quota-alerts.description": "Whether the host sends quota alerts (\"runs out around HH:MM\") to the {{Director}} and {{agents}}: always, for a window turned on for this cycle, or never (the default). The usage panel and your own notices are not affected.",
  "quota-alerts.section": "Quota alerts to {{agents}}",
  "quota-alerts.info": "The host estimates when a quota runs out from recent use and alerts the {{Director}} and {{agents}} (\"runs out around HH:MM\"). This only decides whether those alerts are sent; the usage panel, forecasts and your own notices stay as they are. Saved on the host, for all its accounts.",
  "quota-alerts.mode.label": "Sending",
  "quota-alerts.mode.always": "Always",
  "quota-alerts.mode.thisCycle": "This cycle, when turned on",
  "quota-alerts.mode.off": "Off",
  "quota-alerts.mode.alwaysHint": "Alerts for every quota window that meets the conditions",
  "quota-alerts.mode.thisCycleHint": "Alerts only for windows with \"Alert this cycle\" on; it turns off when the cycle ends",
  "quota-alerts.mode.offHint": "No quota alerts (the default)",
  "quota-alerts.where": "Turn on \"Alert this cycle\" for a window under Usage › Quota (with All hosts, pick a host first) or an account's Quota. Changing how alerts are sent turns those off.",
  "quota-alerts.other": "Currently another mode ({code})",
  "quota-alerts.unknown": "Status unknown ({code})",
  "quota-alerts.failed": "Not changed: {reason}",
  "quota-alerts.modeChanged": "Changed elsewhere; read again",
  "quota-alerts.modeChangedUnread": "Changed elsewhere, but it could not be read again ({code})",
  "quota-alerts.modeChangedNotRead": "Changed elsewhere",
};
