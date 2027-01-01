// WhatsApp's own Shelf page (owner 2026-12-04: 「希望 whatsapp 这种可以获得独立 shelf，而不是依托于那个我的浏览器……这样我方便
// 找」): the one owner browser tab main watches, shown with slim chrome (lib/sitePages) on a fixed page 「WhatsApp」 with its
// own Rail icon and the unread count (the page's own title, `(3) WhatsApp`) as the Rail badge. Same tab, partition,
// identity and main-side admission as before; nothing new reaches main.
// Closing it only hides it while main reads the tab (owner 2026-12-04): the page holds itself mounted (keepMounted,
// not counted against the window's holds), so the tab keeps running when the page is closed, not in view or another
// workspace is shown; 停止读取 / 解除绑定 let it go.
import { useCallback, useEffect, useRef } from "react";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { bridge } from "../../bridge";
import { useI18n } from "../../i18n";
import { markUncappedHold } from "../../lib/sideKeep";
import { claimSiteTab, SitePageBody, SitePageControls, titleCount, useSitePageView, type SitePage, type SitePageState } from "../../lib/sitePages";
import type { SideBodyProps, SideTabInfo, SideTabProps } from "../slots";
import type { Json } from "../types";
import { WHATSAPP_URL, whatsAppErrorText } from "./model";
import { bindWhatsAppTab, ensureWhatsAppKey, useWhatsApp } from "./whatsapp";

export const WHATSAPP_SITE: SitePage = { origin: new URL(WHATSAPP_URL).origin, home: WHATSAPP_URL };

export type WhatsAppParams = { tabKey?: string };

const TAB_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isKey = (v: unknown): v is string => typeof v === "string" && TAB_KEY.test(v);

/** Open params: the owner tab's key, or none (the page asks main for the bound / a fresh key itself). */
export function parseWhatsAppParams(raw: Json): WhatsAppParams | null {
  if (raw === null || raw === undefined) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.tabKey === undefined) return {};
  return isKey(raw.tabKey) ? { tabKey: raw.tabKey } : null;
}
export function initWhatsApp(params: WhatsAppParams, previous: SitePageState | null): SitePageState {
  // The bound tab wins: a reopen with another key keeps the page's own tab (main refuses a second binding anyway).
  const tabKey = isKey(previous?.tabKey) ? previous.tabKey : params.tabKey ?? "";
  return { url: WHATSAPP_URL, title: previous?.title ?? "", tabKey };
}
export function restoreWhatsApp(raw: Json, version: number): SitePageState | null {
  if (version !== 1 || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return { url: WHATSAPP_URL, title: typeof raw.title === "string" ? raw.title.slice(0, 200) : "", tabKey: isKey(raw.tabKey) ? raw.tabKey : "" };
}

export function useWhatsAppTab(props: SideTabProps<SitePageState>): SideTabInfo {
  const { t } = useI18n();
  const view = useSitePageView(props.hostId, props.instance.state.tabKey);
  const unread = titleCount(view?.title ?? props.instance.state.title);
  return { title: t("whatsapp.title"), ...(unread ? { attention: unread, tooltip: t("whatsapp.unread", { count: unread }) } : {}) };
}

export function WhatsAppSiteBody(props: SideBodyProps<SitePageState>) {
  const { t } = useI18n();
  const { tabKey } = props.instance.state;
  const error = useWhatsApp((s) => s.error);
  const { setState, instance } = props;
  // No key yet (opened from a launcher): the bound tab's, else a fresh owner key main reserves.
  useEffect(() => {
    if (tabKey) return;
    let live = true;
    void ensureWhatsAppKey().then((key) => {
      if (live && key) setState({ ...instance.state, tabKey: key });
    });
    return () => { live = false; };
  }, [tabKey, instance.state, setState]);
  // Opened from a launcher with nothing bound yet: bind this tab once main has it on WhatsApp (as 打开 WhatsApp does).
  const unbound = useWhatsApp((s) => s.available && !!s.watch && s.watch.tabKey === null);
  useEffect(() => {
    if (tabKey && unbound) void bindWhatsAppTab(tabKey, useWhatsApp.getState().watch?.preview ?? false);
  }, [tabKey, unbound]);
  // This page holds the tab: a stray 浏览器 card of the same key never closes it.
  useEffect(() => (tabKey ? claimSiteTab(props.hostId ?? LOCAL_HOST_ID, tabKey) : undefined), [props.hostId, tabKey]);
  // Read by main: stay mounted (see the header). The browser body's own holds (an agent's lease, sound) share the one
  // hold: its release leaves ours.
  const reading = useWhatsApp((s) => !!tabKey && !!s.watch?.enabled && s.watch.tabKey === tabKey);
  const keepRef = useRef(props.keepMounted);
  keepRef.current = props.keepMounted;
  const wants = useRef({ page: false, body: false });
  const id = instance.id;
  useEffect(() => {
    if (!reading) return;
    wants.current.page = true;
    markUncappedHold(id, true);
    keepRef.current(true);
    return () => {
      wants.current.page = false;
      if (!wants.current.body) { markUncappedHold(id, false); keepRef.current(false); }
    };
  }, [reading, id]);
  const keepMounted = useCallback((hold: boolean) => {
    wants.current.body = hold;
    return keepRef.current(hold || wants.current.page);
  }, []);
  if (!tabKey)
    return <div className="flex h-full items-center justify-center p-6 text-center text-meta text-subtle" data-whatsapp-site-pending="">
      {error ? whatsAppErrorText(error, t, bridge?.platform) : t("whatsapp.opening")}
    </div>;
  return <SitePageBody {...props} keepMounted={keepMounted} site={WHATSAPP_SITE} />;
}

/** The page's ⟳ (and ‹ while it left WhatsApp) in its pane header, before the window controls. */
export function WhatsAppHeadActions(props: SideBodyProps<SitePageState>) {
  return <SitePageControls instanceId={props.instance.id} />;
}
