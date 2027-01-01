import { BrowserAgentCursor } from "./BrowserAgentCursor";
import { PANE_NOTICE_ACTION, PaneNotice, PaneNoticePin, PaneNotices } from "../../components/PaneNotices";
import { Icon } from "@cutex-desktop/ui-icons";
import { isImeComposing } from "../../lib/ime";
import { useCallback, useEffect, useRef, useState } from "react";
import { openMenuFrom } from "../../lib/contextMenu";
import { browserPageMenu } from "./pageMenu";
import { dataFlags, useSizeFlags, widthBelow } from "../../lib/sizeFlags";
import { apiFor, bridge } from "../../bridge";
import { useI18n } from "../../i18n";
import type { SideBodyProps } from "../slots";
import { browserAddressText, browserError, browserErrorKey, INVALID_ADDRESS, MAX_BROWSER_INPUT, NOT_WEB_ADDRESS, safeBrowserUrl, type BrowserState } from "./browserState";
import { browserErrorText } from "../../lib/browserErrorText";
import { guestLifecycle } from "./guestLifecycle";
import { useBrowserEnabled, useBrowserView } from "./tabs";
import { browserSitePermissionList } from "./sitePermissionText";
import { afterBrowserHostsDelivered, browserHostCurrent, useBrowserHostEpoch } from "./hosts";
import { browserActivation } from "./activation";
import { BrowserMaidRow } from "./BrowserControls";
import { trackBrowserFocusReturn } from "./ownerInput";
import { createBrowserHold } from "./hold";
import { createHoldReasons, createMediaHold, onMediaStop } from "./media";
import { openIdentityHistory } from "./identityMenus";
import { BGPLAY_PAUSE_DELAY_MS, bgplayApplies, bgplayMode, useBgplayOn } from "./bgplay";
import { markUncappedHold } from "../../lib/sideKeep";
import { useLeaseTrim } from "./leaseTrim";
import { reserveNewOwnerTab } from "./newOwnerTab";
import { currentIdentityId, useBrowserIdentities } from "./identities";
import { classifyAddress } from "./addressInput";
import { AddressSuggestions, NewTabPage } from "./AddressExtras";
import { FillOfferList, PasswordKey, PasswordPromptCard } from "./PasswordParts";
import { passwordTabKey, usePasswordUi } from "./passwordUi";
import { BrowserAgentLabel, BrowserIdentityChip } from "./IdentityNotes";
import { mountPartitionAllowed } from "./identityLabel";
import { DEFAULT_BROWSER_IDENTITY_ID } from "../../../../shared/browserIdentity";
import { browserRefusalAction, browserHistoryShortcut } from "../../../../shared/browser";
import { BrowserBackgroundView } from "./BrowserBackgroundView";
import { useNativeCover, useNativeOverlayFrame, useNativeViewport } from "./nativeViewport";
import { NativeCoverNotice } from "./NativeCoverNotice";
import { useDeskId } from "../../lib/deskContext";
import { BROWSER_PREVIEW_BACKGROUND } from "./thumbnails";
import { ServicePaneLink } from "../../components/ServiceLinks";
import { serviceSlugOf } from "../../lib/serviceLink";
import { serviceAddressOf, serviceTabPath } from "../../lib/serviceAddress";
import { useApp } from "../../store";
import { btn, ICON_GHOST, PANE_ICON_GHOST } from "../../components/Button";
import { BrowserLoginPoolPill, BrowserLoginWarning } from "./BrowserLoginHint";
import { BrowserBlockedNavigation } from "./BrowserBlockedNavigation";
import { BrowserOwnerNotice } from "./BrowserOwnerNotice";
import { BrowserSendConfirm } from "./BrowserSendConfirm";
import { ensureSendConfirms, useSendConfirm } from "./sendConfirms";
import { browserLoginOrigin, openOwnerLoginCopy } from "./loginHint";
import { browserCache } from "./browserCache";
import { sideOpenFrom } from "../../lib/shelfTarget";
import { BROWSER_TAB, isOwnerAgentIdentity, SERVICE_TAB, SITE_TAB } from "./browserState";
import { BrowserSiteRow, onSite } from "./BrowserSiteRow";
import { publishSiteChrome } from "./siteChrome";
import type { SitePage } from "../../lib/sitePages";
import type { BrowserMountIdentity } from "../../../../shared/browser";
import { registerViewCache, type ViewCacheClass } from "./viewCache";
import { keepStats } from "../../lib/keepAliveStats";
import { useHostServices } from "../../lib/serviceLinkView";
import { useServiceStartWait, waitsForService } from "./serviceStartWait";
import { onBrowserServiceReopen, onBrowserTabNavigate, onBrowserTabShow, takePendingBrowserTabNavigate, takePendingBrowserTabShow } from "./showTab";
import { ownerWindowOf } from "../../lib/ownerWindow";
import { withCode } from "../../lib/unknownCode";

/** The 地址行's icon buttons: a bar's ghost icon button (28 px, components/Button), the label as an app tip. */
const BUTTON = ICON_GHOST;
/** A narrow 地址行 keeps back, reload, the address and ⋯; 前进 moves into ⋯ (analysis widths: below 640 px). */
const ADDRESS_FLAGS = { narrow: widthBelow(40) };
interface BrowserWebview extends HTMLElement { getWebContentsId(): number }
/** How long a page the view cache let go says 「已重新载入」 once back on screen (ms). */
const RELOADED_NOTE_MS = 4000;

export function BrowserBody(props: SideBodyProps<BrowserState> & { site?: SitePage }) {
  const { t } = useI18n();
  // A site's own Shelf page (lib/sitePages, WhatsApp): this tab with slim chrome — reload and the page's title, no
  // address, no agent row; a page that left the site offers 「在浏览器中打开」 / 「回到…」.
  const site = props.site;
  // The resolved binding, never the sidebar's focus host or hosts.active.
  const { hostId, instance } = props;
  const epoch = useBrowserHostEpoch(hostId);
  const hostAvailable = !!hostId && !!epoch;
  const enabled = useBrowserEnabled();
  const tabKey = instance.state.tabKey;
  const view = useBrowserView(hostId, tabKey);
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  // Past the window's hold limit an idle agent lease may be let go instead of refusing an agent's open (leaseTrim.ts).
  useLeaseTrim(instance.id, hostId, view, props.visible);
  const loginAlive = useRef(true);
  useEffect(() => { loginAlive.current = true; return () => { loginAlive.current = false; }; }, []);
  const requestedUrl = useRef<string | null>(null);
  // The owner's last address-bar submission, so a refusal's single fix can retry exactly it.
  const submitted = useRef<string | null>(null);
  const desktopLoopbackRetry = useRef<string | undefined>(undefined);
  const [fixNote, setFixNote] = useState<"browser.refusal.forced" | null>(null);
  const searchEngine = useBrowserIdentities((s) => s.prefs.searchEngine);
  const [altAddress, setAltAddress] = useState<string | null>(null);
  // Notices the owner closed with × (blocked navigations, owner notices by id): the notice stack stops counting them.
  const [dismissedNotices, setDismissedNotices] = useState<ReadonlySet<string>>(() => new Set());
  const dismissNotice = (id: string) => setDismissedNotices((set) => new Set(set).add(id));
  const identitiesSupported = useBrowserIdentities((s) => s.supported);
  const addressInput = useRef<HTMLInputElement>(null);
  const [addressFocused, setAddressFocused] = useState(false);
  // Saved passwords (§8–§9): main's prompt / offer for this tab; × hides it, the address bar's key shows it again.
  const pwKey = hostId ? passwordTabKey(hostId, tabKey) : "";
  const pwPrompt = usePasswordUi((s) => (pwKey ? s.prompts[pwKey] : undefined));
  const pwOffer = usePasswordUi((s) => (pwKey ? s.offers[pwKey] : undefined));
  const [pwHidden, setPwHidden] = useState<string | null>(null);
  const pwShown = (id: string | undefined) => !!id && pwHidden !== id;
  const [address, setAddress] = useState(view?.address?.kind === "shortened" ? view.address.text : browserAddressText(view?.url ?? instance.state.url));
  const editing = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  useEffect(() => { setError(null); setDismissedError(null); }, [hostId, epoch, tabKey, view?.pageGeneration]);
  const [mountFailed, setMountFailed] = useState(false);
  // Route C phase 2: main shows this tab's page in its own native view over the card (no webview here).
  const [nativeTab, setNativeTab] = useState(false);
  const [retry, setRetry] = useState(0);
  const [working, setWorking] = useState(false);
  const [addressRow, addressFlags] = useSizeFlags(ADDRESS_FLAGS);
  // The ⋯ menu's outcome (地址已复制 / why it failed), cleared after a moment; the row keeps its height.
  const [pageMessage, setPageMessage] = useState<{ text: string; failed: boolean } | null>(null);
  useEffect(() => { if (!pageMessage) return; const timer = setTimeout(() => setPageMessage(null), 2500); return () => clearTimeout(timer); }, [pageMessage]);
  const ownerRecovery = useRef(false);
  /** A site-locked tab re-reserved its key in 「个人」 once (see mountFailure); `siteRekeyNow`: the next run reserves. */
  const siteRekey = useRef(false), siteRekeyNow = useRef(false);
  // A refused front hand-over remounts the background view; its reason survives that remount.
  const carriedError = useRef<string | null>(null);
  const preview = !bridge.browser && import.meta.env.DEV;
  // Preview only (`?browserBackground`, mock.ts): show the background agent-tab card instead.
  const previewBackground = preview && typeof location !== "undefined" && new URLSearchParams(location.search).has("browserBackground");
  // Preview only (`?browserReloaded`): the 「已重新载入」 note of a page the view cache let go.
  const previewReloaded = preview && typeof location !== "undefined" && new URLSearchParams(location.search).has("browserReloaded");
  const crashed = view?.status === "crashed";
  const invalidated = view?.status === "closed" || view?.status === "unmounted";
  const recoverable = mountFailed || crashed || invalidated;
  const currentUrl = view?.url ?? instance.state.url;
  const shortenedAddress = view?.address?.kind === "shortened" ? view.address.text : undefined;
  const displayAddress = shortenedAddress ?? browserAddressText(currentUrl);
  const ready = enabled && !!bridge.browser && hostAvailable && view?.status === "attached";
  const agentPool = view ? view.pool === "agent" : !!instance.state.agentOpened;
  const loginOrigin = agentPool && ready ? browserLoginOrigin(currentUrl, view?.loginOrigin) : null;
  const loginScope = `${hostId}:${epoch}:${tabKey}:${view?.guestId}:${view?.pageGeneration}:${loginOrigin}`;
  const granted = ready && view?.control?.state === "granted";
  // Agent tabs run in main's offscreen background carrier unless the owner brought one to the front. Owner 2026-12-02: so
  // do an agent's opens into an owner identity and owner tabs main carries for the agent holding them.
  const wantBackground = !instance.state.front && (!!instance.state.agentOpened || !!instance.state.carried || (!!instance.state.ownerPool && !!instance.state.pendingOpen));
  const background = view?.carrier === "background";
  // The menu follows Main's eligibility for moving this tab to the background.
  const backgroundable = view?.pool === "agent" || (view?.pool === "owner" && view.lease?.state === "active");
  const hold = useRef<ReturnType<typeof createBrowserHold> | null>(null);
  // One shell hold, two reasons: the agent's lease (counted against sideKeepMounted) and a page that plays (uncapped).
  const reasons = useRef<ReturnType<typeof createHoldReasons> | null>(null);
  reasons.current ??= createHoldReasons(value => latest.current.keepMounted(value), on => markUncappedHold(latest.current.instance.id, on));
  // A page that plays stays mounted in the background (owner 2026-11-10), MEDIA_GRACE_MS after a pause; 停止 lets it go.
  const playing = !!view?.media?.playing || !!view?.media?.audible;
  const playingNow = useRef(playing);
  playingNow.current = playing;
  const media = useRef<ReturnType<typeof createMediaHold> | null>(null);
  useEffect(() => {
    const m = createMediaHold(on => void reasons.current!.set("media", on));
    media.current = m;
    m.update(playingNow.current);
    const offStop = hostId ? onMediaStop(hostId, tabKey, () => m.stop()) : () => {};
    return () => {
      offStop(); m.dispose();
      if (media.current === m) media.current = null;
      reasons.current!.set("media", false);
    };
  }, [hostId, tabKey]);
  // 后台播放 (D2–D7, bgplay.ts): an owner tab is held only while ticked; unticked, it pauses shortly after leaving the
  // screen. Agent-pool and service tabs keep the older rule above (held while playing, then the grace).
  const ticked = useBgplayOn(hostId, tabKey);
  const mode = bgplayMode(bgplayApplies(view, instance.state.url), ticked);
  useEffect(() => { media.current?.update(mode === "legacy" && playing); }, [playing, mode]);
  useEffect(() => {
    reasons.current!.set("bgplay", mode === "hold");
    return () => void reasons.current!.set("bgplay", false);
  }, [mode]);
  useEffect(() => {
    if (mode !== "pauseWhenHidden" || !playing || props.visible || !hostId || !bridge.browser) return;
    const browser = bridge.browser;
    const timer = setTimeout(() => void browser.forHost(hostId).pauseMedia(tabKey).catch(() => {}), BGPLAY_PAUSE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mode, playing, props.visible, hostId, tabKey]);
  // The WhatsApp owner tab main watches stays mounted while watching (module whatsapp); released when off or closed.
  const watched = !!view?.whatsAppWatch?.enabled;
  useEffect(() => {
    reasons.current!.set("watch", watched);
    return () => void reasons.current!.set("watch", false);
  }, [watched]);
  // Service view cache (viewCache.ts, owner 2026-11-18): one of the most recently seen service pages stays mounted when its
  // card leaves the screen (another page, another conversation); let go, it remembers its place in main first. Owner
  // 2026-12-06: a 站点锁定 tab (ChatGPT's Shelf page) too, in a class of its own — switching its tabs reloaded the page once
  // the shell's shared off-screen places ran out.
  // 后台页面保留 (owner 2026-12-06, lib/keepAlivePolicy): every owner web tab — 服务网页, 网站专页 (ChatGPT's tabs, a site's own
  // page such as WhatsApp's), 普通浏览器标签 — in its class; agent tabs keep their lease / carrier rules.
  const cacheClass: ViewCacheClass | null = agentPool || !hostId || !tabKey ? null : instance.kind === SERVICE_TAB ? "service" : instance.kind === SITE_TAB || site ? "site" : instance.kind === BROWSER_TAB ? "tab" : null;
  const cacheable = cacheClass !== null;
  const hostServices = useHostServices(cacheClass === "service" ? hostId : null);
  const cachedSlug = cacheClass === "service" ? serviceSlugOf(instance.state.url) : null;
  const serviceRecord = cachedSlug && hostServices ? hostServices.find(s => s.slug === cachedSlug) : undefined;
  const serviceGone = !!hostServices && !!cachedSlug && (!serviceRecord || serviceRecord.archived || serviceRecord.health === "stopped");
  const viewCache = useRef<ReturnType<typeof registerViewCache> | null>(null);
  // The cache let this page go while hidden, so this mount loads it again: 「已重新载入」 for a moment once on screen.
  const [reloadedNote, setReloadedNote] = useState(false);
  useEffect(() => {
    if (!reloadedNote || !props.visible) return;
    const timer = setTimeout(() => setReloadedNote(false), RELOADED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [reloadedNote, props.visible]);
  useEffect(() => {
    if (!cacheClass || !hostId || !bridge.browser) return;
    const api = bridge.browser.forHost(hostId);
    let generation = 0;
    const handle = registerViewCache(`${hostId}\u0000${tabKey}`, hold => {
      const mine = ++generation;
      if (hold) { reasons.current!.set("cache", true); return; }
      void Promise.race([api.rememberView(tabKey).catch(() => {}), new Promise(done => setTimeout(done, 1500))])
        .then(() => { if (mine === generation) reasons.current!.set("cache", false); });
    }, () => api.viewMemory(tabKey), cacheClass, instance.id);
    viewCache.current = handle;
    if (handle.reloaded) setReloadedNote(true);
    return () => { generation++; handle.dispose(); if (viewCache.current === handle) viewCache.current = null; reasons.current!.set("cache", false); };
  }, [cacheClass, hostId, tabKey]);
  // Protected (a lease, sound, a watch, 后台播放): kept and takes no place; the deps are what turns those reasons on / off.
  useEffect(() => { viewCache.current?.update({ visible: props.visible, gone: serviceGone, protectedBy: reasons.current!.protectedBy() }); },
    [props.visible, serviceGone, cacheable, hostId, tabKey, view?.lease?.leaseId, playing, watched, mode]);
  // Real guest life for 后台页面保留's diagnostics (counts only): a page attached, loaded anew, let go.
  useEffect(() => { if (view?.guestId && view.status === "attached") keepStats.guest("attach"); }, [view?.guestId, view?.status === "attached"]);
  useEffect(() => { if (view?.pageGeneration) keepStats.guest("navigate"); }, [view?.guestId, view?.pageGeneration]);
  // This mount's first loaded page: main puts back the place it remembered when the cache let the page go (no memo: nothing).
  // Only after this mount saw its own load start: the cached view of the released page still says loaded.
  const restoredView = useRef(false), sawLoad = useRef(false);
  useEffect(() => {
    if (view?.loading === true) sawLoad.current = true;
    if (!cacheable || restoredView.current || !sawLoad.current || !ready || view?.loading !== false || !hostId || !bridge.browser) return;
    restoredView.current = true;
    void bridge.browser.forHost(hostId).restoreView(tabKey).catch(() => {});
  }, [cacheable, ready, view?.loading, hostId, tabKey]);
  useEffect(() => {
    if (!hostId || !epoch || !bridge.browser || !enabled) return;
    const api = bridge.browser.forHost(hostId);
    const manager = createBrowserHold({ keepMounted: value => reasons.current!.set("lease", value),
      ready: (leaseId, held) => api.holdReady(tabKey, leaseId, held), revoke: leaseId => api.releaseLease(tabKey, leaseId), failed: reason => setError(browserError(reason)) });
    hold.current = manager;
    return () => { manager.dispose(); if (hold.current === manager) hold.current = null; };
  }, [hostId, epoch, tabKey, enabled]);
  useEffect(() => { hold.current?.update(view?.lease?.leaseId, props.held); }, [view?.lease?.leaseId, props.held, hostId, epoch, tabKey, enabled]);

  useEffect(() => {
    const guestId = view?.guestId;
    const guest = host.current?.querySelector("webview");
    if (!granted || !guestId || !guest || guest.getAttribute("data-browser-guest") !== guestId) return;
    try { return trackBrowserFocusReturn(guest, guest.ownerDocument, guestId); } catch { /* Focus bookkeeping is advisory. */ }
  }, [granted, view?.guestId, wantBackground]);
  // Preview only (`?browserChrome`, mock.ts): the mock gives this tab an attached page in that control state.
  useEffect(() => {
    if (preview && hostId) window.dispatchEvent(new CustomEvent("cutex-preview-browser-tab", { detail: { hostId, tabKey, url: instance.state.url } }));
  }, [preview, hostId, tabKey]);

  useEffect(() => {
    if (!editing.current) setAddress(displayAddress);
  }, [displayAddress]);

  useEffect(() => {
    if (!view || (view.status !== "attached" && view.status !== "crashed")) return;
    // Long live URLs may be displayed but cannot silently exceed the state / reference budget.
    const url = safeBrowserUrl(view.url) ?? "about:blank";
    const confirmed = instance.state.pendingOpen && view.confirmedOpen === instance.state.pendingOpen;
    // An owner tab main carries in the background (an agent's open there, or moved for the agent): stays background here
    // until 「显示到前台」; back in front (the hand-over done), it is an ordinary owner tab again.
    const preview = confirmed && instance.state.front && view.carrier === "background";
    const carry = view.pool === "owner" && view.status === "attached" && view.carrier === "background" && !instance.state.carried && (!instance.state.front || preview);
    const uncarry = view.pool === "owner" && view.status === "attached" && view.carrier !== "background" && !view.handover && !!instance.state.carried && !instance.state.pendingOpen;
    if (url !== instance.state.url || view.title !== instance.state.title || confirmed || carry || uncarry || (view.pool === "agent" && !instance.state.agentOpened)) {
      const state = { ...instance.state, url, title: view.title, ...(view.pool === "agent" ? { agentOpened: true as const } : {}), ...(carry ? { carried: true as const } : {}) };
      if (confirmed) { delete state.pendingOpen; delete state.ownerPool; }
      if (preview) delete state.front; // late visible card attached to an already live carrier
      if (uncarry) { delete state.carried; delete state.front; }
      if ((carry || preview) && !wantBackground) guestLifecycle.keepNext(hostId!, tabKey); // the card remounts as background: keep the tab
      props.setState(state);
    }
  }, [view, instance.state.url, instance.state.title, props.setState]);

  useEffect(() => {
    const container = host.current;
    setWorking(false);
    setError(carriedError.current);
    carriedError.current = null;
    if (!enabled || !container || !hostId || !epoch || !bridge.browser) return;
    setMountFailed(false);
    setNativeTab(false);
    const api = bridge.browser.forHost(hostId);
    const mountFailure = (reason: unknown) => {
      const state = latest.current.instance.state;
      const code = browserError(reason);
      // 站点锁定 (ChatGPT Shelf, owner 2026-12-10 「这是我打开的，跟我说不允许」): until this fix a site tab reserved its key in the
      // then-current 浏览器身份 (e.g. ANU) but mounts in 「个人」, so main refused it as another identity's tab. Such a saved
      // tab gets one fresh key in 「个人」 (the old key is closed); its page reloads from the site's address.
      if (state.site && !state.agentOpened && code === "permission_denied" && !siteRekey.current) {
        siteRekey.current = true;
        void api.close(tabKey).catch(() => {});
        latest.current.setState({ ...state, newOwner: true });
        siteRekeyNow.current = true;
        setError(null); setRetry(value => value + 1);
        return;
      }
      if (!state.agentOpened && ["stale_connection", "stale_request", "host switched", "target_closed"].includes(code)) {
        if (!ownerRecovery.current) {
          ownerRecovery.current = true;
          setError(null); setRetry(value => value + 1);
          return;
        }
        setMountFailed(true); setError("target_closed");
        return;
      }
      // A refused front hand-over (e.g. the agent's action ran too long): main still carries the
      // page in the background. Show it there again with the reason, never close it.
      if ((state.agentOpened || state.carried) && state.front && !state.pendingOpen) {
        carriedError.current = browserError(reason);
        guestLifecycle.keepNext(hostId, tabKey);
        const next = { ...state }; delete next.front;
        latest.current.setState(next);
        return;
      }
      setMountFailed(true); setError(browserError(reason));
      const pending = state.pendingOpen;
      if (pending) {
        const reasonCode = reason instanceof Error && reason.message === "Invalid browser mount reservation" ? "mount_reservation_mismatch" : undefined;
        void api.openRefused(pending, "invalid_request", reasonCode).catch(() => {});
      }
    };
    if (latest.current.instance.state.newOwner || siteRekeyNow.current) {
      siteRekeyNow.current = false;
      // A site-locked tab always lives in 「个人」 (main mounts it there): reserve its key there, whatever identity is current.
      const reserveIn = latest.current.instance.state.site ? DEFAULT_BROWSER_IDENTITY_ID : latest.current.instance.state.newIdentity ?? currentIdentityId();
      return reserveNewOwnerTab(api, reserveIn, () => browserActivation.get() && browserHostCurrent(hostId, epoch), key => {
        const asked = latest.current.instance.state.newIdentity;
        const state = { ...latest.current.instance.state, tabKey: key, ...(isOwnerAgentIdentity(asked) ? { agentIdentity: asked } : {}) }; delete state.newOwner; delete state.newIdentity;
        latest.current.setState(state);
      }, mountFailure);
    }
    let element: BrowserWebview | null = null;
    let offReady = () => {};
    const url = requestedUrl.current ?? latest.current.instance.state.url;
    requestedUrl.current = null;
    const release = guestLifecycle.mount(hostId, tabKey, url, api, (mount, confirm) => {
      // Only the main-issued one-use blank reservation enters the DOM. Ordinary navigation is IPC;
      // neither metadata updates, hidden state nor card moves may replace this element or its src.
      const agentPool = mount.pool === "agent" || latest.current.instance.state.agentOpened;
      // An owner tab lives in its 浏览器身份's pool (main chose it at reservation; the default one is today's pool).
      // r308: an agent tab also in its own or a one-time partition; the old shared pool is the owner identity 智能体共用（旧）.
      const partitionOk = mountPartitionAllowed(mount, hostId, !!agentPool);
      // Route C phase 2: main's native view (a new ordinary owner tab while 「原生网页标签」 is on): no element; the card keeps
      // its page area and reports it (useNativeViewport).
      if (mount.engine === "native") {
        if (mount.tabKey !== tabKey || !mount.pool || mount.src !== "" || !partitionOk) throw new Error("Invalid browser mount reservation");
        if (mount.recovery) setError(mount.recovery);
        setNativeTab(true);
        const state = latest.current.instance.state;
        if (state.recoverGuestId) {
          const next = { ...state };
          delete next.recoverGuestId;
          latest.current.setState(next);
        }
        return;
      }
      // Main's background carrier: no element at all; the card shows its live thumbnail.
      if (mount.carrier === "background") {
        // An agent tab, or an owner tab main carries (for the agent holding it, or in 演讲者视图's audience window).
        const state = latest.current.instance.state;
        const firstOwnerOpen = !!state.ownerPool && !!state.pendingOpen && state.pendingOpen === mount.pendingOwnerOpen && !!mount.browserIdentityId;
        const carriedOwner = mount.pool === "owner" && (state.carried || firstOwnerOpen) && mountPartitionAllowed(mount, hostId, false);
        if (mount.tabKey !== tabKey || mount.src !== "" || !(carriedOwner || mount.pool === "agent" && mountPartitionAllowed(mount, hostId, true))) throw new Error("Invalid browser mount reservation");
        if (mount.recovery) setError(mount.recovery);
        return;
      }
      if (mount.tabKey !== tabKey || !partitionOk || !/^about:blank#cutex-browser-attach=[a-f0-9]{64}$/.test(mount.src)) throw new Error("Invalid browser mount reservation");
      if (mount.recovery) setError(mount.recovery);
      // From the container's own document: in a desk window that desk embeds the guest (multi-window P5), so main
      // knows the tab's window (its prompts, visibility, focus) from the guest itself, never from a renderer flag.
      element = container.ownerDocument.createElement("webview") as BrowserWebview;
      element.setAttribute("partition", mount.partition);
      element.setAttribute("src", mount.src);
      element.setAttribute("aria-label", t("browser.title"));
      element.setAttribute("data-browser-guest", mount.guestId);
      element.style.cssText = "display:flex;width:100%;height:100%;min-width:0;min-height:0;";
      const guest = element;
      const onReady = () => {
        try { void confirm(guest.getWebContentsId()); }
        catch (reason) { mountFailure(reason); }
      };
      guest.addEventListener("dom-ready", onReady, { once: true });
      offReady = () => guest.removeEventListener("dom-ready", onReady);
      container.appendChild(element);
    }, mountFailure, () => browserActivation.get() && browserHostCurrent(hostId, epoch),
      latest.current.instance.state.recoverGuestId ? { recoverGuestId: latest.current.instance.state.recoverGuestId }
        : latest.current.instance.state.agentOpened ? { agentOpened: true, ...(latest.current.instance.state.pendingOpen ? { pendingOpen: latest.current.instance.state.pendingOpen } : {}),
        ...(wantBackground ? { carrier: "background" as const } : {}) }
        // r308: an agent's open in an owner identity: the pending open alone (visible, no carrier).
        : latest.current.instance.state.ownerPool && latest.current.instance.state.pendingOpen ? { pendingOpen: latest.current.instance.state.pendingOpen, ...(wantBackground ? { carrier: "background" as const } : {}) }
        // Owner 2026-12-02: an owner tab main carries for the agent holding it (its card re-renders as background).
        : latest.current.instance.state.carried && wantBackground ? { carrier: "background" as const }
        // r308: an owner tab in an agent's identity (替它登录, 智能体共用（旧）).
        : latest.current.instance.state.agentIdentity ? { agentIdentity: latest.current.instance.state.agentIdentity }
        // 站点锁定浏览器 (./siteBrowser): the default identity 「个人」, locked by main to the site.
        : latest.current.instance.state.site ? { browserIdentityId: DEFAULT_BROWSER_IDENTITY_ID, siteLock: latest.current.instance.state.site } : undefined, desktopLoopbackRetry.current);
    desktopLoopbackRetry.current = undefined;
    return () => {
      offReady();
      element?.remove();
      release();
    };
    // This is an instance lifetime, not a navigation/render effect. Even locale changes only affect
    // the surrounding controls. The shell's instance layer supplies stable placement and hidden LRU.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, hostId, epoch, tabKey, retry, wantBackground]);

  /** Owner: show this background agent tab in the card (main finishes the agent's running action
   * first, then reopens the page in the webview; the agent keeps its lease). */
  function toFront(): void {
    if (!hostId || !background || view?.handover) return;
    setError(null);
    guestLifecycle.keepNext(hostId, tabKey);
    props.setState({ ...instance.state, front: true });
  }
  // 演讲者视图 ended: the card takes its page back from the audience window (the same front hand-over).
  const returning = view?.presenter === "returning" && background && !view.handover;
  useEffect(() => { if (returning) toFront(); }, [returning]); // eslint-disable-line react-hooks/exhaustive-deps
  function presenter(op: "presenterStart" | "presenterEnd" | "presenterFocus"): void {
    if (!hostId || !bridge.browser) return;
    void run(() => bridge.browser!.forHost(hostId)[op](tabKey));
  }
  /** Owner: hand this agent tab back to main's background carrier (same lease, page reopens there). PA dr-9212239: also an
   * owner tab an agent holds (after 显示到前台), so the agent can type there again without the owner focusing the page. */
  function toBackground(): void {
    if (!hostId || !bridge.browser || background || !backgroundable) return;
    const owner = view?.pool === "owner";
    void run(async () => {
      await bridge.browser!.forHost(hostId).toBackground(tabKey);
      guestLifecycle.keepNext(hostId, tabKey);
      const next = { ...latest.current.instance.state, ...(owner ? { carried: true as const } : { agentOpened: true as const }) }; delete next.front;
      latest.current.setState(next);
    });
  }

  async function run(action: () => Promise<void>, recoverUrl?: string): Promise<void> {
    if (!browserActivation.get() || !browserHostCurrent(hostId, epoch)) return;
    setWorking(true);
    setError(null);
    setDismissedError(null);
    try {
      await afterBrowserHostsDelivered();
      if (!browserActivation.get() || !browserHostCurrent(hostId, epoch)) return;
      await action();
    } catch (reason) {
      if (browserHostCurrent(hostId, epoch)) {
        const code = browserError(reason);
        if (recoverUrl && !latest.current.instance.state.agentOpened && ["stale_connection", "stale_request", "host switched", "target_closed"].includes(code)) {
          requestedUrl.current = recoverUrl; ownerRecovery.current = true;
          setError(null); setRetry(value => value + 1);
        } else setError(code);
      }
    }
    finally { if (browserHostCurrent(hostId, epoch)) setWorking(false); }
  }

  // 浏览器身份 §10: typed text that is not an address searches (the owner's engine); a bare word also offers its host.
  function navigate(): void {
    if (!address.trim()) return;
    setFixNote(null); setAltAddress(null);
    const typed = classifyAddress(address, searchEngine);
    if (typed.kind === "error") { setError(typed.error); return; }
    if (typed.kind === "search" && typed.alt) setAltAddress(typed.alt);
    go(typed.url);
  }

  function go(url: string): void {
    ownerRecovery.current = false;
    if (!hostId || !epoch || !bridge.browser) return;
    submitted.current = url;
    if (recoverable) {
      requestedUrl.current = url;
      setError(null);
      setRetry((value) => value + 1);
      editing.current = false;
      return;
    }
    if (!ready) return;
    void run(() => bridge.browser!.forHost(hostId).navigate(tabKey, url), url);
    editing.current = false;
  }

  /** The one action that fixes this refusal; others only explain (never a misleading switch). */
  function fixRefusal(action: "enableExternal" | "allowDesktopLoopback" | "retry" | "reload"): void {
    if (!hostId || !bridge.browser) return;
    const browser = bridge.browser, retry = submitted.current;
    setFixNote(null);
    if (action === "reload") { reload(); return; }
    void run(async () => {
      if (action === "enableExternal" && !(await browser.externalPages(true)).enabled) { setFixNote("browser.refusal.forced"); return; }
      if (action === "allowDesktopLoopback") {
        const target = retry ?? currentUrl;
        const { nonce } = await browser.forHost(hostId).desktopLoopbackChallenge(tabKey, target);
        if (recoverable) {
          requestedUrl.current = target; desktopLoopbackRetry.current = nonce; setError(null); setRetry(value => value + 1);
        } else await browser.forHost(hostId).navigate(tabKey, target, { desktopLoopback: nonce });
        return;
      }
      if (retry) await browser.forHost(hostId).navigate(tabKey, retry);
      else await browser.forHost(hostId).reload(tabKey);
    });
  }

  function reload(): void {
    if (!hostAvailable) return;
    ownerRecovery.current = false;
    if (recoverable) { setError(null); setRetry((value) => value + 1); }
    else if (hostId && bridge.browser) void run(() => bridge.browser!.forHost(hostId).reload(tabKey), currentUrl);
  }

  // A refused automatic navigation into a private origin: the page stays, the notice below says so (and offers 仍然打开);
  // the same refusal is not repeated as a red error row.
  const blockedNavigation = view?.status === "attached" ? view.blockedNavigation ?? null : null;
  // What main stopped that the owner may still allow (untrusted LAN certificate, a page download / popup): one line each.
  const ownerNotices = view?.status === "attached" ? view.ownerNotices ?? [] : [];
  // r308 发送、提交前问我: the agent action main holds in this tab (the host's open ones read once after a reload).
  const sendConfirm = useSendConfirm(hostId, tabKey);
  useEffect(() => ensureSendConfirms(hostId, epoch), [hostId, epoch]);
  const rawReason = error ?? (blockedNavigation && view?.error === "private_address_blocked" ? undefined : view?.error);
  const reason = rawReason === dismissedError ? null : rawReason;
  const reasonKey = reason ? browserErrorKey(reason) : null;
  // The owner's own tab refused as a permission matter: the real reason and the code, not the agent-control wording.
  const ownerPermission = reasonKey === "browser.error.permission" && !agentPool && !!reason && /^[a-z_]+$/.test(reason);
  const serviceLoadFailed = ready && serviceSlugOf(currentUrl) && (reason === "navigation_failed" || reason === "service_auth_failed");
  const candidateFix = serviceLoadFailed ? "reload" : reason && (ready || (recoverable && reason === "remote_loopback")) ? browserRefusalAction(reason) : null;
  const fix = candidateFix === "allowDesktopLoopback" && agentPool ? null : candidateFix;
  // A service still coming up (cutex restarted, idle-stopped, starting on demand): 正在启动, reloads by itself.
  const serviceWait = useServiceStartWait(ready && waitsForService(currentUrl, reason), () => fixRefusal("reload"));
  // Address-bar text the renderer refused before asking main (never a main / policy refusal).
  const addressKey = reason === NOT_WEB_ADDRESS ? "browser.notWebAddress" : reason === INVALID_ADDRESS ? "browser.invalidUrl" : null;
  const blank = view?.address?.kind === "blank" && !view.loading;
  // 浏览器身份 §10: an owner tab's blank page is the app's new tab page (its identity's top sites).
  const tabIdentity = view?.browserIdentityId ?? (preview ? currentIdentityId() : DEFAULT_BROWSER_IDENTITY_ID);
  const newTabPage = !site && !!hostId && identitiesSupported && view?.pool !== "agent" && !instance.state.agentOpened && !background
    && (preview ? !shortenedAddress && currentUrl === "about:blank" : blank && hostAvailable && !!bridge.browser && !recoverable);
  // A native page is shown only while this card is visible, its page area is not covered by the card's own panels
  // (new tab page, recovery) and an app overlay is not open (nativeViewport.ts).
  const deskId = useDeskId();
  const nativeActive = nativeTab && props.visible && ready && !background && !recoverable && !newTabPage;
  const nativeState = useNativeViewport(host, hostId ?? undefined, tabKey, deskId, nativeActive);
  const nativeCover = useNativeCover(host);
  const nativeOccluded = nativeCover !== null;
  const nativeFrame = useNativeOverlayFrame(host, hostId ?? undefined, tabKey, deskId, nativeActive, view?.guestId, view?.pageGeneration, nativeOccluded);
  function loginCurrent(): boolean {
    if (!loginAlive.current || !hostId || !epoch || !view || !browserActivation.get() || !browserHostCurrent(hostId, epoch)) return false;
    const live = browserCache.get(hostId, tabKey);
    return latest.current.hostId === hostId && latest.current.instance.state.tabKey === tabKey &&
      live?.pool === "agent" && live.status === "attached" && live.guestId === view.guestId && live.pageGeneration === view.pageGeneration;
  }
  async function openOwner(): Promise<void> {
    if (!hostId || !bridge.browser) throw Error("browser_unavailable");
    const api = bridge.browser.forHost(hostId);
    await openOwnerLoginCopy({ reserve: () => api.openOwnerCopy(tabKey), close: key => api.close(key), current: loginCurrent,
      open: params => sideOpenFrom({ instanceId: instance.id }, BROWSER_TAB, params, { binding: { kind: "host", hostId }, focus: true, reveal: true }) });
  }
  async function openBlockedNavigation(id: string): Promise<void> {
    if (!hostId || !bridge.browser) throw Error("browser_unavailable");
    await bridge.browser.forHost(hostId).openBlockedNavigation(tabKey, id);
  }
  async function openOwnerNotice(id: string): Promise<void> {
    if (!hostId || !bridge.browser) throw Error("browser_unavailable");
    await bridge.browser.forHost(hostId).openOwnerNotice(tabKey, id);
    // 「显示这个标签」: the owner clicked this card, so focus its webview once the notice is cleared.
    if (view?.status === "attached" && view.ownerNotices?.some(notice => notice.id === id && notice.kind === "show")) focusGuest();
  }
  function focusGuest(): void {
    const guest = host.current?.querySelector<HTMLElement>("webview[data-browser-guest]");
    guest?.focus();
  }
  // 「显示这个标签」 from the message record or the Maid row (showTab.ts): the card was just revealed; redeem this tab's
  // show notice (main clears it) and put the focus in the page once the card is laid out.
  const showLatest = useRef<() => void>(() => {});
  showLatest.current = () => {
    const notice = view?.status === "attached" ? view.ownerNotices?.find(item => item.kind === "show") : undefined;
    if (notice) void openOwnerNotice(notice.id).catch(() => focusGuest());
    else focusGuest();
  };
  useEffect(() => {
    if (!hostId) return;
    // The card's own window (a desk window draws it there, multi-window P5).
    const run = () => ownerWindowOf(host.current).requestAnimationFrame(() => showLatest.current());
    if (takePendingBrowserTabShow(hostId, tabKey)) run();
    return onBrowserTabShow((h, k) => { if (h !== hostId || k !== tabKey) return false; run(); return true; });
  }, [hostId, tabKey]);
  // A service opened again with a path (lib/serviceTabReuse): this tab goes there, like an address the owner typed; before
  // the page is attached, the mount takes it.
  const goLatest = useRef<(url: string) => void>(() => {});
  goLatest.current = (url) => { if (ready || recoverable) go(url); else requestedUrl.current = url; };
  const reopenServiceLatest = useRef<() => void>(() => {});
  reopenServiceLatest.current = () => {
    if (!hostId || !bridge.browser || !hostAvailable || working || !serviceSlugOf(currentUrl)) return;
    if (recoverable) reload();
    else if (ready) void run(() => bridge.browser!.forHost(hostId).reload(tabKey, { serviceReopen: true }), currentUrl);
  };
  useEffect(() => {
    if (!hostId) return;
    const pendingUrl = takePendingBrowserTabNavigate(hostId, tabKey);
    if (pendingUrl) goLatest.current(pendingUrl);
    const stopNavigate = onBrowserTabNavigate((h, k, url) => { if (h !== hostId || k !== tabKey) return false; goLatest.current(url); return true; });
    const stopReopen = onBrowserServiceReopen((h, k) => { if (h !== hostId || k !== tabKey) return false; reopenServiceLatest.current(); return true; });
    return () => { stopNavigate(); stopReopen(); };
  }, [hostId, tabKey]);
  async function dismissLogin(): Promise<void> {
    if (!hostId || !bridge.browser || !loginOrigin || !loginCurrent() || browserCache.get(hostId, tabKey)?.loginOrigin !== loginOrigin) throw Error("stale_browser");
    await bridge.browser.forHost(hostId).dismissLoginWarning(tabKey, loginOrigin);
  }
  function back(): void { if (hostId) void run(() => bridge.browser!.forHost(hostId).back(tabKey)); }
  function forward(): void { if (hostId) void run(() => bridge.browser!.forHost(hostId).forward(tabKey)); }
  function resetZoom(): void { if (hostId && bridge.browser) void bridge.browser.forHost(hostId).setZoom(tabKey, "reset"); }
  async function pageAction(work: () => Promise<void>, copied = false): Promise<void> {
    setPageMessage(null);
    try { await work(); if (copied) setPageMessage({ text: t("browser.copied"), failed: false }); }
    catch (reason) { setPageMessage({ text: t("browser.actionFailed", { reason: browserErrorText(t, reason) }), failed: true }); }
  }
  const pageService = () => {
    // Read when the ⋯ opens (no subscription): the host's service list, as lib/serviceLinkView useHostServices.
    const slug = serviceSlugOf(currentUrl), app = useApp.getState();
    if (!slug || !hostId) return null;
    const list = hostId === (app.hosts?.active ?? "local") ? app.services : app.byHost?.[hostId]?.services;
    const found = list?.find((s) => s.slug === slug);
    return found ? serviceAddressOf(found, hostId, app.hosts?.hosts.find((h) => h.id === hostId), serviceTabPath(currentUrl) ?? undefined) : null;
  };
  const pageMenu = () => browserPageMenu({ service: pageService(), url: currentUrl, narrow: addressFlags.narrow, canGoForward: !!view?.canGoForward, ready, working,
    toBackground: ready && backgroundable && !background ? { busy: !!view?.handover } : null, zoom: view?.zoom }, {
    forward, resetZoom, toBackground,
    copy: () => void pageAction(() => navigator.clipboard.writeText(currentUrl), true),
    copyText: (text) => void pageAction(() => navigator.clipboard.writeText(text), true),
    openExternal: url => void pageAction(() => bridge.api.openExternal(url)),
    openService: () => { const slug = serviceSlugOf(currentUrl); if (slug && hostId) void pageAction(() => apiFor(hostId).openServiceExternal(slug, serviceTabPath(currentUrl) ?? "/")); },
  }, t);
  // A site page (owner 2026-12-05, one header row): back / reload live in the pane header (./SiteHeadControls), fed from
  // here; the body keeps a row of its own only while the page has left the site (what to do about it).
  const siteAway = !!site && !onSite(currentUrl, site);
  const siteCalls = useRef({ back, reload });
  siteCalls.current = { back, reload };
  const siteBack = useCallback(() => siteCalls.current.back(), []);
  const siteReload = useCallback(() => siteCalls.current.reload(), []);
  const siteDisabled = !hostAvailable || (!ready && !recoverable) || working;
  const siteOfferBack = siteAway || !!site?.allows;
  useEffect(() => {
    if (!site) return;
    publishSiteChrome(instance.id, { canGoBack: !!view?.canGoBack, disabled: siteDisabled, loading: !!view?.loading, offerBack: siteOfferBack, back: siteBack, reload: siteReload });
  }, [site, instance.id, view?.canGoBack, siteDisabled, view?.loading, siteOfferBack, siteBack, siteReload]);
  useEffect(() => (site ? () => publishSiteChrome(instance.id, null) : undefined), [site, instance.id]);
  return (
    <div className={`flex h-full min-h-0 flex-col bg-background${view?.control?.operating ? " ring-2 ring-inset ring-accent" : ""}`} data-browser-card data-browser-operating={view?.control?.operating || undefined} data-browser-granted={granted || undefined}
      data-browser-pool={view?.pool} data-browser-lease-state={view?.lease?.state} data-browser-session={view?.lease?.sessionId} data-browser-held={props.held || undefined}
      onKeyDown={(event) => {
        // Ctrl+H (⌘Y on macOS) with focus in this card's chrome (address row, …): the tab identity's 浏览历史, as main
        // does for a key pressed in the page itself. Owner tabs only.
        if (view?.pool === "agent" || pageService() || !browserHistoryShortcut({ type: "keyDown", key: event.key, code: event.code, control: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey }, navigator.platform.startsWith("Mac") ? "darwin" : "win32")) return;
        event.preventDefault();
        openIdentityHistory(tabIdentity, hostId ?? undefined);
      }}>
      {site && siteAway && <BrowserSiteRow url={currentUrl} disabled={siteDisabled} openHome={() => go(site.home)}
        openInBrowser={() => hostId && void run(async () => { props.open(BROWSER_TAB, { url: currentUrl }, { binding: { kind: "host", hostId }, focus: true, reveal: true }); back(); })} />}
      {/* Maid 行: the service's agent (a service tab in a card) and who controls the page; always there, one height. */}
      {!site && <><BrowserMaidRow hostId={hostId} tabKey={tabKey} link={props.where === "card" && serviceSlugOf(currentUrl) ? <ServicePaneLink hostId={hostId} instanceId={instance.id} url={currentUrl} linked={instance.state.linked ?? null} /> : undefined} />
      {/* 地址行: back · forward · reload | address (favicon, Enter or ↵ submits) | badges · ⋯ (copy, open outside, …). */}
      <form ref={addressRow} {...dataFlags(addressFlags)} data-browser-address-row="" className="flex h-10 shrink-0 items-center gap-0.5 border-b border-border px-1.5" onSubmit={(event) => { event.preventDefault(); if (!isImeComposing(event) && address !== shortenedAddress) navigate(); }}>
        <button type="button" className={BUTTON} data-tip={t("browser.back")} aria-label={t("browser.back")} disabled={!ready || !view?.canGoBack || working} onClick={back}><Icon name="back" /></button>
        {!addressFlags.narrow && <button type="button" className={BUTTON} data-tip={t("browser.forward")} aria-label={t("browser.forward")} disabled={!ready || !view?.canGoForward || working} onClick={forward}><Icon name="go" /></button>}
        {view?.loading ? (
          <button type="button" className={BUTTON} data-tip={t("browser.stop")} aria-label={t("browser.stop")} disabled={!ready} onClick={() => hostId && void run(() => bridge.browser!.forHost(hostId).stop(tabKey))}><Icon name="close" /></button>
        ) : (
          <button type="button" className={BUTTON} data-tip={t("browser.reload")} aria-label={t("browser.reload")} disabled={!hostAvailable || (!ready && !recoverable) || working} onClick={reload}><Icon name="refresh" /></button>
        )}
        <div className={`relative ml-0.5 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-ctl border border-border bg-background pr-0.5 pl-2 focus-within:border-subtle ${!hostAvailable || !bridge.browser ? "opacity-60" : ""}`}>
          {/* r308: an agent-driven tab (or an agent identity) says who and which identity; an owner tab its identity chip. */}
          {view?.lease || view?.identity?.kind === "own" || view?.identity?.kind === "once"
            ? <BrowserAgentLabel view={view} narrow={!!addressFlags.narrow} />
            : view?.pool !== "agent" && <BrowserIdentityChip identityId={view?.browserIdentityId} narrow={!!addressFlags.narrow} />}
          <span className="flex size-4 shrink-0 items-center justify-center text-subtle" aria-hidden="true">
            {view?.loading ? <Icon name="loading" className="animate-spin" /> : view?.favicon ? <img src={view.favicon} alt="" width={14} height={14} referrerPolicy="no-referrer" /> : <Icon name="browser" />}
          </span>
          <input ref={addressInput} value={address} onChange={(event) => { setAddress(event.target.value); setAddressFocused(true); }} onFocus={() => { editing.current = true; }} onBlur={() => { editing.current = false; setAddressFocused(false); }} aria-label={t("browser.address")} data-tip={address === shortenedAddress ? shortenedAddress : undefined}
            spellCheck={false} autoComplete="off" autoCapitalize="off" maxLength={MAX_BROWSER_INPUT} disabled={!hostAvailable || !bridge.browser}
            className={`h-full min-w-0 flex-1 bg-transparent text-meta text-foreground outline-none ${address === shortenedAddress ? "truncate" : ""}`} />
          {view?.pool !== "agent" && <AddressSuggestions input={addressInput} text={address} open={addressFocused && editing.current} identityId={tabIdentity} hostId={hostId} engine={searchEngine}
            onPick={(url) => { setAddressFocused(false); setAltAddress(null); editing.current = false; addressInput.current?.blur(); go(url); }} onClose={() => setAddressFocused(false)} />}
          {hostId && view?.pool !== "agent" && <PasswordKey hostId={hostId} tabKey={tabKey} open={pwShown(pwOffer?.offerId ?? pwPrompt?.promptId)}
            onToggle={() => { const id = pwOffer?.offerId ?? pwPrompt?.promptId ?? null; setPwHidden((h) => (h === id ? null : id)); }} />}
          {view?.desktopLoopback && <span data-browser-desktop-loopback-badge data-tip={t("browser.desktopLoopback.badgeHint")} className="flex h-5 shrink-0 items-center gap-1 rounded-chip bg-surface-2 px-1.5 text-caption text-muted"><Icon name="local" size="xs" />{t("browser.desktopLoopback.badge")}</span>}
          {/* Enter submits; the arrow is the same for a pointer / touch. */}
          <button type="submit" data-browser-go="" data-tip={t("browser.go")} aria-label={t("browser.go")} disabled={!hostAvailable || (!ready && !recoverable) || working || preview}
            className={PANE_ICON_GHOST}><Icon name="answer" /></button>
        </div>
        {/* The old shared agent pool's pill, only from a main that doesn't name the tab's identity (r308 labels it). */}
        {agentPool && !view?.identity && <span className="ml-1 flex min-w-0 shrink items-center"><BrowserLoginPoolPill key={loginScope} disabled={!ready || working} openOwner={openOwner} /></span>}
        {/* Main's page zoom for this tab; click resets it (the page's own Ctrl+wheel / = / − / 0 stay in the guest). */}
        {view?.zoom && view.zoom !== 1 && (
          <button type="button" data-browser-zoom="" className="ml-1 flex h-6 shrink-0 items-center rounded-chip bg-surface-2 px-1.5 text-caption text-muted hover:bg-hover hover:text-foreground"
            data-tip={t("browser.zoom.reset")} aria-label={t("browser.zoom.reset")} onClick={resetZoom}>{Math.round(view.zoom * 100)}%</button>
        )}
        {pageMessage && <span role={pageMessage.failed ? "alert" : "status"} className={`ml-1 max-w-40 min-w-0 truncate text-meta ${pageMessage.failed ? "text-danger-text" : "text-subtle"}`} data-tip={pageMessage.text}>{pageMessage.text}</span>}
        {view?.presenter === "available" && !background && (
          <button type="button" data-browser-presenter-start="" className="ml-1 flex h-6 shrink-0 items-center gap-1 rounded-chip bg-surface-2 px-1.5 text-caption text-muted hover:bg-hover hover:text-foreground disabled:opacity-40"
            data-tip={t("browser.presenter.startHint")} aria-label={t("browser.presenter.start")} disabled={(!ready && !preview) || working} onClick={() => presenter("presenterStart")}>
            <Icon name="present" size="xs" />{!addressFlags.narrow && t("browser.presenter.start")}</button>
        )}
        <button type="button" data-browser-page-menu="" className={BUTTON} data-tip={t("browser.page.menu")} aria-label={t("browser.page.menu")} aria-haspopup="menu" onClick={(event) => openMenuFrom(event.currentTarget, pageMenu())}><Icon name="more" /></button>
      </form></>}
      {/* 窗格提示条 (components/PaneNotices): the security / identity notices and refusals are pinned (always shown, first);
          the information after them fills up to two lines and the rest folds into 「另有 N 条提示」 (UI audit P1-10: up to
          ten could stack and squeeze the page in a narrow card). */}
      <PaneNotices>
        {sendConfirm && <PaneNoticePin key={`send:${sendConfirm.confirmId}`}><BrowserSendConfirm key={sendConfirm.confirmId} entry={sendConfirm} /></PaneNoticePin>}
        {reason && serviceWait.state !== "waiting" && <PaneNoticePin key="refusal"><PaneNotice tone="danger" role="alert" icon={<Icon name="error" />} data-browser-address-error={addressKey ? reason : undefined} data-browser-refusal={addressKey ? undefined : reason}
          data-browser-service-wait={serviceWait.state === "timedOut" ? "timed-out" : undefined}
          onDismiss={() => { setDismissedError(reason); setError(null); }}
          actions={fix && <button type="button" data-browser-refusal-fix={fix} disabled={working} className={PANE_NOTICE_ACTION}
            onClick={() => { serviceWait.restart(); fixRefusal(fix); }}>{t(fix === "enableExternal" ? "browser.refusal.enableExternal" : fix === "allowDesktopLoopback" ? "browser.refusal.openDesktopLoopback" : fix === "reload" ? "browser.reload" : "browser.refusal.retry")}</button>}>
          {addressKey ? t(addressKey) : serviceWait.state === "timedOut" ? t("browser.serviceWait.timedOut") : t("browser.blocked", { reason: ownerPermission ? t("browser.error.ownerPermission", { code: reason }) : reasonKey === "browser.error.unknown" ? withCode(t, t(reasonKey), reason) : t(reasonKey!) })}{fixNote && <span className="ml-1 text-subtle">{t(fixNote)}</span>}
        </PaneNotice></PaneNoticePin>}
        {blockedNavigation && !dismissedNotices.has(`blocked:${blockedNavigation.id}`) && <PaneNoticePin key={`blocked:${blockedNavigation.id}`}><BrowserBlockedNavigation key={`${hostId}:${tabKey}:${blockedNavigation.id}`} blocked={blockedNavigation}
          disabled={!ready && !preview} open={() => openBlockedNavigation(blockedNavigation.id)} onDismiss={() => dismissNotice(`blocked:${blockedNavigation.id}`)} /></PaneNoticePin>}
        {view?.sitePermission && <PaneNoticePin key="site-permission"><PaneNotice tone={view.sitePermission.state === "waiting" || view.sitePermission.state === "held" ? "info" : "warn"}
          role={view.sitePermission.state === "waiting" || view.sitePermission.state === "held" ? "status" : "alert"} data-browser-site-permission={view.sitePermission.state} icon={<Icon name="lock" />}>
          {t(view.sitePermission.state === "waiting" ? "browser.sitePermission.waiting" : view.sitePermission.state === "held" ? "browser.sitePermission.held" : view.sitePermission.state === "hidden" ? "browser.blocked.permissionHidden" : "browser.blocked.permissionTimeout",
            { origin: view.sitePermission.origin, permissions: browserSitePermissionList(view.sitePermission.permissions) })}
        </PaneNotice></PaneNoticePin>}
        {/* The login identity warning shows while the owner types into a login form: it must be in view (review P1-10 P1). */}
        {loginOrigin && <PaneNoticePin key={`login:${loginScope}`}><BrowserLoginWarning key={loginScope} disabled={!ready || working} openOwner={openOwner} dismiss={dismissLogin} identity={view?.identity} /></PaneNoticePin>}
        {/* Information below folds past two lines: what the page asked (download, popup, …), presenter, waits, hints. */}
        {ownerNotices.filter((notice) => !dismissedNotices.has(`notice:${notice.id}`)).map(notice => <BrowserOwnerNotice key={`${hostId}:${tabKey}:${notice.id}`} notice={notice}
          disabled={!ready && !preview} open={() => openOwnerNotice(notice.id)} onDismiss={() => dismissNotice(`notice:${notice.id}`)} />)}

        {/* 演讲者页: the deck's own presenter page is this tab (or the deck itself, audience only); the audience is its own window. */}
        {view?.presenter === "page" && hostId && <PaneNotice key="presenter" tone={view.presenterDisplayLost ? "warn" : "info"} data-browser-presenter="page" data-browser-presenter-lost={view.presenterDisplayLost ? "" : undefined}
          icon={<Icon name="present" />} tip={t(view.presenterDisplayLost ? "browser.presenter.pageLost" : view.presenterWindow ? "browser.presenter.pageWindow" : "browser.presenter.page")}
          actions={<>
            <button type="button" className={PANE_NOTICE_ACTION} disabled={working} onClick={() => presenter("presenterFocus")} data-browser-presenter-focus=""
              data-tip={t("browser.presenter.reshowHint")}>{t("browser.presenter.reshow")}</button>
            <button type="button" className={btn({ variant: "ghost", size: "sm" })} disabled={working} onClick={() => presenter("presenterEnd")} data-browser-presenter-end="">{t("browser.presenter.end")}</button>
          </>}>
          {t(view.presenterDisplayLost ? "browser.presenter.pageLost" : view.presenterWindow ? "browser.presenter.pageWindow" : "browser.presenter.page")}
        </PaneNotice>}
        {serviceWait.state === "waiting" && <PaneNotice key="service-wait" data-browser-service-wait="" icon={<Icon name="loading" className="animate-spin" />}>{t("browser.serviceWait.starting")}</PaneNotice>}
        {altAddress && <PaneNotice key="search-alt" data-browser-search-alt="" icon={<Icon name="search" />} tip={t("browser.search.altHint")} onDismiss={() => setAltAddress(null)}
          actions={<button type="button" className={PANE_NOTICE_ACTION} disabled={working} onClick={() => { const url = altAddress; setAltAddress(null); go(url); }}>{t("browser.search.alt", { url: altAddress })}</button>}>
          {t("browser.search.altHint")}
        </PaneNotice>}
        {!safeBrowserUrl(currentUrl) && <PaneNotice key="long-url" icon={<Icon name="info" />}>{t("browser.longUrl")}</PaneNotice>}
      </PaneNotices>
      <div className="relative min-h-0 flex-1">
        <div ref={host} data-browser-viewport className="absolute inset-0" style={{ visibility: !hostAvailable || crashed || invalidated ? "hidden" : "visible" }} />
        {nativeActive && nativeFrame ? (<>
          <img data-browser-native={nativeOccluded ? "frozen" : nativeState} src={nativeFrame} alt="" draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full select-none object-fill" />
          {nativeCover && <NativeCoverNotice cover={nativeCover} framed />}
        </>) : nativeActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background p-6 text-center" data-browser-native={nativeOccluded ? "overlay" : nativeState}>
            <Icon name="browser" size="xl" className="text-subtle" aria-hidden="true" />
            <p className="max-w-md truncate text-sm text-foreground">{view?.title || browserAddressText(currentUrl)}</p>
            {nativeCover && <NativeCoverNotice cover={nativeCover} framed={false} />}
          </div>
        )}
        <BrowserAgentCursor key={`${view?.guestId ?? "none"}:${view?.pageGeneration ?? 0}`} cue={view?.cursor} granted={!!granted && view?.control?.state === "granted"} visible={props.visible && !background && hostAvailable && !crashed && !invalidated} viewport={host} />
        {background && hostId && (view?.presenter === "active" || view?.presenter === "returning") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background p-6 text-center" data-browser-presenter={view.presenter}>
            <Icon name="present" size="xl" className="text-subtle" aria-hidden="true" />
            <p role="status" className="max-w-md text-sm text-foreground">{t(view.presenter === "active" ? "browser.presenter.active" : "browser.presenter.returning")}</p>
            {view.presenter === "active" && <>
              <p className="max-w-md text-xs text-subtle">{t("browser.presenter.activeHint")}</p>
              <div className="flex gap-2">
                <button type="button" className={btn()} disabled={working} onClick={() => presenter("presenterFocus")} data-browser-presenter-focus="">{t("browser.presenter.focus")}</button>
                <button type="button" className={btn()} disabled={working} onClick={() => presenter("presenterEnd")}>{t("browser.presenter.end")}</button>
              </div>
            </>}
          </div>
        )}
        {background && hostId && !view?.presenter && <BrowserBackgroundView hostId={hostId} tabKey={tabKey} title={view?.title || displayAddress} url={displayAddress} handover={!!view?.handover}
          operating={!!view?.control?.operating} agentName={view?.lease?.agentName} onFront={toFront}
          key={view.guestId + ":" + view.pageGeneration} native={nativeTab} guestId={view.guestId} pageGeneration={view.pageGeneration}
          thumbnailDesk={props.visible && (!nativeTab || view.nativeThumbnail) ? deskId : undefined} requestNative={bridge.browser?.native} />}
        {previewBackground && <BrowserBackgroundView hostId={BROWSER_PREVIEW_BACKGROUND.hostId} tabKey={BROWSER_PREVIEW_BACKGROUND.tabKey} title="Agent page" handover={false}
          operating agentName="Reader" onFront={() => {}} />}
        {(reloadedNote || previewReloaded) && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center">
            <span role="status" data-browser-reloaded="" data-tip={t("browser.reloadedHint")} className="pointer-events-auto flex h-6 items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 text-caption text-muted shadow-sm">
              <Icon name="refresh" size="xs" />{t("browser.reloaded")}
            </span>
          </div>
        )}
        {pwPrompt && pwShown(pwPrompt.promptId) && <PasswordPromptCard prompt={pwPrompt} onHide={() => setPwHidden(pwPrompt.promptId)} />}
        {pwOffer && pwShown(pwOffer.offerId) && !background && <FillOfferList offer={pwOffer} onHide={() => setPwHidden(pwOffer.offerId)} />}
        {newTabPage && hostId && <NewTabPage identityId={tabIdentity} hostId={hostId} onOpen={(url) => go(url)} />}
        {!previewBackground && !newTabPage && !(preview && background) && (preview || !hostAvailable || !bridge.browser || recoverable || (blank && !background)) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-xs text-subtle">
            <Icon name="browser" size="xl" />
            <p className="max-w-sm">{preview ? t("browser.preview") : !hostAvailable ? t("browser.noHost") : !bridge.browser ? t("browser.unavailable") : crashed ? t("browser.crashed") : recoverable ? t("browser.unavailable") : t("browser.blank")}</p>
            {recoverable && hostAvailable && <button className={btn()} disabled={working} onClick={reload}>{t("browser.reload")}</button>}
          </div>
        )}
      </div>
      {hostAvailable && (view?.loading || (!view && !preview && !error && bridge.browser)) && <p role="status" className="shrink-0 border-t border-border px-3 py-1 text-xs text-subtle">{t(view?.loading ? "browser.loading" : "browser.starting")}</p>}
    </div>
  );
}
