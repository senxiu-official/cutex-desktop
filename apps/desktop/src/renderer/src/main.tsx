// Before anything stores a setting: an upgraded device or a fresh install (lib/accountRenameNotice).
import "./lib/accountRenamePrime";
// React commit counts need their hook before react-dom loads (lib/commitCounter; the app's preload installs it earlier).
import "./lib/commitCounter";
import "./lib/debugReact";
import { noteAppLaunch } from "./lib/startState";
import { DebugMode } from "./components/DebugMode";
// First: the pane layout starts loading (IndexedDB) while the rest of the app loads.
import { panesLoaded } from "./lib/paneDbBoot";
// The remembered desktop cover (IndexedDB, modules/home/coverDb): drawn in the first frame.
import { coverDbLoaded } from "./modules/home/coverDb";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { renderAfterLayout } from "./components/BootWindow";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { I18nProvider, registerModuleMessages, startLocaleReady, translate } from "./i18n";
import { setAliasNamer } from "./lib/modelDisplay";
import { claudeAliasName } from "@cutex-desktop/cutex-client/models";
// Claude alias ids known only by id show 「Opus」 in every model name (lib/modelDisplay).
noteAppLaunch();
setAliasNamer((id) => claudeAliasName(id, translate));
import "./styles.css";
import "./motion.css";
import { startMotion } from "./lib/motion";
import { applyContrast, applyDarkPalette, applyLightPalette, applyTheme, loadContrast, loadDarkPalette, loadLightPalette, loadTheme } from "./lib/theme";
import { loadAccent, setAccentVars } from "./lib/accent";
import { initAppIcon } from "./lib/appIcon";
import { rememberBootIcon } from "./lib/bootSplash";
import { bridge } from "./bridge";
import { startProfileAccountLinks } from "./lib/profileAccountLinks";
import { startProfileLinkAppearanceSync } from "./lib/profileLinkAppearance";
import { applyAppearance, zoomShortcut } from "./lib/appearance";
import { installCopyFeedback } from "./lib/copyFeedback";
import { installOverlayScrollbars } from "./lib/overlayScrollbarManager";
import { installAnimationPhase } from "./lib/animationPhase";
import { installLoopPause } from "./lib/loopPause";
import { installPerfMode } from "./lib/perfMode";
import { startFreezeReport } from "./lib/freezeReportBoot";
import { startAppModules } from "./modules/app";
import { provideDelegationContext } from "./lib/delegationContext";
import { DelegationContextSlot } from "./components/DelegationContextSlot";
import { MODULES } from "./modules/registry";
import { startDevModules } from "./modules/devModules";
import { startModulePacks } from "./modules/packs";
import { BUNDLED_PACK_VERSIONS } from "./modules/packVersions";
import { followActingUsers } from "./lib/actingUsers";
import { followAgentMcpStatus } from "./lib/agentMcpLive";
import { followMemberSettings } from "./lib/memberSettingsLive";
import { startIdentitySync } from "./lib/identitySync";
import { startPortraitSave } from "./lib/portraitSave";
import { startAutoEmojiCleanup } from "./lib/autoEmojiCleanup";
import { installImeGuards } from "./lib/ime";
import { installContentSelection } from "./lib/contentSelection";

// Overlay scrollbars first: their capture listeners must run before the app's outside-click handlers.
installOverlayScrollbars();
installImeGuards(document);
installContentSelection(document);
applyTheme(loadTheme());
applyLightPalette(loadLightPalette());
applyDarkPalette(loadDarkPalette());
applyContrast(loadContrast());
setAccentVars(loadAccent());
initAppIcon();
applyAppearance();
installCopyFeedback();
// Looping animations (spinners, running rings) in one phase: one main-thread frame per loop, not one per element.
installAnimationPhase();
// …and rest while the window is not in front (lib/loopPause; after the phase, whose alignment would restart them).
installLoopPause();
// 性能 (Settings → 通用): 流畅优先 keeps the loops running and preloads the rarely used pages (lib/perfMode).
installPerfMode();
// A main thread blocked for 2 s or more (owner 2026-12-28: freezes coming back from full screen): what ran and what the
// window went through, in errors.jsonl (lib/freezeReport).
startFreezeReport();
// Motion tokens (docs/design/021): nothing animates into the first paint.
startMotion();
// The rest starts once the UI language is loaded (i18n: only zh-CN is bundled; another start-up language — en
// included — is its own chunk), so nothing they note or draw comes out in zh-CN first. zh-CN: at once.
// 主管改成员设置: the member timeline rows (lib/memberSettingsLive). Draws nothing, so it listens from the start (an
// event arriving while another UI language loads would otherwise be missed).
followMemberSettings();
void startLocaleReady.then(() => {
  // Built-in modules (docs/desktop-modules.md): gated on the active host, before the first render.
  const moduleHost = startAppModules(MODULES);
  // The delegation card's module lines (delegation.context, §34): the card itself does not import the module host.
  provideDelegationContext(DelegationContextSlot);
  // Signed first-party module packs (§23): a verified newer pack replaces its bundled copy once loaded.
  startModulePacks(moduleHost, moduleHost.modules, BUNDLED_PACK_VERSIONS, bridge.modulePacks);
  // Developer mode (§30.5): modules loaded from a folder, replaced as they are rebuilt.
  startDevModules(moduleHost, bridge.moduleDev);
  // Contract 1.35's example (modules/project-addon-example): a 概览 card and a page on every project, only in the mock
  // preview with `?projectAddon`. Dev builds only: a release build drops this import.
  if (import.meta.env.DEV && /[?&#]projectAddon\b/.test(location.search + location.hash)) {
    void import("./modules/project-addon-example").then((m) => {
      // Its strings are not in the app catalogs (dev-only): registered like a signed pack's.
      registerModuleMessages("project-addon-example", m.EXAMPLE_MESSAGES);
      return moduleHost.addModules([m.default]);
    }).catch((error) => console.warn("[project-addon-example]", error));
  }
  followActingUsers();
  followAgentMcpStatus();
  // 「你」 (Settings → 用户): publish name + picture to hosts with users-self-profile.
  startIdentitySync();
  startProfileAccountLinks();
  startProfileLinkAppearanceSync();
  startPortraitSave();
  // Once per device: emoji defaults stored before fix/no-avatar-fallback go back to no avatar (lib/autoEmojiCleanup).
  startAutoEmojiCleanup();
});
// Ctrl/Cmd + = / - / 0: window zoom (Settings → 外观 → 界面缩放).
window.addEventListener("keydown", (e) => {
  if (zoomShortcut(e)) e.preventDefault();
});
// Renderer crashes and unhandled rejections go to the desktop error log (Settings → 通用 → 错误日志).
window.addEventListener("error", (e) => void bridge.shell?.logError({ kind: "error", message: e.message, stack: e.error instanceof Error ? e.error.stack : undefined }).catch(() => {}));
window.addEventListener("unhandledrejection", (e) => {
  const reason: unknown = e.reason;
  void bridge.shell?.logError({ kind: "unhandledrejection", message: reason instanceof Error ? reason.message : String(reason), stack: reason instanceof Error ? reason.stack : undefined }).catch(() => {});
});

const appRoot = document.getElementById("root")!;
const render = () =>
  createRoot(appRoot).render(
    <StrictMode>
      <I18nProvider>
        <DebugMode />
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </I18nProvider>
    </StrictMode>,
  );
// Window controls can be used during slow storage reads. Only the full app confirms a successful start.
void renderAfterLayout(appRoot, panesLoaded, coverDbLoaded, startLocaleReady, render);
// The start-up icon of the next start (index.html): follows a style change at once; its first check waits for idle.
rememberBootIcon();
