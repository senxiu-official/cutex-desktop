import { AppWindow, Globe, History } from "lucide-react";
import { defineModule } from "../slots";
import { BROWSER_HISTORY, initHistory, parseHistoryParams, restoreHistory, useHistoryTab } from "./historyState";
import { BrowserIdentitySwitcher, BrowserNewTabMenu } from "./IdentitySwitcher";
import { browserTabMenu } from "./identityMenus";
import { BROWSER_TAB, SERVICE_TAB, browserRef, initBrowser, parseBrowserParams, restoreBrowser } from "./browserState";
import { useServiceTab } from "./tabs";
import { closeBrowser, startBrowser } from "./runtime";
import { useBrowserTab } from "./tabs";
import { BrowserTurnAttachment } from "./BrowserTimelineViews";
import { browserShotStandalone, isBrowserTool } from "./browserTimeline";
import { BrowserHistoryToolRow } from "./TaskFileReadToolRow";
import { isTaskFileReadTool } from "./taskFileReadHistory";
import { lazyPage } from "../../lib/lazyPage";
import { MediaTrayButton } from "./MediaTrayButton";
import { claimedSiteTab, startSitePages } from "./sitePages";
import { ICONS } from "@cutex-desktop/ui-icons";
import { BROWSER_SITE_PRESETS } from "../../../../shared/browserSiteLock";
import { initSite, parseSiteParams, restoreSite, SITE_TAB } from "./siteBrowser";
import { SiteHeadLead } from "./SiteHeadControls";

// Loaded on first open (lib/lazyPage).
const BrowserBody = lazyPage(() => import("./BrowserBody").then((m) => m.BrowserBody));
const HistoryBody = lazyPage(() => import("./HistoryBody").then((m) => m.HistoryBody));
const ServiceBody = lazyPage(() => import("./ServiceBody").then((m) => m.ServiceBody));
const SiteBrowserBody = lazyPage(() => import("./SiteBrowserBody").then((m) => m.SiteBrowserBody));
const BrowserSettings = lazyPage(() => import("./BrowserSettings").then((m) => m.BrowserSettings));
const BrowserIdentitiesSubPage = lazyPage(() => import("./IdentitySettings").then((m) => m.BrowserIdentitiesSubPage));
const BrowserSitesSubPage = lazyPage(() => import("./BrowserSettings").then((m) => m.BrowserSitesSubPage));
const BrowserIdentitySubPage = lazyPage(() => import("./IdentitySettings").then((m) => m.BrowserIdentitySubPage));
const AgentIdentitiesSubPage = lazyPage(() => import("./IdentityAccess").then((m) => m.AgentIdentitiesSubPage));
const BrowserSyncSubPage = lazyPage(() => import("./IdentitySyncSettings").then((m) => m.BrowserSyncSubPage));
const BrowserPasswordsSubPage = lazyPage(() => import("./PasswordSettings").then((m) => m.BrowserPasswordsSubPage));

export default defineModule({
  id: "browser",
  titleKey: "browser.title",
  descriptionKey: "browser.description",
  // On by default since 2026-10-15 (fresh installs; was off since the I2a checkpoint). Installs that
  // already saved module choices keep it off (modules/defaultFlips.ts).
  contributes: {
    // A call that came back with a screenshot is its own row (standalone): folded into a work group's one line, the
    // picture would vanish when the next step arrives and the history above would jump (owner 2026-10-24).
    "timeline.tool": [{ id: "browser.tool", order: 150, match: (item) => isBrowserTool(item) || isTaskFileReadTool(item), Row: BrowserHistoryToolRow, standalone: browserShotStandalone }],
    "timeline.turnAttachment": [{ id: "browser.turnShots", order: 300, margin: { side: "right", minWidth: 200 }, Attachment: BrowserTurnAttachment }],
    // Its own page under 工具 (owner 2026-10-15: browser permissions did not belong on 对话).
    "settings.page": [{ id: "browser.settings", page: "browser", group: "tools", order: 50, icon: Globe, titleKey: "browser.title", hintKey: "settings.pageHint.browser", source: null, hostPart: true, Page: BrowserSettings,
      // The host picker is for the page's host cards (宿主机浏览器, 认领, 本机回环); the sub-pages are all on this computer
      // (identities hold one cookie pool per host, chosen in their own rows), so they show none (owner 2026-11-28).
      // 全部浏览器身份 (long lists batch 1): the card on 浏览器 shows five.
      subPages: { identities: { titleKey: "browser.identity.settings.all", Page: BrowserIdentitiesSubPage, anchors: ["browser-identities-all"], hostPicker: false },
        sites: { titleKey: "browser.sitePermissions.title", hintKey: "browser.sitePermissions.hint", Page: BrowserSitesSubPage, anchors: ["site-permissions-all"], hostPicker: false },
        identity: { titleKey: "browser.identity.settings.title", Page: BrowserIdentitySubPage, hostPicker: false },
        passwords: { titleKey: "browser.identity.page.passwords", Page: BrowserPasswordsSubPage, hostPicker: false },
        // Maid 的身份 in full (owner 2026-12-19, docs/ui/long-list.md §3): the card on the page shows five.
        agents: { titleKey: "browser.agentIds.title", hintKey: "browser.agentIds.pageHint", Page: AgentIdentitiesSubPage, anchors: ["browser-agent-identities-all"], hostPicker: false },
        // 跨主机同步 in full (docs/ui/long-list.md §0): the card on the page shows five hosts.
        sync: { titleKey: "browser.sync.title", hintKey: "browser.sync.pageHint", Page: BrowserSyncSubPage, anchors: ["browser-identity-sync-all"], hostPicker: false } },
      keywords: ["browser.settingsHint", "browser.hiddenTarget", "browser.hiddenTargetHint", "browser.viewportWidth", "browser.viewportHeight", "browser.viewportHint", "browser.idleDetach", "browser.idleDetachHint", "browser.host.approval", "browser.hold.limit", "browser.externalPages.label", "browser.desktopLoopback.label", "browser.claim.allows", "browser.claim.audit"],
      sections: [{ anchor: "browser-identities", titleKey: "browser.identity.settings.title", keywords: ["browser.identity.settings.original"] }, { anchor: "browser-egress", titleKey: "browser.egress.exits.title", keywords: ["browser.egress.exits.hint", "browser.egress.exits.add"] }, { anchor: "browser-identities-all", titleKey: "browser.identity.settings.all", keywords: ["browser.identity.settings.title", "browser.identity.settings.original"] }, { anchor: "site-permissions", titleKey: "browser.sitePermissions.title", keywords: ["browser.sitePermissions.hint", "browser.sitePermissions.forgetAll", "browser.sitePermissions.forget"] }, { anchor: "site-origins", titleKey: "browser.origins.reset", keywords: ["browser.origins.resetHint"] }, { anchor: "browser-agent-identities-all", titleKey: "browser.agentIds.title", keywords: ["browser.agentIds.info", "browser.agentIds.signIn", "browser.agentIds.clear", "browser.agentIds.scope.archived"] }, { anchor: "browser-identity-sync-all", titleKey: "browser.sync.title", keywords: ["browser.sync.pageHint"] }] }],
    // 正在播放: tabs that play sound (they stay alive in the background, owner 2026-11-10).
    // 托盘显示 关闭: at the Shelf Rail's bottom (owner 2026-12-16), so 正在播放 stays reachable.
    "tray.entry": [{ id: "browser.media", order: 200, Button: MediaTrayButton, shelfRail: true }],
    "side.component": [{
      id: BROWSER_TAB,
      titleKey: "browser.title",
      icon: Globe,
      instances: "multi",
      defaultBinding: "host",
      keepAlive: "hidden",
      // D1 (owner 2026-11-26): the owner’s own tabs live on one fixed shared page 「我的浏览器」; agent tabs stay on their
      // conversation’s pages.
      placement: { home: "browser", order: 100, fixedPage: { titleKey: "browser.myBrowser", icon: "globe" } },
      parseParams: parseBrowserParams,
      // An owner tab main reserved is one page: opening its key again (WhatsApp's tile, 打开 WhatsApp) shows that tab, not a
      // second card on the same page (owner 2026-12-02). Every other open is a tab of its own, as before.
      dedupeKey: (p) => (p.ownerTab && p.tabKey ? `owner:${p.tabKey}` : crypto.randomUUID()),
      init: initBrowser,
      restore: restoreBrowser,
      toRef: browserRef,
      fromRef: (params) => parseBrowserParams({ url: params.url ?? "" }),
      useTab: useBrowserTab,
      Body: BrowserBody,
      // Chrome-like: the tab row shows with one tab too, ＋ = a new blank owner tab in this card. No header Actions: the
      // card's own Maid 行 and 地址行 (BrowserBody) carry the service link, the control grant and the page buttons.
      tabRow: "always",
      // 浏览器身份 (design browser-profiles v3 §2): the switcher and ＋▾ on 「我的浏览器」, 「用其他身份打开…」 on a tab.
      TabRowLead: BrowserIdentitySwitcher,
      NewTabMenu: BrowserNewTabMenu,
      tabMenu: browserTabMenu,
      // A tab a site's own page holds (WhatsApp, lib/sitePages): closing a stray card of its key leaves the tab to that page.
      onClose: (instance) => (claimedSiteTab(instance.binding.hostId, instance.state.tabKey) ? true : closeBrowser(instance.binding.hostId, instance.state.tabKey)),
      launcher: { order: 700, pin: "default", params: () => ({ url: "about:blank" }) },
    }, {
      // 浏览历史 (design browser-profiles v3 §11): one per host, a card on 「我的浏览器」 next to the tabs.
      id: BROWSER_HISTORY,
      titleKey: "browser.history.title",
      icon: History,
      instances: "singleton",
      defaultBinding: "host",
      placement: { home: "browser", order: 150, fixedPage: { titleKey: "browser.myBrowser", icon: "globe" } },
      parseParams: parseHistoryParams,
      init: initHistory,
      restore: restoreHistory,
      useTab: useHistoryTab,
      Body: HistoryBody,
    }, {
      id: SERVICE_TAB,
      requires: { capabilities: ["services"] },
      titleKey: "browser.service.title",
      icon: AppWindow,
      instances: "multi",
      defaultBinding: "host",
      keepAlive: "hidden",
      placement: { home: "service", order: 100 },
      parseParams: parseBrowserParams,
      init: initBrowser,
      restore: restoreBrowser,
      toRef: browserRef,
      fromRef: params => parseBrowserParams({ url: params.url ?? "" }),
      useTab: useServiceTab,
      Body: ServiceBody,
      tabRow: "always",
      onClose: instance => closeBrowser(instance.binding.hostId, instance.state.tabKey),
      // No launcher (owner 2026-12-04): the empty Shelf's one 服务 tile is the services list; a service opens from there.
    }, {
      // 站点锁定浏览器 (owner 2026-12-05, ./siteBrowser): ChatGPT's own Shelf page — its own Rail icon, its own tab row, owner
      // tabs in 「个人」 that main keeps on the site (shared/browserSiteLock); off-site addresses go to 「我的浏览器」.
      id: SITE_TAB,
      titleKey: "browser.chatgpt.title",
      // The OpenAI blossom as line art (owner 2026-12-05; ui-icons OpenAiBlossom): Rail, launchers, ＋ menus, module list.
      icon: ICONS.chatgpt,
      instances: "multi",
      defaultBinding: "host",
      keepAlive: "hidden",
      placement: { home: "chatgpt", order: 100, fixedPage: { titleKey: "browser.chatgpt.title", icon: "chatgpt" } },
      parseParams: parseSiteParams,
      dedupeKey: (p) => (p.ownerTab && p.tabKey ? `owner:${p.tabKey}` : crypto.randomUUID()),
      init: initSite,
      restore: restoreSite,
      useTab: useBrowserTab,
      Body: SiteBrowserBody,
      // One header row (owner 2026-12-05): ‹ ⟳ before the tabs; no second chrome row (no address bar on a locked site).
      HeadLead: SiteHeadLead,
      // ＋ = a new tab of the site's home in this card; no identity switcher (always 「个人」).
      tabRow: "always",
      onClose: (instance) => closeBrowser(instance.binding.hostId, instance.state.tabKey),
      launcher: { order: 705, params: () => ({ url: BROWSER_SITE_PRESETS.chatgpt.home, site: "chatgpt" }) },
    }],
  },
  activate: (context) => {
    // A site's own Shelf page (lib/sitePages) shows this module's tab: registered while the module runs.
    startSitePages(context.signal);
    return startBrowser(context);
  },
});
