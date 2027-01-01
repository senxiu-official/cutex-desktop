// Desktop updates: Settings → 更新与诊断, its own page in 系统 right above 关于 (owner 2026-10-10; was
// a section of 通用). The nav dot shows when an update is ready.
import { updateButtonVisible, useUpdateStatus } from "../../lib/update";
import { ICONS } from "@cutex-desktop/ui-icons";
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const UpdatesPage = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.UpdatesPage));

function useUpdateBadge() {
  return updateButtonVisible(useUpdateStatus()) ? { dot: true } : null;
}

export default defineModule({
  id: "updater",
  titleKey: "updater.title",
  descriptionKey: "updater.description",
  // Required (owner 2026-12-09, with 已安装的运行时): the only way to update this desktop and reach its error logs.
  required: true,
  contributes: {
    "settings.page": [
      {
        id: "updater.page",
        page: "updates",
        group: "system",
        order: 250,
        icon: ICONS.refresh,
        titleKey: "updater.general.updates",
        source: "local",
        // This desktop's updates, not a host's cutex (that is 主机后端更新; review UI-04).
        hintKey: "settings.pageHint.updates",
        headerLink: { page: "backend", labelKey: "updater.backendLink" },
        useBadge: useUpdateBadge,
        Page: UpdatesPage,
        sections: [
          { anchor: "updates", titleKey: "updater.section.updates", keywords: ["updater.updateCheck", "updater.updateCheck.now", "updater.updateCheck.current", "updater.channel", "updater.channel.main", "updater.channel.release", "updater.source"] },
          { anchor: "diagnostics", titleKey: "updater.section.diagnostics", keywords: ["updater.errorLog", "updater.errorLog.open"] },
        ],
      },
    ],
  },
});
