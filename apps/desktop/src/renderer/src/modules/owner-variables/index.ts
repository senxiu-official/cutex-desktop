// 主人变量 / Owner variables (owner 2026-12-15; host capability `owner-variables`, contract
// .claude/reports/owner-variables-contract-20261215.md). The owner sets values agents read with the read-only
// `owner_variable` tool instead of asking again; off by default, on for the whole host or per project (both kept on the host).
// - Settings › 主人变量 (the Settings host): the switches and every variable at the whole host's level;
// - 项目 › 设置 › 主人变量 (a part of 设置, lib/projectPages LANDS): the project's switch and its values;
// - the conversation's 变量 button (beside 备忘): what this agent reads, switched at its own level; its reminders;
// - the reminders in the timeline until received (timeline.turnAttachment); received ones and the owner_variable tool row
//   are the host's own rows (components/SystemNoticeRows, @cutex-desktop/cutex-client/toolRows).
// A host without the capability: none of it shows.
import { ICONS } from "@cutex-desktop/ui-icons";
import { OWNER_VARIABLES_FEATURE } from "@cutex-desktop/cutex-client/ownerVariables";
import { lazyPage } from "../../lib/lazyPage";
import { defineModule } from "../slots";
import { OWNER_VARIABLES_MODULE, OWNER_VARIABLES_PAGE, OWNER_VARIABLES_SETTINGS_TAB } from "./ids";
import { OwnerVariableNoticesAttachment, OwnerVariablesGutter, OwnerVariablesTrigger, useOwnerVariablesBadge } from "./Views";

const OwnerVariablesPage = lazyPage(() => import("./Views").then((m) => m.OwnerVariablesPage));
const OwnerVariablesProjectPart = lazyPage(() => import("./Views").then((m) => m.OwnerVariablesProjectPart));

const needs = { capabilities: [OWNER_VARIABLES_FEATURE] } as const;

export default defineModule({
  id: OWNER_VARIABLES_MODULE,
  titleKey: "owner-variables.title",
  descriptionKey: "owner-variables.description",
  defaultEnabled: true,
  contributes: {
    "settings.page": [{ id: "owner-variables.page", requires: needs, page: OWNER_VARIABLES_PAGE, group: "agents", order: 450, icon: ICONS.options, titleKey: "owner-variables.title", source: "host", hintKey: "owner-variables.pageHint",
      keywords: ["owner-variables.switch.host", "owner-variables.new"], Page: OwnerVariablesPage }],
    "project.tab": [
      { id: "owner-variables.settings", tab: OWNER_VARIABLES_SETTINGS_TAB, order: 92, titleKey: "owner-variables.title", requires: needs, Body: OwnerVariablesProjectPart },
    ],
    "conversation.gutter": [
      { id: "owner-variables.gutter", side: "left", anchor: "top", order: 97, dockMinWidth: 260, requires: needs, titleKey: "owner-variables.title", icon: ICONS.options, Trigger: OwnerVariablesTrigger, Body: OwnerVariablesGutter, useBadge: useOwnerVariablesBadge },
    ],
    "timeline.turnAttachment": [{ id: "owner-variables.notices", order: 250, requires: needs, Attachment: OwnerVariableNoticesAttachment }],
  },
});
