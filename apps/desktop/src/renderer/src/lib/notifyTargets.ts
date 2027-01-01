// Where a notification's settings are (owner 2026-12-07, notification settings reorganisation), without Settings
// or store imports: the notifications runtime records each delivery's host and event here, and the pure mapping
// from an event / a 通知中心 reason to its row on Settings › 通知 lives here (lib/notifySettingsNav opens it).
import type { NeedsYouReason } from "./agentAttention";

export interface NotifySettingsTarget {
  /** The host the notification came from (absent: the current Settings host). */
  hostId?: string;
  /** Its event id (`turn.owner.completed`, `ownerNotify.urgent`, …). */
  event?: string;
}

/** The 高级规则 sub-page of Settings › 通知 (modules/notifications subPages). */
export const NOTIFY_ADVANCED_SUB = "advanced";

/** The 单独设置的智能体 sub-page (主人通知 card; cutex owner-notify-agent-allowlist). */
export const OWNER_NOTIFY_AGENTS_SUB = "owner-notify-agents";

/** The events whose rows are on the first page (回合完成). 主人通知's levels are on 高级规则 (owner 2026-12-09). */
export const FIRST_PAGE_EVENTS: readonly string[] = ["turn.owner.completed", "turn.other.completed"];

/** A Claude Code safety check stopped a command (cutex claude-safety-grants); its switch is on the first page too. */
export const SAFETY_BLOCK_EVENT = "system.safetyBlock";

/** The 主人通知 rows on 高级规则 (the owner_notify card's 「这些消息怎么提醒你」 opens them). */
export const OWNER_NOTIFY_LEVELS_ANCHOR = "events-ownerNotify";

/** The anchor of one event's row (`settings-event-<id>`). */
export const eventAnchor = (event: string): string => `event-${event}`;

/** Where a target's row is: the page or the 高级规则 sub-page, and the anchor to reveal. */
export function notifySettingsPlace(event: string | undefined): { sub?: string; anchor?: string } {
  if (!event) return {};
  if (FIRST_PAGE_EVENTS.includes(event) || event === SAFETY_BLOCK_EVENT) return { anchor: eventAnchor(event) };
  return { sub: NOTIFY_ADVANCED_SUB, anchor: eventAnchor(event) };
}

/** The event a 通知中心 row waits on (its one reason), for the row's settings entry; undefined: the page. */
export function reasonEvent(reason: NeedsYouReason | undefined): string | undefined {
  switch (reason) {
    case "confirm":
    case "approval":
      return "native.approval";
    case "question":
      return "native.question";
    case "review":
      return "delegation.pendingReview";
    case "ownerReply":
      return "ownerNotify.needsReply";
    case "safetyBlock":
      return SAFETY_BLOCK_EVENT;
    default:
      return undefined;
  }
}

// The host and event of recent deliveries by key: the 置顶提醒窗 names only its alert's key when 「全部设置…」 is pressed.
const targets = new Map<string, NotifySettingsTarget>();
const MAX_TARGETS = 200;

/** Remember where a delivered notification's settings are (the latest 200). */
export function rememberNotifyTarget(key: string, target: NotifySettingsTarget): void {
  targets.delete(key);
  targets.set(key, target);
  if (targets.size > MAX_TARGETS) targets.delete(targets.keys().next().value!);
}

/** A delivered notification's host and event; null once forgotten or never delivered here. */
export function deliveredNotifyTarget(key: string): NotifySettingsTarget | null {
  return targets.get(key) ?? null;
}
