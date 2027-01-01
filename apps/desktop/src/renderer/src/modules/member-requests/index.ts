// 成员请示 (owner 2026-12-14; host capability `project-member-requests`, contract
// .claude/reports/member-requests-contract-20261214.md). Members — the operator included — ask their Director with
// `project_request` instead of delegating to it; the Director answers, declines, asks for details or coordinates.
// - 项目 › 委托 › 成员请示 (a part of the 委托 page, lib/projectPages LANDS): open and recent requests with the replies;
// - 项目 › 设置 › 成员请示（试行） (a part of 设置): the project's switch, kept on its host;
// - the Director's reply in a member's conversation: the host's row (components/SystemNoticeRows MemberRequestReplyRow).
// A host without the capability: none of it shows.
import { lazyPage } from "../../lib/lazyPage";
import { MEMBER_REQUESTS_FEATURE } from "@cutex-desktop/cutex-client/memberRequests";
import { defineModule } from "../slots";
import { MEMBER_REQUESTS_MODULE, MEMBER_REQUESTS_SETTINGS_TAB, MEMBER_REQUESTS_TAB } from "./ids";

const MemberRequestsPage = lazyPage(() => import("./Page").then((m) => m.MemberRequestsPage));
const MemberRequestsSwitch = lazyPage(() => import("./Switch").then((m) => m.MemberRequestsSwitch));

const needs = { capabilities: [MEMBER_REQUESTS_FEATURE] } as const;

export default defineModule({
  id: MEMBER_REQUESTS_MODULE,
  titleKey: "member-requests.title",
  descriptionKey: "member-requests.description",
  defaultEnabled: true,
  contributes: {
    "project.tab": [
      { id: "member-requests.tab", tab: MEMBER_REQUESTS_TAB, order: 330, titleKey: "member-requests.tab", requires: needs, Body: MemberRequestsPage },
      { id: "member-requests.settings", tab: MEMBER_REQUESTS_SETTINGS_TAB, order: 91, titleKey: "member-requests.switch.title", requires: needs, Body: MemberRequestsSwitch },
    ],
  },
});
