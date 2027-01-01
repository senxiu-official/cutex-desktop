// 构筑 (Loadout; owner 2026-12-14, named 2026-12-18; G management v1, shared/workModes.ts). Per project on its host:
// saved loadouts — who may wake or delegate to whom, how each receives, isolation — and the one in use. The host decides
// every outcome; this module sends intents and renders what the host returns (store.ts).
// Only where the host advertises `workModesV1` (main maps it to `work-modes-v1`; main also refuses every call
// without it): a host without the capability shows none of it and is never asked.
// - 项目 › 构筑 (`project.tab`, after 委托): the head with 切换, 规则 and 历史 (Page.tsx);
// - the 项目 page's title bar: the loadout in use with the same 切换 (Chip.tsx, lib/projectHeadExtras);
// - 项目 › 设置: one line pointing to the page (SettingsLink.tsx).
import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";
import { setProjectHeadExtra } from "../../lib/projectHeadExtras";
import { setProjectTabBefore } from "../../lib/projectPages";
import { WORK_MODES_FEATURE } from "../../../../shared/workModes";
import { defineModule } from "../slots";
import { WorkModesChip } from "./Chip";
import { WORK_MODES_MODULE, WORK_MODES_SETTINGS_TAB, WORK_MODES_TAB } from "./ids";

const WorkModesPage = lazyPage(() => import("./Page").then((m) => m.WorkModesPage));
const WorkModesSettingsLink = lazyPage(() => import("./SettingsLink").then((m) => m.WorkModesSettingsLink));

const needs = { capabilities: [WORK_MODES_FEATURE] } as const;

// After 委托, before 项目通信 (else before 成果; owner-approved design §1).
setProjectTabBefore(WORK_MODES_TAB, ["communications", "artifacts", "services", "memory"]);
setProjectHeadExtra(WORK_MODES_MODULE, WorkModesChip);

export default defineModule({
  id: WORK_MODES_MODULE,
  titleKey: "work-modes.title",
  descriptionKey: "work-modes.description",
  defaultEnabled: true,
  requires: needs,
  contributes: {
    "project.tab": [
      { id: "work-modes.tab", tab: WORK_MODES_TAB, order: 20, titleKey: "work-modes.tab", icon: ICONS.steps, requires: needs, Body: WorkModesPage },
      { id: "work-modes.settings", tab: WORK_MODES_SETTINGS_TAB, order: 92, titleKey: "work-modes.settingsLink.title", requires: needs, Body: WorkModesSettingsLink },
    ],
  },
});
