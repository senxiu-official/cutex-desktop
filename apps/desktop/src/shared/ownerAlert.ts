// Big alert window ("雷霆大提醒", main/ownerAlert.ts): the narrow contract between main and the alert
// page (src/renderer/owner-alert.html + preload/ownerAlert.ts). The page only ever sees the alert
// records main hands it and can only ack / reply / open those.
import type { OwnerNotifyLevel } from "@cutex-desktop/protocol";

/** Page → main (invoke). */
export const OWNER_ALERT_CHANNEL = "cutex-desktop:owner-alert";
/** Main → page: the full alert state, sent whenever it changes. */
export const OWNER_ALERT_STATE = "cutex-desktop:owner-alert:state";

import type { AppLocale } from "./locales";
import type { AlertDisplayPref, DisplayInfo } from "./alertDisplay";
import type { NotificationLevel } from "./notificationLevels";

export type OwnerAlertLocale = AppLocale;

export interface OwnerAlertItem {
  notificationId: string;
  agentId: string;
  agentName: string;
  level: OwnerNotifyLevel;
  text: string;
  createdAt: string;
  needsReply: boolean;
  delegation: string | null;
  job: string | null;
  /** Desktop host id the record came from (owner_notify alerts; multi-host: actions go to that host). */
  hostId?: string;
  /** Demo alert (CUTEX_DESKTOP_DEMO_OWNER_ALERT): actions only close it locally. */
  demo?: boolean;
  /**
   * `event`: an urgent event that is not an owner_notify record (notifications module, shell op
   * `eventAlert`): no reply; 知道了 only closes it here; 打开 shows the app at it. Absent = owner_notify.
   */
  kind?: "event";
  /** Event alerts: what happened (replaces 「给你的消息」). */
  title?: string;
  /** Rings when it arrives; absent = the state's `sound` (older owner_notify records: bigAlertSound). */
  sound?: boolean;
  /** The notification level cutex decided for the record (notification levels); the quick panel's channels are this level's. */
  notificationLevel?: NotificationLevel;
}

/** The methods of a level the alert's quick panel switches (saved to the host's 通知方式 table). */
export const QUICK_METHODS = ["desktop", "bigAlert", "phone", "sound"] as const;
export type QuickMethod = (typeof QUICK_METHODS)[number];

/**
 * The alert's quick panel (⚙): where the window shows (this device) and, for an owner_notify record of a host with
 * notification levels, its level's methods on that host. `methods` null: the host has no table to change (an event
 * alert, an older cutex, not connected).
 */
export interface OwnerAlertQuick {
  displays: DisplayInfo[];
  display: AlertDisplayPref;
  level: NotificationLevel | null;
  methods: Partial<Record<QuickMethod, { on: boolean; fixed: boolean }>> | null;
  phonePaired: boolean;
}

export interface OwnerAlertState {
  locale: OwnerAlertLocale;
  /** Play the chime when a new alert without its own `sound` arrives (settings ownerNotify.bigAlertSound; off when this device turned sound off). */
  sound: boolean;
  /** Oldest first. */
  alerts: OwnerAlertItem[];
}

export type OwnerAlertRequest =
  | { op: "state" }
  | { op: "ack"; notificationId: string }
  | { op: "reply"; notificationId: string; text: string }
  | { op: "open"; notificationId: string }
  | { op: "quick"; notificationId: string }
  | { op: "setDisplay"; display: AlertDisplayPref }
  | { op: "setMethod"; notificationId: string; method: QuickMethod; on: boolean }
  | { op: "openSettings"; notificationId?: string };

export type OwnerAlertResult = { ok: true } | { ok: false; message: string };

/** `window.ownerAlert` in the alert page (preload/ownerAlert.ts). */
export interface OwnerAlertBridge {
  state(): Promise<OwnerAlertState>;
  onState(listener: (state: OwnerAlertState) => void): void;
  ack(notificationId: string): Promise<OwnerAlertResult>;
  reply(notificationId: string, text: string): Promise<OwnerAlertResult>;
  open(notificationId: string): Promise<OwnerAlertResult>;
  /** The quick panel's state for the alert shown. */
  quick(notificationId: string): Promise<OwnerAlertQuick>;
  setDisplay(display: AlertDisplayPref): Promise<OwnerAlertQuick | OwnerAlertResult>;
  setMethod(notificationId: string, method: QuickMethod, on: boolean): Promise<OwnerAlertQuick | OwnerAlertResult>;
  /** 全部设置…: the app window opens Settings › 通知 at the shown alert's host and event (none: the page). */
  openSettings(notificationId?: string): Promise<OwnerAlertResult>;
}

/** Where 全部设置… lands (shell command `notifySettings`): the alert's host and event, or an event alert's key. */
export interface NotifySettingsShellTarget {
  hostId?: string;
  event?: string;
  /** An event alert's delivery key: the renderer knows its host and event. */
  alertKey?: string;
}

const EVENT_ALERT_PREFIX = "evt:";

/** The settings target of an alert: owner_notify → its host and `ownerNotify.<level>` (or needsReply); event → its key. */
export function alertSettingsTarget(alert: OwnerAlertItem | undefined): NotifySettingsShellTarget {
  if (!alert || alert.demo) return {};
  if (alert.kind === "event") return alert.notificationId.startsWith(EVENT_ALERT_PREFIX) ? { alertKey: alert.notificationId.slice(EVENT_ALERT_PREFIX.length) } : {};
  const event = alert.needsReply ? "ownerNotify.needsReply" : `ownerNotify.${alert.level}`;
  return { ...(alert.hostId ? { hostId: alert.hostId } : {}), event };
}

const TARGET_HOST = /^[A-Za-z0-9._:@-]{1,160}$/;
const TARGET_EVENT = /^[A-Za-z0-9._-]{1,120}$/;

/** A shell command target from IPC: only well-formed ids pass (anything else is dropped, the page opens). */
export function sanitizeNotifySettingsTarget(raw: unknown): NotifySettingsShellTarget | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const v = raw as Record<string, unknown>;
  const out: NotifySettingsShellTarget = {};
  if (typeof v.hostId === "string" && TARGET_HOST.test(v.hostId)) out.hostId = v.hostId;
  if (typeof v.event === "string" && TARGET_EVENT.test(v.event)) out.event = v.event;
  if (typeof v.alertKey === "string" && TARGET_HOST.test(v.alertKey)) out.alertKey = v.alertKey;
  return Object.keys(out).length ? out : undefined;
}

export const OWNER_ALERT_SIZE = { width: 560, height: 340 } as const;
