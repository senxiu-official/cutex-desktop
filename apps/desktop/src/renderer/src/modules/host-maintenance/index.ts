// 维护升级 (owner 2026-12-10; cutex maintenance-mode-v1, desktop part of stage 4): a host-wide maintenance upgrade —
// pause every agent, switch to a verified backend build, bring them back in two stages. This module adds
// - the card on Settings → 后端更新 (above the update cards): the running / last operation, starting one on a verified
//   plan, and each agent's maintenance permissions (owner only);
// - a tray button while an operation runs on any host (it opens the card);
// - the owner's start / drainTimedOut / finished notices through the app's notification entry (no window of its own).
// Hidden on a cutex without the capability, and for non-owner connections (shared/users OWNER_ONLY_CAPABILITIES).
import { HOST_MAINTENANCE_FEATURE } from "../../../../shared/hostMaintenance";
import { lazyPage } from "../../lib/lazyPage";
import { defineModule } from "../slots";
import { MAINTENANCE_ANCHOR } from "./open";
import { MaintenanceTrayButton } from "./MaintenanceTray";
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
    "settings.section": [
      {
        id: "host-maintenance.section", page: "backend", order: 10, titleKey: "host-maintenance.title", requires: HOST,
        keywords: ["host-maintenance.grants.title", "host-maintenance.start.button"],
        sections: [{ anchor: MAINTENANCE_ANCHOR, titleKey: "host-maintenance.title", keywords: ["host-maintenance.start.button"] }],
        Section: MaintenanceSection,
      },
    ],
    "tray.entry": [{ id: "host-maintenance.tray", order: 5, Button: MaintenanceTrayButton }],
  },
});
