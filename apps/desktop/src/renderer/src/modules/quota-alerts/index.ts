// 额度提醒 (owner 2026-12-15; host capability `profile-quota-alert-mode-v1`, contract
// .claude/reports/quota-alert-mode-contract-20261215.md): whether the host sends the Director and agents its quota alerts
// (「约 HH:MM 用完」) — 始终发送 / 手动开启（本周期） / 不发送 (the default). One host-wide mode, a section of Settings › Profile.
// In 手动开启（本周期） mode the 本周期提醒 control beside each quota window (usage panel, a Profile's 额度) is core
// (components/QuotaAlertArm, lib/quotaAlerts): modules do not import one another; it follows this module's switch through
// lib/moduleSwitch. Module off, or a host without the capability: none of it.
import { lazyPage } from "../../lib/lazyPage";
import { QUOTA_ALERT_MODE_FEATURE } from "@cutex-desktop/cutex-client/quotaAlerts";
import { defineModule } from "../slots";

const QuotaAlertModeSection = lazyPage(() => import("./ModeSection").then((m) => m.QuotaAlertModeSection));

export default defineModule({
  // Also lib/quotaAlerts QUOTA_ALERTS_MODULE (the core rows follow this switch).
  id: "quota-alerts",
  titleKey: "quota-alerts.title",
  descriptionKey: "quota-alerts.description",
  defaultEnabled: true,
  requires: { capabilities: [QUOTA_ALERT_MODE_FEATURE] },
  contributes: {
    "settings.section": [
      {
        id: "quota-alerts.mode",
        page: "profiles",
        order: 120,
        titleKey: "quota-alerts.section",
        keywords: ["quota-alerts.mode.label", "quota-alerts.mode.always", "quota-alerts.mode.thisCycle", "quota-alerts.mode.off", "quota-alerts.title"],
        Section: QuotaAlertModeSection,
      },
    ],
  },
});
