// Core notifications (docs/research/notification-levels.md; contract 1.3 `notify.method`, §17): the
// host's two tables live in cutex (event → level, level → method); this module executes them on this
// device. It owns Settings → 应用 → 通知 and contributes the device methods desktop notification /
// sound / big alert. Locked: the shell and the owner-notify store report through lib/notifyEvents.
import { NOTIFICATION_LEVELS_FEATURE } from "../../../../shared/notificationLevels";
import { ICONS } from "@cutex-desktop/ui-icons";
import { defineModule } from "../slots";
import { bigAlertMethod, desktopMethod, soundMethod } from "./methods";
import { startNotifications } from "./runtime";
import { lazyPage } from "../../lib/lazyPage";
import { OWNER_NOTIFY_AGENTS_SUB } from "../../lib/notifyTargets";

// Loaded on first open (lib/lazyPage).
const NotificationsPage = lazyPage(() => import("./NotificationsPage").then((m) => m.NotificationsPage));
const AdvancedRulesPage = lazyPage(() => import("./NotificationsPage").then((m) => m.AdvancedRulesPage));
const OwnerNotifyAgentsPage = lazyPage(() => import("../../components/settings/OwnerNotifySettings").then((m) => m.OwnerNotifyAgentsPage));

const HOST = { capabilities: [NOTIFICATION_LEVELS_FEATURE] } as const;

export default defineModule({
  id: "notifications",
  titleKey: "notifications.title",
  descriptionKey: "notifications.description",
  required: true,
  contributes: {
    "settings.page": [
      {
        id: "notifications.settings",
        page: "notifications",
        group: "app",
        order: 600,
        icon: ICONS.notification,
        titleKey: "notifications.page",
        source: null,
        hintKey: "settings.pageHint.notifications",
        Page: NotificationsPage,
        // The host part (SettingsHostPart) holds every card but 本设备's and the settings.section items.
        hostPart: true,
        // Reorganised (owner 2026-12-07): 本机提醒, 回合完成, 主人通知 / services, and 高级规则 (sub-page) with the
        // 通知方式 matrix and the other events' levels. Old `levels` / `events` links land on the sub-page.
        sections: [
          { anchor: "device", titleKey: "notifications.device.title", keywords: ["notifications.device.permission", "notifications.method.desktop", "notifications.method.sound", "notifications.method.bigAlert", "notifications.device.test.desktop", "notifications.device.quota"] },
          { anchor: "turns", titleKey: "notifications.turns.title", keywords: ["notifications.ev.turn.owner.completed", "notifications.ev.turn.other.completed", "notifications.turns.markOnly"], requires: HOST, part: "host" },
          { anchor: "safetyBlock", titleKey: "notifications.safetyBlock.title", keywords: ["notifications.safetyBlock.remind"], requires: HOST, part: "host" },
          { anchor: "levels", titleKey: "notifications.matrix.title", keywords: ["notifications.advanced.title", "notifications.preset", "notifications.method.desktop", "notifications.method.sound", "notifications.method.bigAlert", "notifications.method.phone", "notifications.level.urgent", "notifications.level.inform"], requires: HOST, part: "host" },
          { anchor: "events", titleKey: "notifications.events.title", keywords: ["notifications.advanced.title", "notifications.eventPreset.default"], requires: HOST, part: "host" },
        ],
        subPages: {
          advanced: { titleKey: "notifications.advanced.title", hintKey: "notifications.advanced.hint", Page: AdvancedRulesPage, anchors: ["levels", "events"] },
          // 主人通知 › 单独设置的智能体 (owner 2026-12-11); its row shows only on a host with owner-notify-agent-allowlist.
          [OWNER_NOTIFY_AGENTS_SUB]: { titleKey: "owner-notify.agents.title", hintKey: "owner-notify.agents.hint", Page: OwnerNotifyAgentsPage, anchors: ["owner-notify-agents"] },
        },
      },
    ],
    "notify.method": [desktopMethod, soundMethod, bigAlertMethod],
  },
  activate: (ctx) => startNotifications(ctx),
});
