import { createRoot } from "react-dom/client";
import { bridge } from "../bridge";
import { I18nProvider } from "../i18n";
import { WindowButtons } from "./WindowControls";

// Keep index.html's chosen splash icon in place. Only the caption is interactive here:
// no workspace effects, default layout writes, session selection or rendererReady.
function showCaption(appRoot: HTMLElement): () => void {
  const host = appRoot.ownerDocument.createElement("div");
  host.dataset.bootWindow = "";
  appRoot.append(host);
  const root = createRoot(host);
  root.render(
    <I18nProvider>
      <div className="fixed inset-x-0 top-0 flex h-10 items-center justify-end px-2 select-none [app-region:drag]">
        <WindowButtons />
      </div>
    </I18nProvider>,
  );
  return () => {
    root.unmount();
    host.remove();
  };
}

/** Fast starts skip the temporary caption. Failed layout reads still use the localStorage fallback. */
export async function renderAfterLayout(
  appRoot: HTMLElement, panes: Promise<unknown>, cover: Promise<void>, locale: Promise<void>, render: () => void,
): Promise<void> {
  const ready = Promise.all([panes.catch(() => undefined), cover]);
  await locale;
  let hide: (() => void) | undefined;
  const timer = setTimeout(() => {
    if (bridge.window) hide = showCaption(appRoot);
  }, 200);
  try {
    await ready;
  } finally {
    clearTimeout(timer);
    hide?.();
  }
  render();
}
