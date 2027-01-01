// Module activation: Ctrl+K (⌘K on macOS) anywhere opens the palette over everything; again (or Esc)
// closes it. The palette is its own small React root on <body> (no slot is needed for a window-level
// overlay: it mounts on open and unmounts on close, so it reads the current locale each time).
// A focused terminal keeps Ctrl+K (readline kill-line): xterm handles the key first and we skip
// handled keys (lib/browserCapture shortcutKeyUsed).
import { isImeComposing } from "../../lib/ime";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider, type MessageKey } from "../../i18n";
import { shortcutKeyUsed } from "../../lib/browserCapture";
import { isMac } from "../../lib/openModifiers";
import { isFullWindowPage } from "../../lib/paneKinds";
import { usePanes } from "../../lib/paneStore";
import { setQuickFindHandler } from "../../lib/quickFind";
import { openServiceTab } from "../../lib/services";
import { sideShowsHost } from "../../lib/sideServices";
import { openRef, screenOf } from "../../lib/workspaces";
import { agentEffect, refEffect } from "../../lib/workspaceEffects";
import type { Foretell } from "../../lib/foretell";
import type { ModuleContext } from "../slots";
import { isQuickSwitchKey, MESSAGE_SEARCH_ROW, parseRecent, planOpen, pushRecent, type OpenPlan, type QsItem, type QsScreen } from "./model";
import { runOpen } from "./open";
import { Palette } from "./Palette";
import { showShelfPage } from "./shelfPages";
import { activeAppWindow, onEveryAppWindow } from "../../lib/appWindowSet";
import { OwnerDocumentContext } from "../../lib/ownerContext";
import { isHTMLElement } from "../../lib/ownerWindow";

const RECENT_PREF = "recent";

let mounted: { root: Root; el: HTMLElement; opener: Element | null } | null = null;
let current: ModuleContext | null = null;

export function isQuickSwitchOpen(): boolean {
  return mounted !== null;
}

/** Closes the palette; `restoreFocus`: back to what had the focus before (Esc / a click outside). */
export function closeQuickSwitch(restoreFocus = true): void {
  const m = mounted;
  if (!m) return;
  mounted = null;
  m.root.unmount();
  m.el.remove();
  if (restoreFocus && isHTMLElement(m.opener) && m.opener.isConnected) m.opener.focus({ preventScroll: true });
}

/** The workspaces on screen now (what Ctrl/⌘+↵ does depends on them; the palette is modal, so read once per open). */
function paletteScreen(): QsScreen {
  const screen = screenOf(usePanes.getState().layout);
  const other = screen.panes.length >= 2 ? screen.panes.find((p) => p.paneId !== screen.focused) : undefined;
  return { workspaces: screen.panes.length, otherHostId: other?.sessionId ? other.hostId : null, fullWindowPage: isFullWindowPage };
}

/**
 * What opening `item` does, computed once for the selected row's preview AND its open (docs/design/008-foretell.md):
 * an agent = lib/workspaceEffects agentEffect (替换 / 并排); a service / artifact / page going through lib/workspaces
 * openRef (beside) = refEffect (`onFail`: nothing opened). The plan runs that effect's `run`. Other opens (a Shelf
 * tab in place, the system browser, a Shelf page) foretell nothing and keep their plan.
 */
export function itemEffect(item: QsItem, beside: boolean, onFail?: (reason: string) => void): { foretell: Foretell | null; plan: OpenPlan } {
  const t = item.target;
  // 「在消息记录里搜「…」」: lib/messageSearch decides where (Enter: the main area; Ctrl/⌘+Enter: a Shelf page), as the
  // sidebar's button and Ctrl+Shift+K do (owner 2026-12-14). Loaded on use: it reaches the workspaces.
  if (item.id === MESSAGE_SEARCH_ROW && t.kind === "page") {
    const q = typeof t.params?.q === "string" ? t.params.q : "";
    return { foretell: null, plan: { via: "run", run: async () => (await import("../../lib/messageSearch")).openMessageSearch({ q }, { newInstance: beside, focus: true }) } };
  }
  if (t.kind === "agent") {
    const e = agentEffect({ hostId: t.hostId, key: t.sessionId, title: item.title }, beside ? "beside" : "replace");
    return { foretell: e.foretell, plan: { via: "run", run: () => e.run() } };
  }
  const plan = planOpen(t, beside, sideShowsHost, item.title, paneOfHost);
  if (plan.via !== "workspace") return { foretell: null, plan };
  const e = refEffect(plan.ref, plan.mode, { ...(plan.pageParams ? { pageParams: plan.pageParams } : {}), ...(plan.paneId ? { paneId: plan.paneId } : {}), ...(onFail ? { onFail } : {}) });
  return { foretell: e.foretell, plan: { via: "run", run: () => e.run() } };
}

/** A workspace on screen showing an agent of `hostId` (the focused one first). */
export function paneOfHost(hostId: string): string | null {
  const screen = screenOf(usePanes.getState().layout);
  const panes = screen.panes.filter((p) => p.hostId === hostId && !!p.sessionId);
  return (panes.find((p) => p.paneId === screen.focused) ?? panes[0])?.paneId ?? null;
}

const itemForetell = (item: QsItem, beside: boolean): Foretell | null => itemEffect(item, beside).foretell;

/** Opens in `view`: the app window the owner is in (a desk window too, multi-window). */
export function openQuickSwitch(view: Window = activeAppWindow(), typed?: { query: string; openWhenFound: boolean }): void {
  const ctx = current;
  if (mounted || !ctx || typeof document === "undefined") return;
  const doc = view.document;
  const el = doc.createElement("div");
  el.dataset.quickSwitch = "";
  doc.body.appendChild(el);
  const root = createRoot(el);
  mounted = { root, el, opener: doc.activeElement };
  const recent = parseRecent(ctx.prefs.get(RECENT_PREF, []));
  // Its subtree's window is `view` (lib/ownerContext): popovers, listeners and frames there too.
  root.render(createElement(OwnerDocumentContext.Provider, { value: doc }, createElement(I18nProvider, null, createElement(Palette, { recent, mac: isMac(), screen: paletteScreen(), showsHost: sideShowsHost, hostReach: (hostId: string) => sideShowsHost(hostId) || paneOfHost(hostId) !== null, onClose: () => closeQuickSwitch(), onOpen: (item: QsItem, beside: boolean) => void openItem(ctx, item, beside), onDragOut: () => closeQuickSwitch(false), foretellOf: itemForetell, view, ...(typed ? { initialQuery: typed.query, openWhenFound: typed.openWhenFound } : {}) }))));
}

async function openItem(ctx: ModuleContext, item: QsItem, beside: boolean): Promise<void> {
  // A disabled row (an artifact still being looked up, or one that cannot open) keeps the palette and its query.
  if (item.disabled) return;
  closeQuickSwitch(false);
  // The 消息搜索 row is a search, not a place: never a recent.
  try {
    if (item.id !== MESSAGE_SEARCH_ROW) ctx.prefs.set(RECENT_PREF, pushRecent(parseRecent(ctx.prefs.get(RECENT_PREF, [])), item.id, Date.now()).map((r) => ({ id: r.id, at: r.at })));
  } catch {
    // storage full / off: recents are a convenience
  }
  // refEffect's open reports "unavailable" when nothing opened (lib/workspaces openRef false).
  const failed = (reason: string) => void (ctx.signal.aborted || notifyFailed(ctx, item, reason === "unavailable" ? "not-opened" : reason));
  const outcome = await runOpen(itemEffect(item, beside, failed).plan, {
    panesOpen: (kind, params, opts) => ctx.services.panes.open(kind, params, opts),
    refsOpen: (ref) => ctx.services.refs.open(ref),
    openServiceTab: async (slug, hostId) => void (await openServiceTab({ slug }, hostId)),
    openShelfPage: (pageId) => showShelfPage(pageId),
    openRef: (ref, mode, opts) => openRef(ref, mode, opts),
  });
  if (outcome.ok || ctx.signal.aborted) return;
  notifyFailed(ctx, item, outcome.reason);
}

/** 「打不开 X：原因」 (`why`: "not-opened", a `side.reason.*` id, or an error message). */
function notifyFailed(ctx: ModuleContext, item: QsItem, why: string): void {
  if (why === "not-opened") {
    ctx.services.ui.notice(ctx.t("quick-switch.failed", { name: item.title, reason: ctx.t("quick-switch.notOpened") }), "error");
    return;
  }
  const known = `side.reason.${why}`;
  const reason = /^[a-z-]+$/.test(why) ? ctx.t(known as MessageKey) : why;
  ctx.services.ui.notice(ctx.t("quick-switch.failed", { name: item.title, reason: reason === known ? why : reason }), "error");
}

export function startQuickSwitch(ctx: ModuleContext): void {
  current = ctx;
  if (typeof window === "undefined") return;
  const onKey = (e: KeyboardEvent) => {
    if (mounted || isImeComposing(e) || shortcutKeyUsed(e) || !isQuickSwitchKey(e)) return;
    e.preventDefault();
    openQuickSwitch((e.currentTarget as Window | null) ?? window);
  };
  // A reference from rendered text (the selection menu): a fresh palette with it typed in (lib/quickFind).
  const stopFind = setQuickFindHandler((query, opts) => {
    closeQuickSwitch(false);
    openQuickSwitch(opts.view ?? activeAppWindow(), { query, openWhenFound: opts.openWhenFound });
  });
  // Every app window (multi-window: desk windows too, lib/appWindowSet).
  const stopKeys = onEveryAppWindow((win) => {
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  });
  ctx.signal.addEventListener(
    "abort",
    () => {
      stopKeys();
      stopFind();
      if (current === ctx) {
        current = null;
        closeQuickSwitch(false);
      }
    },
    { once: true },
  );
}
