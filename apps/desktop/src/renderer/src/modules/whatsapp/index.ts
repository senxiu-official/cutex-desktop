// WhatsApp (built-in, default off; owner 2026-11-26: many people never use WhatsApp, so it is not part of 服务通知).
// main watches one owner browser tab on the official https://web.whatsapp.com/ page on THIS desktop and posts generic
// service notifications to the local host (service-notifications-v1); 服务通知 shows and routes them like any
// other service's. This module owns:
// - Settings → 通知 → WhatsApp: status, 打开 WhatsApp, reading / preview switches, 解除绑定 (WhatsAppCard).
// - A clicked WhatsApp notification opens the owner tab (lib/serviceOpeners), while the module is on.
// - WhatsApp's own Shelf page (owner 2026-12-04: 「希望 whatsapp 这种可以获得独立 shelf……这样我方便找」, WhatsAppSite): the
//   bound owner browser tab with slim chrome on a fixed page 「WhatsApp」 (its own Rail icon, the unread count as the Rail
//   badge), not a tab on 「我的浏览器」. The browser module draws the tab (lib/sitePages): same guest, partition, identity
//   and main-side admission. A 浏览器 card still holding the bound key moves to the page. Closing it only hides it
//   while the tab is read (owner 2026-12-04): the tab keeps running, the page stays mounted, and after a restart it is
//   mounted in the background (whatsapp.ts wakeWhatsApp).
// - The empty Shelf's launch page has a WhatsApp tile beside 百度网盘 (lib/shelfActions, owner 2026-12-02; also the title
//   bar's ＋ menu and pinned launchers, Ctrl+T): it opens / focuses that page, or runs 打开 WhatsApp's binding first.
// - main's own copy of this switch (whatsappSync.ts, from modules/app.ts): off = main injects nothing and stops
//   polling at once, and the tab is no longer held as owner-only; the binding and credential stay.
// - Phase 2 (read, reply, English rewrite) has its place in ./assist.ts, behind its own switch.
import { ICONS } from "@cutex-desktop/ui-icons";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { useSide } from "../../lib/sideLayoutStore";
import { claimSiteTab } from "../../lib/sitePages";
import { registerServiceOpener } from "../../lib/serviceOpeners";
import { registerShelfAction } from "../../lib/shelfActions";
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";
import { WHATSAPP_PAGE_KIND, WHATSAPP_SLUG } from "./model";
import { useApp } from "../../store";
import { closeWhatsAppPage, hideWhatsAppOnClose, moveWhatsAppBrowserCard, openWhatsApp, refreshWhatsApp, useWhatsApp, wakeWhatsApp, whatsAppBridge } from "./whatsapp";
import { initWhatsApp, parseWhatsAppParams, restoreWhatsApp, useWhatsAppTab, WhatsAppHeadActions, WhatsAppSiteBody } from "./WhatsAppSite";

const WhatsAppPage = lazyPage(() => import("./WhatsAppPage").then((m) => m.WhatsAppPage));

export const WHATSAPP_MODULE = "whatsapp";
export const WHATSAPP_PAGE = "whatsapp";

export default defineModule({
  id: WHATSAPP_MODULE,
  // Hard dependency (module-dependencies-20261126): without it the module's main use fails.
  requires: { modules: ["browser"] },
  titleKey: "whatsapp.title",
  descriptionKey: "whatsapp.description",
  defaultEnabled: false,
  contributes: {
    "side.component": [{
      id: WHATSAPP_PAGE_KIND,
      titleKey: "whatsapp.title",
      icon: ICONS.chatApp,
      instances: "singleton",
      defaultBinding: "host",
      keepAlive: "hidden",
      // Its own fixed page 「WhatsApp」 (like 「我的浏览器」): found by its Rail icon, kept and restored like other Shelf pages.
      placement: { home: "whatsapp", order: 100, fixedPage: { titleKey: "whatsapp.title", icon: "chat" } },
      parseParams: parseWhatsAppParams,
      init: initWhatsApp,
      restore: restoreWhatsApp,
      useTab: useWhatsAppTab,
      Body: WhatsAppSiteBody,
      // One header row (owner 2026-12-05): ⟳ before the window controls (‹ too while the page has left WhatsApp).
      Actions: WhatsAppHeadActions,
      // Closing the page only hides it while main reads its tab (owner 2026-12-04); another tab closes (main releases
      // its binding; the login stays), as closing the tab did.
      hideOnClose: hideWhatsAppOnClose,
      onClose: closeWhatsAppPage,
    }],
    "settings.page": [
      {
        id: "whatsapp.page",
        page: WHATSAPP_PAGE,
        group: "app",
        order: 615,
        navParent: "notifications",
        icon: ICONS.chatApp,
        titleKey: "whatsapp.title",
        hintKey: "whatsapp.pageHint",
        source: "local",
        Page: WhatsAppPage,
        keywords: ["whatsapp.open", "whatsapp.preview"],
        sections: [{ anchor: "whatsapp", titleKey: "whatsapp.title", keywords: ["whatsapp.open", "whatsapp.preview", "whatsapp.reading"] }],
      },
    ],
  },
  activate: (ctx) => {
    const off = registerServiceOpener(WHATSAPP_SLUG, (side) => openWhatsApp(side));
    ctx.signal.addEventListener("abort", off);
    // After 百度网盘 (launcher order 460) in the 内容 section; only where this desktop has the watcher (main's bridge).
    const offTile = registerShelfAction({ id: "whatsapp.open", titleKey: "whatsapp.title", Icon: ICONS.chatApp, category: "content", order: 470, available: () => whatsAppBridge() !== null, run: (side) => openWhatsApp(side) });
    ctx.signal.addEventListener("abort", offTile);
    if (!whatsAppBridge()) return;
    // The bound tab belongs to WhatsApp's page: a 浏览器 card of its key (saved before the page existed) moves there, and
    // closing such a card never closes the tab.
    let release = () => {};
    let claimed: string | null = null;
    const claim = () => {
      const key = useWhatsApp.getState().watch?.tabKey ?? null;
      if (key === claimed) return;
      release(); claimed = key;
      release = key ? claimSiteTab(LOCAL_HOST_ID, key) : () => {};
    };
    const move = () => { if (!ctx.signal.aborted) void moveWhatsAppBrowserCard(ctx.services.side); };
    // The tab being read runs even with its page closed: after a restart it is mounted in the background once the Shelf
    // and this computer's host are ready.
    // A page of its own is made at most once per start (none was restored); later, a page taken away comes back from its
    // close (after the undo), never while 撤销 could still bring it back.
    let made = false;
    const wake = () => { if (!ctx.signal.aborted && wakeWhatsApp(ctx.services.side, !made) !== "no") made = true; };
    const offWatch = useWhatsApp.subscribe(() => { claim(); move(); wake(); });
    const offSide = useSide.subscribe((s, prev) => { if (s.layout.instances !== prev.layout.instances) move(); wake(); });
    const offHosts = useApp.subscribe((s, prev) => { if (s.hosts !== prev.hosts) wake(); });
    ctx.signal.addEventListener("abort", () => { offWatch(); offSide(); offHosts(); release(); }, { once: true });
    void refreshWhatsApp();
  },
});
