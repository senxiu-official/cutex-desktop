// English strings of ./i18n.ts, apart from the zh-CN source so they stay out of the entry chunk: they load with the
// en catalog (i18n/index.tsx), only when the UI or a search needs English (0.2.0 beta perf audit, 2026-10-24).
import type { zhCN } from "./i18n";

export const en: Record<keyof typeof zhCN, string> = {
  "background-terminals.title": "Background terminals",
  "background-terminals.description": "View {{agents}}’ background terminals, check CPU and memory use, and terminate terminals",
  "background-terminals.statusTitle": "Background terminals",
  "background-terminals.count": "{n} terminals",
  "background-terminals.running": "Running",
  "background-terminals.started": "Started {time}",
  "background-terminals.startedUnknown": "Start time unavailable",
  "background-terminals.agentOutputOnly": "Output is available only in the corresponding conversation.",
  "background-terminals.output": "Output",
  "background-terminals.terminate": "Terminate process",
  "background-terminals.terminateAgain": "Select Terminate process again to confirm",
  "background-terminals.unconfirmed": "Outcome unconfirmed",
  "background-terminals.unconfirmedHint": "The {{agent}} disconnected. The terminal process status is unconfirmed. You can stop tracking it.",
  "background-terminals.stopTracking": "Stop tracking",
  "background-terminals.stopTrackingTip": "Removes this row on this device only. The terminal process is not terminated. A later status does not bring the row back.",
  "background-terminals.stoppedTracking": "Stopped tracking",
  "background-terminals.terminateOffline": "Unable to terminate the process: the {{agent}} disconnected",
};
