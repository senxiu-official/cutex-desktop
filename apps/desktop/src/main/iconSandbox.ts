import { WebContentsView } from "electron";
import source from "./iconDecode.js?raw";
import { PackError } from "./iconPackSource";

export interface DecodedIcon { result: string; mono: boolean; canMask: boolean }
export interface IconDecoder {
  decode(mime: string, bytes: Uint8Array): Promise<DecodedIcon>;
  close(): void;
}

async function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new PackError("decode")), 5000);
    })]);
  } catch { throw new PackError("decode"); }
  finally { clearTimeout(timer); }
}

/** Never attached to a window. No page supplied by an importer is navigated to or evaluated. */
export async function openIconDecoder(): Promise<IconDecoder> {
  const view = new WebContentsView({ webPreferences: {
    partition: "cutex-icon-decoder", sandbox: true, nodeIntegration: false, contextIsolation: true,
    webSecurity: true, devTools: false, backgroundThrottling: false, webviewTag: false,
  } });
  const wc = view.webContents;
  // Detached WebContentsViews have no window to keep them alive. Retaining just wc lets GC
  // dispose its owning view (and the decoder page) in the middle of a large import.
  const close = () => { if (!wc.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false }); };
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", event => event.preventDefault());
  wc.session.setPermissionRequestHandler((_wc, _permission, answer) => answer(false));
  wc.session.setPermissionCheckHandler(() => false);
  const bootstrap = "data:text/html;charset=utf-8," + encodeURIComponent(
    '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src blob:; base-uri \'none\'; form-action \'none\'">',
  );
  wc.session.webRequest.onBeforeRequest((details, reply) => reply({ cancel: details.url !== bootstrap && !details.url.startsWith("blob:") }));
  try {
    await bounded(wc.loadURL(bootstrap));
    return {
      close,
      async decode(mime, bytes) {
        // Arguments are controlled MIME and base64, never the actual XML source.
        return bounded(wc.executeJavaScript(`(${source})(${JSON.stringify(mime)}, "${Buffer.from(bytes).toString("base64")}")`));
      },
    };
  } catch (e) { close(); throw e; }
}
