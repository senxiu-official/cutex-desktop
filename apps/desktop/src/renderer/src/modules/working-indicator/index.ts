// 工作中提示 (optional, default off; owner 2026-12-15): while an agent works, the timeline's working line (the busy dots and
// 工作中 / 运行命令 … at the bottom of the conversation) shows the owner's own line and animation instead, like a game's
// loading caption (「少女祈祷中…」 is one preset). Only the idea is borrowed: no game's art, font or sound.
// - `timeline.workingIndicator` (contract 1.38, docs/desktop-modules.md §35): the look; waits for the owner, quiet
//   spells, a held agent and retries stay the core's;
// - its own page under 模块 (模块 → 工作中提示 → 设置): lines, order, animation, subtitle, preview. This device only.
// Off: the line is exactly the core's.
import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";
import { defineModule } from "../slots";
import { ModuleWorkingIndicator } from "./Indicator";
import { WORKING_INDICATOR_MODULE, WORKING_INDICATOR_PAGE } from "./model";

// Loaded on first open (lib/lazyPage).
const SettingsPage = lazyPage(() => import("./Settings").then((m) => m.WorkingIndicatorSettingsPage));

export default defineModule({
  id: WORKING_INDICATOR_MODULE,
  titleKey: "working-indicator.title",
  descriptionKey: "working-indicator.description",
  defaultEnabled: false,
  contributes: {
    "timeline.workingIndicator": [{ id: "working-indicator.line", Indicator: ModuleWorkingIndicator }],
    // A detail page under 模块 (no nav row; moduleSettingsRoute opens it from the module row), like the status capsule.
    "settings.page": [{ id: "working-indicator.page", page: WORKING_INDICATOR_PAGE, group: "app", order: 915, navParent: "modules", icon: ICONS.waiting, titleKey: "working-indicator.title", source: "local", hintKey: "working-indicator.pageHint",
      sections: [
        { anchor: "working-indicator-text", titleKey: "working-indicator.text", keywords: ["working-indicator.lines", "working-indicator.order"] },
        { anchor: "working-indicator-look", titleKey: "working-indicator.look", keywords: ["working-indicator.style", "working-indicator.subtitle"] },
      ],
      Page: SettingsPage }],
  },
});
