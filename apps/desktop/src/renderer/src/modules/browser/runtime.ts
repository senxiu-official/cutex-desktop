import { bridge } from "../../bridge";
import type { ModuleContext } from "../slots";
import { browserCache } from "./browserCache";
import { browserKindForUrl, browserNavigationUrl, browserTitle, isBrowserTabKey } from "./browserState";
import { guestLifecycle } from "./guestLifecycle";
import { browserActivation } from "./activation";
import { browserHostCurrent, watchBrowserHosts } from "./hosts";
import { createBrowserAgentOpens } from "./agentOpen";
import { agentHost, useApp } from "../../store";
import { translate } from "../../i18n";
import type { BrowserEvent } from "../../../../shared/browser";
import { browserSitePermissionList } from "./sitePermissionText";
import { openClaimTab } from "./claimOpen";
import { inBrowserTabWindow, openPopupTab, pressBrowserTab, revealBrowserTab } from "./popupOpen";
import { navigateBrowserTab, reopenBrowserService, setBrowserTabRevealer } from "./showTab";
import { setServiceTabHooks } from "../../lib/serviceTabReuse";
import { browserThumbnails } from "./thumbnails";
import { watchBrowserMedia } from "./media";
import { identityBridge, watchBrowserIdentities } from "./identities";
import { watchPasswordUi } from "./passwordUi";
import { openIdentityHistory } from "./identityMenus";
import { forgetSendConfirms, handleSendConfirmEvent } from "./sendConfirms";
import { DEFAULT_BROWSER_IDENTITY_ID } from "../../../../shared/browserIdentity";

/** A preview intentionally has no browser bridge, hence no real webview or website requests. */
export async function startBrowser(context: ModuleContext): Promise<void> {
  const browser = bridge.browser;
  // Dev preview (no browser bridge, mock.ts `?browserIdentities`): only the identities, for the switcher and settings.
  if (!browser && import.meta.env.DEV && identityBridge() && !context.signal.aborted) {
    const off = watchBrowserIdentities(), offPasswords = watchPasswordUi();
    context.signal.addEventListener("abort", () => { off(); offPasswords(); }, { once: true });
  }
  if (!browser || context.signal.aborted) return;
  const activation = browserActivation.begin();
  const opens = createBrowserAgentOpens({ side: context.services.side,
    isSelected: (hostId, sessionId) => { const state = useApp.getState(); return state.selectedId === sessionId && agentHost(state) === hostId; },
    refused: (intent, code) => browser.forHost(intent.hostId).openRefused(intent.requestId, code),
  });
  let off = () => {};
  // Register before the async enable call so disabling during activation still revokes main's
  // latch immediately. Static slots can render before activation settles; Body reads our gate.
  context.signal.addEventListener("abort", () => {
    off();
    opens.dispose();
    if (!browserActivation.end(activation)) return;
    browserCache.clear();
    browserThumbnails.clear();
    void browser.setEnabled(false).catch(() => {});
  }, { once: true });
  await browser.setEnabled(true);
  if (context.signal.aborted) return;
  const offMedia = watchBrowserMedia();
  const offIdentities = watchBrowserIdentities();
  const offPasswords = watchPasswordUi();
  // A host gone or reconnected: its send cards are dropped (a card of it mounting reads them again, sendConfirms.ts).
  const offHosts = watchBrowserHosts((hostId, epoch) => { opens.invalidateHost(hostId, epoch); forgetSendConfirms(hostId); });
  const offBrowser = browser.subscribe((event) => {
    if (context.signal.aborted || !browserHostCurrent(event.hostId, event.epoch)) return;
    // Rejected popup diagnostics are for developers, not owner-facing tab state or notifications.
    if (event.kind === "diagnostic") return;
    // r308 发送、提交前问我: the card goes into its tab; a short notice says an agent waits for the owner.
    if ((event as { kind: string }).kind === "send-confirm") {
      if (handleSendConfirmEvent(event)) {
        const name = (event as { sendConfirm?: { agentName?: unknown } }).sendConfirm?.agentName;
        context.services.ui.notice(translate("browser.send.waiting", { agent: browserTitle(typeof name === "string" ? name : "") }));
      }
      return;
    }
    if (handleSendConfirmEvent(event)) return;
    // Something main stopped on its own (popup / download without your action): say it once.
    if (event.kind === "blocked") {
      const agent = browserTitle(event.lease?.agentName ?? "");
      if (event.blocked === "popup") context.services.ui.notice(translate("browser.blocked.popup"));
      else if (event.blocked === "download") context.services.ui.notice(translate("browser.blocked.download"));
      else if (event.blocked === "download-hidden") context.services.ui.notice(translate("browser.blocked.downloadHidden", { name: agent }));
      else if (event.sitePermission && (event.blocked === "permission-waiting" || event.blocked === "permission-held" || event.blocked === "permission-hidden" || event.blocked === "permission-timeout")) {
        const key = event.blocked === "permission-waiting" ? "browser.blocked.permissionWaiting" : event.blocked === "permission-held" ? "browser.blocked.permissionHeld" : event.blocked === "permission-hidden" ? "browser.blocked.permissionHidden" : "browser.blocked.permissionTimeout";
        context.services.ui.notice(translate(key, { origin: browserTitle(event.sitePermission.origin), permissions: browserSitePermissionList(event.sitePermission.permissions) }));
      }
      return;
    }
    // A background agent tab's live frame: display only, no tab-state change.
    if (event.kind === "thumbnail") { browserThumbnails.set(event.hostId, event.tabKey, event.thumbnail); return; }
    // The owner pressed in a tab's page (design 017): like a press in its pane.
    // Ctrl+H in an owner page (main forwards it only for owner-identity tabs): that identity's 浏览历史 on its host.
    if (event.kind === "history") { if (event.pool !== "agent") openIdentityHistory(event.browserIdentityId ?? DEFAULT_BROWSER_IDENTITY_ID, event.hostId); return; }
    if (event.kind === "pressed") { inBrowserTabWindow(event.hostId, event.tabKey, () => pressBrowserTab(event)); return; }
    if (event.kind === "agent-open") { if (event.openIntent) opens.open(event.openIntent); return; }
    if (event.kind === "agent-open-cancel") { if (event.openRequestId) opens.cancelled(event.hostId, event.openRequestId); return; }
    if (event.kind === "agent-open-confirm") { if (event.openRequestId) opens.confirmed(event.hostId, event.openRequestId); }
    // Main opens a claim's local page in an owner tab and grants it once attached (main-reserved key).
    if (event.kind === "claim-open") { if (event.claimOpen) openClaimTab(context.services.side, event.hostId, event.epoch, event.claimOpen, browserCache.get); return; }
    if (event.kind === "claim-granted") { if (browserCache.update(event)) claimGrantedNotice(context, event); return; }
    if (!browserCache.update(event)) return;
    if (event.kind === "reveal") {
      // Only this existing host-bound instance, in whichever live Shelf of the scope holds it (design 017): never
      // open a replacement, switch scope, focus a card or restore the OS window.
      inBrowserTabWindow(event.hostId, event.tabKey, () => revealBrowserTab(event, context.services.side));
      return;
    }
    if (event.kind === "new-tab") {
      // Design 012: in the Shelf that holds the opener tab (the other workspace's too), not the focused one.
      // In the window that holds the opener (a desk too, P5).
      if (!inBrowserTabWindow(event.hostId, event.tabKey, () => openPopupTab(event, context.services.side.open))) return;
      if (event.newTabAgent) context.services.ui.notice(translate(event.newTabGranted ? "browser.newTab.agentGranted" : "browser.newTab.agent", { name: browserTitle(event.lease?.agentName ?? "") }));
    }
  });
  // 「显示这个标签」 (showTab.ts): the same reveal as main's `reveal`, from the owner's click.
  const offShow = setBrowserTabRevealer((hostId, tabKey) => {
    const side = context.services.side;
    if (inBrowserTabWindow(hostId, tabKey, () => revealBrowserTab({ hostId, tabKey }, side))) return true;
    // An explicit owner click can restore a missing card for the exact retained guest.
    const tab = browserCache.get(hostId, tabKey), url = browserNavigationUrl(tab?.url);
    if (!tab?.nativeReturning || !tab.lease || !url || !isBrowserTabKey(tabKey)) return false;
    return side.open(browserKindForUrl(url), { url, tabKey, recoverGuestId: tab.guestId },
      { binding: { kind: "host", hostId }, focus: true }).status === "opened";
  });
  // One tab per service (lib/serviceTabReuse): who holds a tab (main's lease) and sending a reused tab to a deep link.
  const offServiceTabs = setServiceTabHooks({
    heldByAgent: (hostId, tabKey) => { const view = browserCache.get(hostId, tabKey); return !!view && (!!view.lease || view.pool === "agent"); },
    navigate: (hostId, tabKey, url) => navigateBrowserTab(hostId, tabKey, url),
    reopen: reopenBrowserService,
  });
  off = () => { offMedia(); offIdentities(); offPasswords(); offHosts(); offBrowser(); offShow(); offServiceTabs(); };
  browserActivation.complete(activation);
}

export async function closeBrowser(hostId: string, tabKey: string): Promise<boolean> {
  if (bridge.browser) await guestLifecycle.close(hostId, tabKey, bridge.browser.forHost(hostId));
  browserCache.remove(hostId, tabKey);
  browserThumbnails.remove(hostId, tabKey);
  return true;
}

/** Main granted a claim by itself (local page / 一直允许 / Profile always): tell the owner, never silently. */
function claimGrantedNotice(context: ModuleContext, event: BrowserEvent): void {
  if (!event.claimGrant) return;
  const reason = translate(`browser.claim.reason.${event.claimGrant.reason}` as Parameters<typeof translate>[0]);
  // The cache holds the sanitized title / URL (no query secrets, no control characters).
  const view = browserCache.get(event.hostId, event.tabKey);
  context.services.ui.notice(translate("browser.claim.toast", { tab: view?.title || view?.url || "", name: browserTitle(event.claimGrant.agentName), reason }));
}

