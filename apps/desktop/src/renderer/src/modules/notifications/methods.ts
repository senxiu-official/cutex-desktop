// The built-in device methods (`notify.method` slot items): desktop notification, sound, big alert.
// In Electron the desktop notification and the big alert run in main (shell ops `notify` /
// `eventAlert`: they work while the window is hidden to the tray); in the browser preview the desktop
// notification is a web Notification and there is no big alert window (unsupported).
import { APP_NAME } from "../../../../shared/brand";
import { bridge } from "../../bridge";
import { chimeSupported, playChime } from "../../lib/chime";
import { runClick } from "../../lib/notifyEvents";
import { retractMatches, type RetractRequest } from "../../../../shared/notificationLevels";
import type { NotifyDelivery, NotifyMethodAvailability, NotifyMethodItem } from "../slots";

/** Electron `Notification.isSupported()` from the shell state (true until it is known). */
let mainSupported = true;
/**
 * Whether this run may alert outside its window (main/osAlerts.ts; false in an agent's side instance). The mock
 * preview never does: a QA harness can load it in a bare Electron window, where web notifications are granted and
 * land in the owner's notification centre as 「Electron」, and the chime plays on the owner's speakers.
 */
const isMockBridge = typeof window !== "undefined" && window.__cutexMockBridge === true;
let osAlerts = !isMockBridge;


/** Read what main can do (module activation). */
export async function loadMethodSupport(): Promise<void> {
  try {
    const state = await bridge.shell?.state();
    if (state) {
      mainSupported = state.notificationsSupported !== false;
      osAlerts = !isMockBridge && state.osAlerts !== false;
    }
  } catch {
    // keep the last value
  }
}

function webPermission(): NotifyMethodAvailability {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "granted") return "ok";
  return Notification.permission === "denied" ? "unsupported" : "needsPermission";
}

/** Web notifications shown in the preview (closed by a retract); bounded. */
const webShown = new Map<string, Notification>();

function webNotify(n: NotifyDelivery): void {
  const shown = new Notification(n.title, { body: n.body, tag: n.key, silent: true });
  shown.onclick = () => {
    window.focus();
    runClick(n.key);
  };
  webShown.delete(n.key);
  webShown.set(n.key, shown);
  while (webShown.size > 50) webShown.delete(webShown.keys().next().value as string);
}

/**
 * The owner handled it in the app: main closes the event big alerts and desktop notifications it
 * names (and owner_notify big alerts of closed records); the preview closes its web notifications.
 */
export function retractDelivered(retract: RetractRequest): void {
  void bridge.shell?.retractAlerts?.(retract).catch(() => {});
  for (const [key, shown] of [...webShown]) {
    if (!retractMatches(key, retract)) continue;
    webShown.delete(key);
    shown.close();
  }
}

export const desktopMethod: NotifyMethodItem = {
  id: "notifications.desktop",
  order: 100,
  method: "desktop",
  titleKey: "notifications.method.desktop",
  available: () => (!osAlerts ? "unsupported" : bridge.shell?.notify ? (mainSupported ? "ok" : "unsupported") : webPermission()),
  requestPermission: async () => {
    if (osAlerts && !bridge.shell?.notify && typeof Notification !== "undefined") await Notification.requestPermission();
  },
  deliver: (n) => {
    if (!osAlerts) return;
    // 紧急: on Windows 11 an important notification, which Do Not Disturb lets through when the owner allows it (main/notifications.ts).
    if (bridge.shell?.notify) void bridge.shell.notify({ key: n.key, title: n.title, body: n.body, ...(n.level === "urgent" ? { urgent: true } : {}) });
    else if (webPermission() === "ok") webNotify(n);
  },
};

export const soundMethod: NotifyMethodItem = {
  id: "notifications.sound",
  order: 200,
  method: "sound",
  titleKey: "notifications.method.sound",
  available: () => (osAlerts && chimeSupported() ? "ok" : "unsupported"),
  deliver: (n) => {
    if (osAlerts) playChime(n.level === "urgent");
  },
};

export const bigAlertMethod: NotifyMethodItem = {
  id: "notifications.bigAlert",
  order: 300,
  method: "bigAlert",
  titleKey: "notifications.method.bigAlert",
  available: () => (osAlerts && bridge.shell?.eventAlert ? "ok" : "unsupported"),
  deliver: (n) => {
    if (osAlerts) void bridge.shell?.eventAlert?.({ key: n.key, agentId: n.agentId, agentName: n.agentName ?? APP_NAME, title: n.eventTitle || n.title, text: n.body, sound: n.sound });
  },
};
