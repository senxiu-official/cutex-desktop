// How agent messages (owner_notify) alert the owner, as one choice on the tool's card (owner 2026-12-09): 安静 / 推荐 /
// 全部, else 自定义. cutex has no preset for these messages alone (its 安静 / 推荐 / 全部 are the whole 通知方式
// matrix), so a choice here is the levels of the 主人通知 event rows, written like the rows on 高级规则 do:
// 推荐 drops every explicit level (cutex's recommendation), the others save the level per row, where a level equal to the
// recommendation is saved as none (pickedLevelValue). The shown choice is read back from the rows' levels.
import { pickedLevelValue, recommendedLevel, type NotificationLevel, type NotificationLevelsPatch, type NotificationLevelsView } from "../../../../shared/notificationLevels";

export const OWNER_NOTIFY_PRESETS = ["quiet", "default", "all"] as const;
export type OwnerNotifyPreset = (typeof OWNER_NOTIFY_PRESETS)[number] | "custom";

/** The level per row of 安静 and 全部; rows not listed (a newer cutex's) keep theirs. */
const LEVELS: Record<"quiet" | "all", Record<string, NotificationLevel>> = {
  // Only what the agent marked Urgent, or a message asking for a reply, comes to 需要你; the rest is in the conversation only.
  quiet: { "ownerNotify.info": "record", "ownerNotify.attention": "record", "ownerNotify.urgent": "needsYou", "ownerNotify.needsReply": "needsYou", "ownerNotify.rateLimited": "record" },
  // Each message at the level the agent marked; over the hourly limit still informs.
  all: { "ownerNotify.info": "inform", "ownerNotify.attention": "needsYou", "ownerNotify.urgent": "urgent", "ownerNotify.needsReply": "needsYou", "ownerNotify.rateLimited": "inform" },
};

type View = Pick<NotificationLevelsView, "events" | "eventPresets" | "settings">;

const ownerEvents = (view: View) => view.events.filter((e) => e.module === "ownerNotify");

/** The choice the 主人通知 rows' levels make (自定义 when they match none). */
export function ownerNotifyPreset(view: View): OwnerNotifyPreset {
  const events = ownerEvents(view);
  if (events.length === 0) return "default";
  if (events.every((e) => e.level === (recommendedLevel(view, e.id) ?? e.level))) return "default";
  for (const id of ["quiet", "all"] as const) {
    const known = events.filter((e) => e.id in LEVELS[id]);
    if (known.length > 0 && known.every((e) => e.level === LEVELS[id][e.id])) return id;
  }
  return "custom";
}

/** The PATCH for a choice: every 主人通知 row's level (none = the recommendation). */
export function ownerNotifyPresetPatch(view: View, preset: (typeof OWNER_NOTIFY_PRESETS)[number]): NotificationLevelsPatch {
  const levels: Record<string, NotificationLevel | null> = {};
  for (const e of ownerEvents(view)) {
    if (preset === "default") levels[e.id] = null;
    else if (e.id in LEVELS[preset]) levels[e.id] = pickedLevelValue(view, e.id, LEVELS[preset][e.id]!);
  }
  return { events: { levels } };
}
