// WhatsApp (owner-only service, backend feat/whatsapp-browser-notifications): main watches one owner browser
// tab on the official https://web.whatsapp.com/ page on THIS desktop and posts generic service notifications.
// The renderer only reads main's watcher view (tab key, on/off, preview, status enum) and opens the tab;
// it never reads page content, QR codes or message text, and the tab is never offered to agents.
//
// 打开 WhatsApp: the saved tab key, else a fresh owner key main reserves (reserveOwnerTab: owner provenance
// lives in main); the tab opens on WhatsApp's own Shelf page (WhatsAppSite, owner 2026-12-04 — no longer a tab on
// 「我的浏览器」), and once main has mounted it on the WhatsApp page the key is bound with setWhatsAppWatch (main
// refuses a second key). A 浏览器 card still holding the bound key (saved before this page existed) moves to the page.
//
// Closing the page only hides it (owner 2026-12-04): while the tab is bound and read, the page stays mounted when it
// is closed, not in view or another workspace is shown (WhatsAppSite's hold), so reading and notifications go on and
// the next open shows the same tab at once. After a restart the module mounts it in the background (wakeWhatsApp).
// Settings → 停止读取 / 解除绑定 and turning the module off stop it as before.
import { create } from "zustand";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { bridge } from "../../bridge";
import type { ModuleServices } from "../slots";
import { closeSideInstances } from "../../lib/sideServices";
import { findInstanceAnywhere, instanceAnywhere, useSide } from "../../lib/sideLayoutStore";
import { useSideKeep } from "../../lib/sideKeep";
import { locate, shelfOfPage } from "../../lib/sideLayout";
import { collapseShelfNow } from "../../lib/shelves";
import { claimSiteTab, closeSitePageTab, type SitePageState } from "../../lib/sitePages";
import { WHATSAPP_PAGE_KIND, WHATSAPP_URL, whatsAppError, type WhatsAppError, type WhatsAppWatch } from "./model";

/** The browser module's tab component (lib/sideKinds names only its service card). */
const BROWSER_TAB = "browser.tab";
const BIND_WAIT_MS = 30_000;
const BIND_STEP_MS = 750;

/** The calls this module uses (HostBrowserBridge; the WhatsApp ones are optional there: an older desktop main lacks them). */
export interface WhatsAppBridge {
  whatsAppWatch(): Promise<WhatsAppWatch>;
  setWhatsAppWatch(tabKey: string, enabled: boolean, preview: boolean): Promise<WhatsAppWatch>;
  unbindWhatsAppWatch?(tabKey: string): Promise<WhatsAppWatch>;
  reserveOwnerTab(): Promise<{ tabKey: string }>;
  list(): Promise<{ tabKey: string; url: string }[]>;
}

/** The preview's stand-in (mock.ts installs it; never in a production bundle). */
declare global {
  interface Window {
    __cutexMockWhatsApp?: WhatsAppBridge;
  }
}

/** main's watcher on this desktop; null = this app has none (older desktop main, or no browser). */
export function whatsAppBridge(): WhatsAppBridge | null {
  const host = bridge.browser?.forHost(LOCAL_HOST_ID);
  if (host?.whatsAppWatch && host.setWhatsAppWatch) {
    const { whatsAppWatch, setWhatsAppWatch, unbindWhatsAppWatch } = host;
    return {
      whatsAppWatch: () => whatsAppWatch.call(host),
      setWhatsAppWatch: (tabKey, enabled, preview) => setWhatsAppWatch.call(host, tabKey, enabled, preview),
      ...(unbindWhatsAppWatch ? { unbindWhatsAppWatch: (tabKey: string) => unbindWhatsAppWatch.call(host, tabKey) } : {}),
      reserveOwnerTab: () => host.reserveOwnerTab(),
      list: () => host.list(),
    };
  }
  if (import.meta.env.DEV && !bridge.browser && typeof window !== "undefined") return window.__cutexMockWhatsApp ?? null;
  return null;
}

interface WatchStore {
  watch: WhatsAppWatch | null;
  /** The bridge exists (false: hide the WhatsApp parts). */
  available: boolean;
  error: WhatsAppError | null;
  opening: boolean;
}

export const useWhatsApp = create<WatchStore>(() => ({ watch: null, available: false, error: null, opening: false }));

export async function refreshWhatsApp(): Promise<void> {
  const api = whatsAppBridge();
  if (!api) return useWhatsApp.setState({ available: false, watch: null });
  try {
    useWhatsApp.setState({ available: true, watch: await api.whatsAppWatch(), error: null });
  } catch (e) {
    useWhatsApp.setState({ available: true, error: whatsAppError(e) });
  }
}

/** Polls main's view while something shows it (status changes come from the page, not from the owner). */
export function watchWhatsApp(signal: AbortSignal, everyMs = 5_000): void {
  void refreshWhatsApp();
  const timer = setInterval(() => void refreshWhatsApp(), everyMs);
  signal.addEventListener("abort", () => clearInterval(timer));
}

export async function setWhatsAppPreview(preview: boolean): Promise<void> {
  const api = whatsAppBridge();
  const w = useWhatsApp.getState().watch;
  if (!api || !w?.tabKey) return;
  try {
    useWhatsApp.setState({ watch: await api.setWhatsAppWatch(w.tabKey, w.enabled, preview), error: null });
  } catch (e) {
    useWhatsApp.setState({ error: whatsAppError(e) });
  }
}

/** 停止读取 / 恢复读取: keeps the tab key (re-linking reuses the same owner tab). */
export async function setWhatsAppEnabled(enabled: boolean): Promise<void> {
  const api = whatsAppBridge();
  const w = useWhatsApp.getState().watch;
  if (!api || !w?.tabKey) return;
  try {
    useWhatsApp.setState({ watch: await api.setWhatsAppWatch(w.tabKey, enabled, w.preview), error: null });
  } catch (e) {
    useWhatsApp.setState({ error: whatsAppError(e) });
  }
}

/**
 * 解除绑定: main forgets the tab (tabKey null, reading off); the page, the WhatsApp login and the history stay. The next
 * 打开 WhatsApp binds a fresh owner tab. Closing the bound tab releases it too (main), seen on the next refresh.
 */
export function canUnbindWhatsApp(): boolean {
  return !!whatsAppBridge()?.unbindWhatsAppWatch && !!useWhatsApp.getState().watch?.tabKey;
}

export async function unbindWhatsApp(): Promise<void> {
  const api = whatsAppBridge();
  const w = useWhatsApp.getState().watch;
  if (!api?.unbindWhatsAppWatch || !w?.tabKey) return;
  try {
    useWhatsApp.setState({ watch: await api.unbindWhatsAppWatch(w.tabKey), error: null });
  } catch (e) {
    useWhatsApp.setState({ error: whatsAppError(e) });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const onWhatsApp = (url: string) => {
  try {
    return new URL(url).origin === new URL(WHATSAPP_URL).origin;
  } catch {
    return false;
  }
};

let reserving: Promise<string | null> | null = null;
/** The bound tab's key, else one fresh owner key main reserves (shared by concurrent asks); null: no watcher here. */
export function ensureWhatsAppKey(): Promise<string | null> {
  const api = whatsAppBridge();
  if (!api) return Promise.resolve(null);
  reserving ??= (async () => {
    try {
      const current = useWhatsApp.getState().watch ?? (await api.whatsAppWatch());
      if (!useWhatsApp.getState().watch) useWhatsApp.setState({ available: true, watch: current });
      return current.tabKey ?? (await api.reserveOwnerTab()).tabKey;
    } catch (e) {
      useWhatsApp.setState({ error: whatsAppError(e) });
      return null;
    } finally {
      // A reserved key is kept by the page that asked; the next ask (another tab) reserves anew unless bound.
      setTimeout(() => { reserving = null; }, 0);
    }
  })();
  return reserving;
}

/** First time (or after 停止读取, from 打开 WhatsApp): bind once main has mounted the tab on the WhatsApp page. */
export async function bindWhatsAppTab(tabKey: string, preview: boolean): Promise<void> {
  const api = whatsAppBridge();
  if (!api) return;
  const until = Date.now() + BIND_WAIT_MS;
  let error: WhatsAppError = { key: "whatsapp.bindTimeout" };
  while (Date.now() < until) {
    const tabs = await api.list().catch(() => []);
    if (tabs.some((t) => t.tabKey === tabKey && onWhatsApp(t.url))) {
      // main accepts the tab only once its page has finished loading (whatsapp_owner_tab_required before): ask again.
      try {
        useWhatsApp.setState({ watch: await api.setWhatsAppWatch(tabKey, true, preview), error: null });
        return;
      } catch (e) {
        error = whatsAppError(e);
        if (error.key === "credential.keyringUnavailable") break;
      }
    }
    await sleep(BIND_STEP_MS);
  }
  useWhatsApp.setState({ error });
}

/** The page's tab is the bound one and main reads it: closing the page only hides it. */
export function readingTab(tabKey: string | undefined): boolean {
  const w = useWhatsApp.getState().watch;
  return !!tabKey && !!w?.enabled && w.tabKey === tabKey && whatsAppBridge() !== null;
}

/** Its page in view: its Shelf folds to its Rail (收起); the page, its Rail button and the unread badge stay. */
export function hideWhatsAppPage(instanceId: string): void {
  const { layout } = useSide.getState();
  const at = locate(layout, instanceId);
  const shelf = at ? shelfOfPage(layout, at.page.id) : null;
  if (shelf && layout.open && !shelf.collapsed && shelf.active === at!.page.id) collapseShelfNow(shelf.id);
}

let wakeSide: Pick<ModuleServices["side"], "openHeld"> | null = null;
/**
 * The page's close (its ×, 关闭页, 关闭其他) while the bound tab is read: the page stays, out of view (`hideOnClose`,
 * Shelf close audit 2026-12-21; true = hidden, so nothing closes).
 */
export function hideWhatsAppOnClose(instance: { id: string; state: SitePageState }): boolean {
  if (!readingTab(instance.state.tabKey) || !instanceAnywhere(instance.id)) return false;
  hideWhatsAppPage(instance.id);
  return true;
}

/**
 * The page's clean-up once it left the Shelf. Taken away with its page (删除这一页 / 关闭 Shelf, once the undo is gone)
 * while its tab is read: the tab keeps being read, so the page comes back in the background. Any other tab closes as
 * before (main releases a binding with it).
 */
export async function closeWhatsAppPage(instance: { id: string; binding: { hostId: string }; state: SitePageState }): Promise<boolean> {
  const { tabKey } = instance.state;
  if (readingTab(tabKey)) {
    if (!hideWhatsAppOnClose(instance) && wakeSide) wakeWhatsApp(wakeSide, true);
    return true;
  }
  if (tabKey) await closeSitePageTab(instance.binding.hostId, tabKey);
  return true;
}

/**
 * The bound tab being read is mounted in the background while nobody looks (after a restart, or once its page was taken
 * away): WhatsApp's page — restored, or (`create`) made anew without coming into view — opened held, so main keeps
 * reading it. Nothing when it is held already or main does not read a tab; a refusal (the Shelf or this computer's
 * host not ready yet) is retried on the next call. "created": a page was made.
 */
export function wakeWhatsApp(side: Pick<ModuleServices["side"], "openHeld">, create: boolean): "held" | "created" | "no" {
  wakeSide = side;
  const w = useWhatsApp.getState().watch;
  if (!w?.enabled || !w.tabKey || !whatsAppBridge()) return "no";
  if (Object.values(useSideKeep.getState().holds).some((h) => h.inst.kind === WHATSAPP_PAGE_KIND)) return "held";
  const page = findInstanceAnywhere((inst) => inst.kind === WHATSAPP_PAGE_KIND);
  if (!page && !create) return "no";
  // openHeld changes the layout before it takes the hold, and the module wakes on layout changes: once at a time.
  if (waking) return "no";
  waking = true;
  try {
    const opened = side.openHeld(WHATSAPP_PAGE_KIND, { tabKey: w.tabKey }, { binding: { kind: "host", hostId: LOCAL_HOST_ID } });
    if (opened.status !== "opened") return "no";
    return opened.reused ? "held" : "created";
  } finally {
    waking = false;
  }
}
let waking = false;

/** The open of WhatsApp's own page (this computer's host, the fixed page 「WhatsApp」). */
const pageOptions = (show: boolean) => ({ binding: { kind: "host" as const, hostId: LOCAL_HOST_ID }, ...(show ? { reveal: true, focus: true } : { reveal: false, focus: false }) });

const browserCardOf = (tabKey: string) =>
  findInstanceAnywhere((inst) => inst.kind === BROWSER_TAB && inst.binding.hostId === LOCAL_HOST_ID && !!inst.state && typeof inst.state === "object" && !Array.isArray(inst.state) && inst.state.tabKey === tabKey);

let moving = false;
/**
 * A 浏览器 card still showing the bound tab (saved before WhatsApp had its own page, or reopened from somewhere old): it
 * closes — the tab itself stays (claimed: the browser module's close leaves it) — and WhatsApp's page opens with the key.
 * Returns whether one moved.
 */
export async function moveWhatsAppBrowserCard(side: Pick<ModuleServices["side"], "open">, show = false): Promise<boolean> {
  const key = useWhatsApp.getState().watch?.tabKey;
  if (!key || moving) return false;
  const ids: string[] = [];
  for (let id = browserCardOf(key); id && !ids.includes(id); id = browserCardOf(key)) {
    ids.push(id);
    moving = true;
    const release = claimSiteTab(LOCAL_HOST_ID, key);
    try { await closeSideInstances([id]); } finally { release(); }
  }
  moving = false;
  if (!ids.length) return false;
  // The old card's page lets go of the tab first (one view of a tab at a time), then the page shows it.
  await sleep(MOVE_SETTLE_MS);
  side.open(WHATSAPP_PAGE_KIND, { tabKey: key }, pageOptions(show));
  return true;
}
const MOVE_SETTLE_MS = 800;

/**
 * 打开 WhatsApp: shows WhatsApp's own page with the owner tab (re-opening a closed one with its key) and binds it the
 * first time. Returns false when the page could not open (browser module off): the caller says so.
 */
export async function openWhatsApp(side: Pick<ModuleServices["side"], "open">): Promise<boolean> {
  const api = whatsAppBridge();
  if (!api) return false;
  useWhatsApp.setState({ opening: true, error: null });
  try {
    const current = useWhatsApp.getState().watch ?? (await api.whatsAppWatch());
    useWhatsApp.setState({ available: true, watch: current });
    if (await moveWhatsAppBrowserCard(side, true)) {
      if (!current.enabled && current.tabKey) await bindWhatsAppTab(current.tabKey, current.preview);
      return true;
    }
    const tabKey = await ensureWhatsAppKey();
    if (!tabKey) return false;
    const opened = side.open(WHATSAPP_PAGE_KIND, { tabKey }, pageOptions(true));
    if (opened.status !== "opened") return false;
    if (current.tabKey === tabKey && current.enabled) return true;
    await bindWhatsAppTab(tabKey, current.preview);
    return true;
  } catch (e) {
    useWhatsApp.setState({ error: whatsAppError(e) });
    return true;
  } finally {
    useWhatsApp.setState({ opening: false });
  }
}
