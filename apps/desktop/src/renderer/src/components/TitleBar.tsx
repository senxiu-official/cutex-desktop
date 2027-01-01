// The window bar (DESIGN §4.13; owner 2026-10-21 header split, variant A — prototype
// .claude/preview-design-v1.html §1): only what belongs to the whole window. Left: the agent-list toggle
// (the logo; Ctrl/⌘+B) + host scope (components/HostSwitcher.tsx), then the app's entries (sidebar v5, design 040
// §4.1: a divider + flat icons — 新建智能体, 快速启动, 委托, 审批, 显示桌面 (owner 2026-10-23, components/ShowDesktopButton), ⋯;
// components/SidebarNav TitleBarEntries). Middle: the open page's breadcrumb (PageTitle) and the search field
// (`window.search`, contract 1.19 §26: ⌘K quick switcher). Right: the launcher bar — pinned launchers, ＋ (new / layout / {{shelf}} menu), the side
// toggle (components/side/TitleBarLaunchers) — + window controls. Everything about a conversation (agent,
// role, project, state, host · cwd · branch) is in that conversation column's own header
// (components/ConversationHeader.tsx), so two columns side by side each show their own.
// Windows keeps native caption buttons (titleBarOverlay, recolored to the theme); macOS keeps the
// traffic lights; Linux gets drawn buttons.
import { useCallback, useEffect, useMemo, useState } from "react";
import { VoiceCallChip } from "./VoiceCall";
import { rememberBootBackground } from "../lib/bootSplash";
import { Icon } from "@cutex-desktop/ui-icons";
import { bridge } from "../bridge";
import { captionColors } from "../../../shared/windowChrome";
import { useI18n } from "../i18n";
import { toggleSidebarRail } from "../lib/prefs";
import { useOpenPage, useSlot } from "../modules/react";
import type { AppSlotEntry } from "../modules/slots";
import { useApp } from "../store";
import { PageTitle } from "./PageTitle";
import { WindowButtons } from "./WindowControls";
import { TitleBarLaunchers } from "./side/TitleBarLaunchers";
import { useAppLogo } from "../lib/appIcon";
import { HostSwitcher } from "./HostSwitcher";
import { TitleBarEntries } from "./SidebarNav";
import { RestoreChip } from "./RestoreBanner";
import { toggleSettingsFromNav } from "../lib/openSettings";
import { matchesCommand } from "../lib/keybindings";
import { useBindingLabel, withKey } from "../lib/useKeybindings";
import { appSchemeNow } from "../lib/theme";
import { useOwnerWindow } from "../lib/ownerContext";
import { useSidebarCollapsed, useSidebarPeek } from "../lib/windowSidebar";
import { usePortrait } from "../lib/portrait";
import { createPeekRest } from "../lib/sidebarPeek";
import { useWindowKey } from "../lib/windowScope";
import { IdentityChip } from "./IdentityMenu";
import { ICON_GHOST } from "./Button";
import { sharedResizeObserver } from "../lib/resizeHub";
import { contentBox } from "../lib/sizeFlags";
import { Kbd } from "./MenuParts";

const win = bridge.window;
const NO_DRAG = "[app-region:no-drag]";
// The shared bar icon button (components/Button ICON_GHOST: 28 px square, hover, pressed fill and press-in, focus ring,
// disabled; owner 2026-11-18: the bar had a hover face only). Every button here is no-drag: the window drag region would
// swallow its pointer events.
const ICON_BTN = `${NO_DRAG} ${ICON_GHOST}`;

/**
 * Keep the native window in the app's colours (theme and palette can change at runtime): the Windows
 * caption buttons' symbols (their fill is transparent: the window bar shows through, shared/windowChrome), and on every platform the window background main paints before the page (no flash of
 * the default colour at the next start with 宣纸 / 暮色 …).
 */
function useChromeColors() {
  const ownerWin = useOwnerWindow();
  useEffect(() => {
    if (!win) return;
    const sync = () => {
      const css = getComputedStyle(document.documentElement);
      const color = css.getPropertyValue("--win").trim();
      // Windows: the caption buttons' fill stays transparent, only the symbols follow the theme (docs/design/029).
      if (color && win.nativeControls === "right") void win.setChrome(captionColors({ fg: css.getPropertyValue("--fg"), win: color }));
      if (color) void win.setBackground?.(color);
      // The next start's icon background (lib/bootSplash): kept per light / dark, so 跟随系统 picks the matching one.
      if (color) rememberBootBackground(appSchemeNow(), color);
      // cutex's own pages in the in-app browser follow the app's light / dark (main/appScheme).
      void win.setScheme?.(appSchemeNow());
    };
    sync();
    const media = ownerWin.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-light-palette", "data-dark-palette"] });
    return () => {
      media.removeEventListener("change", sync);
      observer.disconnect();
    };
  }, []);
}

// The search field's own minimum (its `min-w`) and the width that brings it back from the compact button. The gap is
// wider than what going compact frees (the button moves to the actions, the restore chip drops its word), so the bar
// does not flap at the threshold (audit 2026-12-01: in portrait at 150 % the actions covered the field).
const SEARCH_MIN = 120;
const SEARCH_BACK = 184;

/** True while the bar's middle (content box, CSS px) is too narrow for the search field: it becomes a button. */
function useNarrowTitle(): [ref: (el: HTMLElement | null) => (() => void) | undefined, narrow: boolean] {
  const [narrow, setNarrow] = useState(false);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return undefined;
    // The middle can be squeezed to nothing (0 wide) while the bar is laid out: only a box with no height is unmeasured.
    const apply = (width: number, height: number) => {
      if (height <= 0) return;
      setNarrow((was) => (was ? width < SEARCH_BACK : width < SEARCH_MIN));
    };
    const box = contentBox(el);
    apply(box.width, box.height);
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = sharedResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) apply(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, narrow];
}

/** The search field in the middle of the window bar: the first shown `window.search` item (§26); `compact` = icon button. */
function WindowSearch({ compact = false }: { compact?: boolean }) {
  const entry = useSlot("window.search").find((e) => e.mode === "show");
  return entry ? <SearchField key={entry.item.id} entry={entry} compact={compact} /> : null;
}

function SearchField({ entry, compact }: { entry: AppSlotEntry<"window.search">; compact: boolean }) {
  const { t } = useI18n();
  const item = entry.item;
  const text = t(item.placeholderKey);
  const keys = item.keys?.() ?? "";
  if (compact)
    return (
      <button onClick={() => item.open()} data-tip={keys ? `${text} (${keys})` : text} aria-label={text} data-window-bar="search" className={ICON_BTN}>
        <Icon name="search" size="md" />
      </button>
    );
  return (
    <button
      onClick={() => item.open()}
      data-tip={keys ? `${text} (${keys})` : text}
      aria-label={text}
      data-window-bar="search"
      className={`${NO_DRAG} titlebar-capsule flex h-7 w-[340px] max-w-full min-w-[120px] shrink items-center gap-2 rounded-ctl bg-surface-2 pr-2 pl-2.5 text-ui/[inherit] text-subtle hover:bg-[color-mix(in_srgb,var(--fg)_9%,var(--surface-2))] active:bg-[color-mix(in_srgb,var(--fg)_15%,var(--surface-2))] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent`}
    >
      <Icon name="search" className="shrink-0" />
      <span className="min-w-0 flex-1 truncate text-left">{text}</span>
      {keys && <Kbd>{keys}</Kbd>}
    </button>
  );
}

export function TitleBar() {
  // 20 px in the 28 px button (owner 2026-11-28: 16 px read too small); .app-logo-mark adds the dark theme's halo.
  const logo = useAppLogo(20);
  const ownerWin = useOwnerWindow();
  const { t } = useI18n();
  // Collapsed = fully hidden with the left-edge pop-out (Ctrl/⌘+B; this window's own choice,
  // lib/windowSidebar useSidebarCollapsed). Hovering the logo pops it out without pinning it.
  const sidebarOpen = !useSidebarCollapsed();
  // Portrait (lib/portrait): the sidebar is never in the flow; held shown over the stack it is what the logo toggles —
  // its tooltip, icon and aria-expanded say so (the bar keeps its collapsed layout: nothing is docked).
  const held = usePortrait((s) => s.orientation === "portrait" && s.prefs.sidebarShown);
  const shown = sidebarOpen || held;
  const peek = useSidebarPeek.of(useWindowKey());
  const logoRest = useMemo(() => createPeekRest(() => peek.setState({ popped: true })), [peek]);
  // A full-window page (设置) brings its own nav (Aside): no sidebar toggle / host row; a close button.
  const fullWindow = !!useOpenPage()?.entry?.item.Aside;
  const closePage = useApp((s) => s.closePage);
  useChromeColors();
  const sidebarKey = useBindingLabel("sidebar");
  const [titleRef, narrow] = useNarrowTitle();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesCommand("sidebar", e)) {
        e.preventDefault();
        toggleSidebarRail();
      } else if (matchesCommand("settings", e)) {
        // Settings (also the identity menu's first item and the sidebar footer ⚙): toggles the Settings Shelf.
        e.preventDefault();
        toggleSettingsFromNav();
      }
    };
    ownerWin.addEventListener("keydown", onKey);
    return () => ownerWin.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header
      data-window-titlebar=""
      className="flex h-10 shrink-0 items-stretch bg-transparent select-none [app-region:drag]"
      onDoubleClick={(e) => win?.nativeControls === null && e.target === e.currentTarget && void win.control("toggleMaximize")}
    >
      {!fullWindow && (
        <div data-window-bar="scope" data-live-width="sidebarWidth" className={`flex min-w-0 shrink-0 items-center gap-1 px-2 ${sidebarOpen ? "max-w-[calc(100%-360px)] min-w-[max(180px,var(--sidebar-w,16rem))]" : ""} ${win?.nativeControls === "left" ? "pl-[76px]" : ""}`}>
          <div className="titlebar-capsule flex h-8 min-w-0 items-center gap-1 px-1">
            {/* The logo is the sidebar toggle; hover / keyboard focus shows the panel icon instead. */}
            <button
              onClick={toggleSidebarRail}
              onMouseEnter={() => shown || logoRest.enter()}
              onMouseLeave={() => logoRest.leave()}
              onFocus={() => shown || logoRest.enter()}
              onBlur={() => logoRest.leave()}
              data-tip={withKey(t(shown ? "titlebar.hideSidebar" : "titlebar.showSidebar"), sidebarKey)}
              aria-label={t(shown ? "titlebar.hideSidebar" : "titlebar.showSidebar")}
              aria-expanded={shown}
              className={`${ICON_BTN} group/logo relative shrink-0`}
            >
              <img {...logo} alt="" draggable={false} className="app-logo-mark h-5 w-5 group-hover/logo:invisible group-focus-visible/logo:invisible" />
              <span className="invisible absolute inset-0 flex items-center justify-center group-hover/logo:visible group-focus-visible/logo:visible">
                {shown ? <Icon name="hideLeftPanel" size="md" /> : <Icon name="showLeftPanel" size="md" />}
              </span>
            </button>
            <HostSwitcher />
            <TitleBarEntries btn={ICON_BTN} />
            {/* The sidebar's restore notice, as a chip while the sidebar is collapsed (UI review #11). */}
            {!sidebarOpen && <RestoreChip compact={narrow} />}
          </div>
        </div>
      )}
      {/* A full-window page's breadcrumb (other pages carry theirs in their own header: a Shelf pane's, or
          components/PageHeader over the conversation column — §26), then the search field centred in what is left. */}
      <div ref={titleRef} data-titlebar-title className="flex min-w-0 flex-1 items-center gap-2 px-3">
        {fullWindow && (
          <div data-window-bar="page" className="titlebar-capsule flex h-8 min-w-0 shrink items-center px-2">
            <PageTitle />
          </div>
        )}
        <span className="min-w-0 flex-1" />
        {!narrow && <WindowSearch />}
        <span className="min-w-0 flex-1" />
      </div>
      {/* 语音对话 in progress: in reach from any agent or page (components/VoiceCall). Its own item between the middle and the
          actions: when the middle has nothing left to give, it is what shrinks (down to its dot and end button). */}
      <VoiceCallChip />
      <div data-window-bar="actions" className="flex shrink-0 items-center gap-0.5 pr-2">
        <div className="titlebar-capsule flex h-8 items-center gap-0.5 px-1">
          {/* Too narrow for the field: search is a button beside the launchers (Ctrl/⌘+K still opens it). */}
          {narrow && <WindowSearch compact />}
          {!fullWindow && <TitleBarLaunchers />}
          {fullWindow && (
            <button onClick={closePage} data-tip={t("settings.close")} aria-label={t("settings.close")} className={ICON_BTN}>
              <Icon name="close" size="md" />
            </button>
          )}
        </div>
        {/* The sidebar hidden: its footer's identity / settings / update live in this far-right chip (④),
            outside the capsule — an avatar, not one of the button groups. */}
        {!fullWindow && !sidebarOpen && <IdentityChip />}
        <WindowButtons />
      </div>
    </header>
  );
}
