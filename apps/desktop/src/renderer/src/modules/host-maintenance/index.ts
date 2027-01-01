// 维护升级 (owner 2026-12-10; cutex maintenance-mode-v1, desktop part of stage 4): a host-wide maintenance upgrade —
// pause every agent, switch to a verified backend build, bring them back in two stages. This module adds
// - the card on Settings → 后端更新 (above the update cards): the running / last operation, starting one on a verified
//   plan, and each agent's maintenance permissions (owner only);
// - a tray button while an operation runs on any host (it opens the card);
// - the owner's start / drainTimedOut / finished notices through the app's notification entry (no window of its own).
// Hidden on a cutex without the capability, and for non-owner connections (shared/users OWNER_ONLY_CAPABILITIES).
import { HOST_MAINTENANCE_FEATURE } from "../../../../shared/hostMaintenance";
import { HOST_UPGRADE_FEATURE } from "../../../../shared/hostUpgrade";
import { lazyPage } from "../../lib/lazyPage";
import { defineModule } from "../slots";
import { GRANTS_ANCHOR, MAINTENANCE_ANCHOR } from "./open";
import { MaintenanceTrayButton } from "./MaintenanceTray";
import { isMaintenanceTool } from "../../lib/toolHistoryTitle";
import { MaintenanceToolRow } from "./MaintenanceToolRow";
import { startMaintenanceSync } from "./store";

const MaintenanceSection = lazyPage(() => import("./MaintenanceSection").then((m) => m.MaintenanceSection));
const HOST = { capabilities: [HOST_MAINTENANCE_FEATURE] } as const;

export default defineModule({
  id: "host-maintenance",
  titleKey: "host-maintenance.title",
  descriptionKey: "host-maintenance.description",
  // Required with 后端更新 (owner 2026-12-09): the owner's only control over a host-wide pause.
  required: true,
  activate: (ctx) => startMaintenanceSync(ctx),
  contributes: {
    "timeline.tool": [{ id: "host-maintenance.tool", order: 441, match: isMaintenanceTool, Row: MaintenanceToolRow }],
    "settings.section": [
      {
        id: "host-maintenance.section", page: "backend", order: 10, titleKey: "host-maintenance.title", requires: HOST,
        keywords: ["host-maintenance.grants.title", "host-maintenance.start.button"],
        sections: [
          { anchor: MAINTENANCE_ANCHOR, titleKey: "host-maintenance.title", keywords: ["host-maintenance.start.button"], hiddenWith: { capabilities: [HOST_UPGRADE_FEATURE] } },
          // 升级主机 hosts: the start moved into that card; the agents' permissions stay here under their own name.
          { anchor: GRANTS_ANCHOR, titleKey: "host-maintenance.grants.title" },
        ],
        // The nav row follows the cards actually shown (no 维护升级 entry on a 升级主机 host with nothing running).
        navByCards: true,
        Section: MaintenanceSection,
      },
    ],
    "tray.entry": [{ id: "host-maintenance.tray", order: 5, Button: MaintenanceTrayButton }],
  },
});
