// 时间线条目全览's own start-up (timeline-gallery.html; in the mock preview at /timeline-gallery.html): the app's
// look and modules on the mock bridge (bridge.ts installs it in dev builds), then the gallery instead of the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../styles.css";
import "../../motion.css";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { I18nProvider, startLocaleReady, translate } from "../../i18n";
import { setAliasNamer } from "../../lib/modelDisplay";
import { claudeAliasName } from "@cutex-desktop/cutex-client/models";
import { applyContrast, applyDarkPalette, applyLightPalette, applyTheme, loadContrast, loadDarkPalette, loadLightPalette, loadTheme } from "../../lib/theme";
import { loadAccent, setAccentVars } from "../../lib/accent";
import { applyAppearance } from "../../lib/appearance";
import { installOverlayScrollbars } from "../../lib/overlayScrollbarManager";
import { installAnimationPhase } from "../../lib/animationPhase";
import { startMotion } from "../../lib/motion";
import { startAppModules } from "../../modules/app";
import { MODULES } from "../../modules/registry";
import { TimelineGallery } from "./TimelineGallery";
import { useBookmarks } from "../../modules/bookmarks/state";
import { gallerySeeders } from "./types";

gallerySeeders.bookmarkTurn = (ref, createdAt) =>
  useBookmarks.setState((s) => (s.document.records.some((r) => r.ref.key === ref.key && r.ref.hostId === ref.hostId) ? s
    : { document: { ...s.document, records: [...s.document.records, { id: `bm-gallery-${ref.key}`, createdAt, ref }] } }));

setAliasNamer((id) => claudeAliasName(id, translate));
installOverlayScrollbars();
applyTheme(loadTheme());
applyLightPalette(loadLightPalette());
applyDarkPalette(loadDarkPalette());
applyContrast(loadContrast());
setAccentVars(loadAccent());
applyAppearance();
installAnimationPhase();
startMotion();
void startLocaleReady.then(() => {
  // Built-in modules, as main.tsx starts them: their timeline rows draw the cases.
  startAppModules(MODULES);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <I18nProvider>
        <ErrorBoundary>
          <TimelineGallery />
        </ErrorBoundary>
      </I18nProvider>
    </StrictMode>,
  );
});
