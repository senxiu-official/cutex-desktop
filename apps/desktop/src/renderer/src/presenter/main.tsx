// Entry of the 演讲者视图 presenter window (renderer/presenter.html). Its only bridge is `window.presenter`
// (preload/presenter.ts); in the mock preview (`?presenterMock`) the dev bridge installs a stand-in.
import { APP_NAME } from "../../../shared/brand";
import { createRoot } from "react-dom/client";
import type { PresenterBridge } from "../../../shared/presenter";
import { PresenterApp } from "./PresenterApp";
import { presenterText } from "./i18n";
import "../styles.css";
import { followStoredAccent } from "../lib/accent";

const root = document.documentElement;
root.dataset.theme = "dark";
followStoredAccent();

async function boot(): Promise<void> {
  let bridge = (window as unknown as { presenter?: PresenterBridge }).presenter;
  // Mock preview only: the dev bridge installs a stand-in presenter bridge (dev/mockPresenter.ts).
  if (!bridge && import.meta.env.DEV) { await import("../bridge"); bridge = (window as unknown as { presenter?: PresenterBridge }).presenter; }
  if (!bridge) return;
  const locale = await bridge.locale().catch(() => "en");
  const t = presenterText(locale);
  root.lang = locale;
  document.title = `${t.title} · ${APP_NAME}`;
  createRoot(document.getElementById("presenter-root")!).render(<PresenterApp bridge={bridge} t={t} />);
}
void boot();
