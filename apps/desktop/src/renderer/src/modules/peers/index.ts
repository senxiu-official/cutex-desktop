// 跨主机协作 (cutex peers-v2, P0.1): Settings → 协作 → 跨主机 (owner 2026-12-16, multi-host study v2 + Astra review; was
// 主机 › 跨机协作 from 2026-11-07, and before that 访问管理 / its own page 互联 — old links land here, lib/settingsNav).
// - On the 协作 page (peers.crossHost): 我的主机 and 其他主机, a row opening one record's details.
// - On its sub-page 跨主机设置 (peers.access): the global settings, invite / join, every record and one record's detail
//   (policy, remote agents, audit, delete). The delegation side (peer requesters, mirror sync state, late answers, hops)
//   is core (lib/delegations, components/Delegation*), since delegations are shown without this module too.
// Hidden on a cutex without `peers-v2`.
import { PEERS_FEATURE } from "../../../../shared/peers";
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const PeersPage = lazyPage(() => import("./PeersPage").then((m) => m.PeersPage));
const CrossHostSection = lazyPage(() => import("./CrossHostSection").then((m) => m.CrossHostSection));

/** Words that find 跨主机 in settings search: the names it had (互联主机, 跨机协作, 主机互联, 对端主机) and what it is for. */
/** A part's own and its page's names on each card: search indexes a module's cards, not its title (lib/settingsSearchView). */
const PART = ["collab.crossHost", "collab.crossHost.aliases"] as const;
const SUB = ["collab.crossHost.settings", "collab.crossHost", "collab.crossHost.aliases"] as const;
const CROSS_HOST_KEYWORDS = ["collab.crossHost.aliases", "peers.policy.tellWake", "peers.policy.exports", "peers.policy.review", "peers.invite", "peers.join"] as const;

export default defineModule({
  id: "peers",
  titleKey: "peers.title",
  descriptionKey: "peers.description",
  requires: { capabilities: [PEERS_FEATURE] },
  contributes: {
    "settings.section": [
      {
        id: "peers.crossHost",
        page: "collab",
        order: 150,
        titleKey: "collab.crossHost",
        keywords: CROSS_HOST_KEYWORDS,
        sections: [
          // The same-owner pairing's words (这两台都是我的, 同一主人, the former 我的其他主机) land here (Astra review of 1cf90b351 §3).
          { anchor: "peers-mine", titleKey: "collab.crossHost.mine", keywords: [...PART, "collab.crossHost.mineInfo", "ownerPair.action.upgrade", "ownerPair.paired", "ownerPair.myHosts"] },
          { anchor: "peers-others", titleKey: "collab.crossHost.others", keywords: [...PART, "collab.crossHost.othersInfo"] },
        ],
        Section: CrossHostSection,
      },
      {
        // Shown only on the 跨主机设置 sub-page (components/settings/SecuritySettings CollabPeersSubPage).
        id: "peers.access",
        page: "collab",
        order: 151,
        titleKey: "collab.crossHost.settings",
        keywords: ["peers.policy.exports", "peers.policy.review", "peers.audit", "collab.crossHost.aliases"],
        sections: [
          { anchor: "peers-settings", titleKey: "peers.settings", keywords: [...SUB, "peers.enabled", "peers.maxHops"] },
          { anchor: "peers-pair", titleKey: "peers.pair", keywords: [...SUB, "peers.invite", "peers.join"] },
          { anchor: "peers-list", titleKey: "peers.list", keywords: [...SUB] },
        ],
        Section: PeersPage,
      },
    ],
  },
});
