// 提及共享 · Mention grants v1 (owner 2026-11-28; design `.claude/reports/mention-grants-20261128.md` v2, contract
// `mention-grants-contract-20261128.md`). The composer side (the chip's access and its menu, the standalone-link paste,
// the @ list's categories, the send's checks) is core (cutex-client mentions/grantDraft, lib/mentionGrantStore,
// components/MentionGrant*); this module holds its strings, its preview mock and Settings → 协作 → 共享的访问 (a card in
// the security area with the list on a detail page under 协作). Required: a share made from the composer must always be
// visible and revocable. Everything is shown only on a host with `mention-grants-v1`; older hosts look as before.
import { defineModule } from "../slots";
import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";
import { GRANTS_ANCHOR, GRANTS_PAGE } from "../../lib/mentionGrantNav";
import { MENTION_GRANTS_FEATURE } from "@cutex-desktop/cutex-client/mentions";


const Entry = lazyPage(() => import("./GrantsSettings").then((m) => m.GrantsEntry));
const Page = lazyPage(() => import("./GrantsSettings").then((m) => m.GrantsPage));

export default defineModule({
  id: "mention-grants",
  titleKey: "mention-grants.title",
  descriptionKey: "mention-grants.description",
  required: true,
  contributes: {
    "settings.section": [
      // 协作: after 项目边界 / 可见的外部 agent / 互通的项目 (the page's own cards), before the module cards.
      { id: "mention-grants.settings", page: "collab", order: 50, titleKey: "mention-grants.settings.section", requires: { capabilities: [MENTION_GRANTS_FEATURE] },
        keywords: ["mention-grants.settings.hint", "mention-grants.settings.revoke"], sections: [{ anchor: GRANTS_ANCHOR, titleKey: "mention-grants.settings.section", keywords: ["mention-grants.settings.hint"] }], Section: Entry },
    ],
    "settings.page": [
      { id: "mention-grants.page", page: GRANTS_PAGE, group: "agents", order: 410, navParent: "collab", backLink: { page: "collab", labelKey: "agent-config.collab" },
        icon: ICONS.grant, titleKey: "mention-grants.settings.page", hintKey: "mention-grants.settings.pageHint", source: "host", requires: { capabilities: [MENTION_GRANTS_FEATURE] }, Page,
        keywords: ["mention-grants.settings.revoke", "mention-grants.settings.children"] },
    ],
  },
});
