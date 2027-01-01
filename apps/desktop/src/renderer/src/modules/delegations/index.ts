// 委托 (cutex agent-asks): the status category (step 2), the 委托 page and its sidebar entry with the
// needs-you count (step 3). On a cutex without asks the entry is greyed and the project page's 委托
// tab says the host has no delegations. A delegation ref (`delegation`, key = ask id) opens its detail
// on the right side (delegations.detail, DetailView.tsx).
// Timeline: only the delegate call (the 委托 card) is gated here; the other cutex agent-tool lines
// and the received ASK / results rows are core renderers in modules/conversation.
import { DELEGATION_REF_KIND } from "../../lib/delegationRefs";
import { ICONS } from "@cutex-desktop/ui-icons";
import { ASKS_FEATURE, delegateCallOf, isDelegateTool } from "../../lib/delegations";
import { isRunning } from "../../lib/workGroups";
import { DelegationCallRow } from "./TimelineRows";
import { pageTitle } from "../react";
import { defineModule } from "../slots";
import { DelegationsPage } from "./DelegationsPage";
import { DelegationsBody, DelegationsMeta, DelegationsStatusBar } from "./DelegationStatus";
import { useDelegationsBadge } from "./useDelegationsBadge";
import { useDelegationsStatus } from "./useDelegationsStatus";
import { DETAIL, DETAIL_GROUP, DETAIL_STATE_VERSION, detailKey, initDetail, parseDetailParams, restoreDetail, type DetailState } from "./detail";
import { DetailBody, useDetailTab } from "./DetailView";
import { openDelegationRef, useDelegationLink } from "./refTarget";
import { lazyPage } from "../../lib/lazyPage";
const TreePageRedirect = lazyPage(() => import("./UpgradeWorkspace").then(m => m.TreePageRedirect));
const DelegationMembersPart = lazyPage(() => import("./UpgradeWorkspace").then(m => m.DelegationMembersPart));
const DelegationReviewPart = lazyPage(() => import("./UpgradeWorkspace").then(m => m.DelegationReviewPart));

export default defineModule({
  id: "delegations",
  titleKey: "delegations.title",
  descriptionKey: "delegations.description",
  requires: { capabilities: [ASKS_FEATURE] },
  contributes: {
    "timeline.tool": [{ id: "delegations.tool", order: 100, match: isDelegateTool, Row: DelegationCallRow, standalone: (item) => !isRunning(item) && !!delegateCallOf(item)?.askId }],
    "conversation.status": [
      {
        id: "delegations.status",
        order: 500,
        titleKey: "delegations.statusTitle",
        defaultPlace: "both",
        useStatus: useDelegationsStatus,
        Meta: DelegationsMeta,
        Body: DelegationsBody,
        Bar: DelegationsStatusBar,
        icon: ICONS.delegation,
      },
    ],
    "nav.primary": [{ id: "delegations.nav", order: 500, icon: ICONS.delegation, titleKey: "delegations.nav", target: { page: "delegations.page" }, useBadge: useDelegationsBadge }],
    "main.page": [
      { id: "delegations.page", Page: DelegationsPage, useTitle: pageTitle("delegations.nav") },
      // The former 委托树 page (owner 2026-12-03: one project at a time, so the project page's 委托 replaces it); old
      // links and saved tabs open that page.
      { id: "delegations.treePage", Page: TreePageRedirect, useTitle: pageTitle("delegations.upgrade.tree.title") },
    ],
    // The project page's parts of the delegation upgrade (owner 2026-12-03): the tree's operations are on 委托 itself;
    // members' archive / retirement on 成员, run control and the routing policy on 设置 › 委托与审核 (lib/projectPages).
    "project.tab": [
      { id: "delegations.membersProject", tab: "delegation-members", order: 311, titleKey: "delegations.upgrade.members.pageTitle", Body: DelegationMembersPart, requires: { capabilities: ["delegation-tree-stop-v1"] } },
      { id: "delegations.reviewProject", tab: "delegation-review", order: 312, titleKey: "delegations.upgrade.review.title", Body: DelegationReviewPart, requires: { capabilities: ["delegation-tree-stop-v1"] } },
    ],
    // One delegation's detail on the right side (owner 2026-10-13: list clicks show it instead of
    // jumping to the timeline card; 跳到委托卡片 stays in the ⋯ / right-click menu).
    "side.component": [
      {
        id: DETAIL,
        titleKey: "delegations.detail",
        icon: ICONS.delegation,
        instances: "multi",
        // refTarget binds each open to the open agent (detail.ts detailOpenArgs); "host" = no agent open.
        defaultBinding: "host",
        transient: true,
        stateVersion: DETAIL_STATE_VERSION,
        placement: { home: DETAIL_GROUP, prefer: [{ containing: DETAIL }, { group: DETAIL_GROUP }] },
        parseParams: parseDetailParams,
        dedupeKey: detailKey,
        init: initDetail,
        restore: restoreDetail,
        toRef: (state: DetailState) => ({ key: detailKey(state), title: (state.title ?? state.askId).slice(0, 200), params: { askId: state.askId, ...(state.title ? { title: state.title } : {}) } }),
        fromRef: (params) => parseDetailParams({ ...params }),
        useTab: useDetailTab,
        Body: DetailBody,
      },
    ],
    "ref.target": [{ id: "delegations.ref", kind: DELEGATION_REF_KIND, role: "content", open: openDelegationRef, useLink: useDelegationLink }],
  },
});
