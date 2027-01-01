// 项目可用 Profile (owner 2026-12-15; host capability `project-profile-scope-v1`, contract
// .claude/reports/project-profile-scope-contract-20261215.md). 项目 › 设置 › 可用 Profile: which of the host's Profiles the
// project's members may use (none ticked: no limit) and the project's default. The tags elsewhere (项目成员, 新建智能体,
// 换 Profile) are the app's own (components/ProfileScopeTag, lib/profileScope). A host without the capability: none of it.
import { lazyPage } from "../../lib/lazyPage";
import { PROJECT_PROFILE_SCOPE_FEATURE } from "@cutex-desktop/cutex-client/profileScope";
import { defineModule } from "../slots";
import { PROFILE_SCOPE_MODULE, PROFILE_SCOPE_SETTINGS_TAB } from "./ids";

const ProfileScopeEditor = lazyPage(() => import("./Editor").then((m) => m.ProfileScopeEditor));

export default defineModule({
  id: PROFILE_SCOPE_MODULE,
  titleKey: "profile-scope.title",
  descriptionKey: "profile-scope.description",
  defaultEnabled: true,
  contributes: {
    "project.tab": [
      { id: "profile-scope.settings", tab: PROFILE_SCOPE_SETTINGS_TAB, order: 92, titleKey: "profile-scope.title", requires: { capabilities: [PROJECT_PROFILE_SCOPE_FEATURE] }, Body: ProfileScopeEditor },
    ],
  },
});
