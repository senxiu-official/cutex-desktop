import { ProtocolError } from "@cutex-desktop/browser-protocol";
import type { CdpTransport } from "@cutex-desktop/browser-cdp";

/**
 * Electron 44 replaces the page's window.prompt with a throwing stub even when
 * disableDialogs is set. Only Chromium's own implementation emits Page events.
 * Borrow the built-in from an empty initial document, bind it to THIS window and
 * remove the temporary frame synchronously. Never load a URL or inspect a site
 * frame. A site's own JS implementation is left alone.
 *
 * This fixed compatibility shim has to live in the guest's page world. It sees
 * no action, message, response, prompt text, authority or host API. No return
 * value from page script is evidence. Target checks and trusted input receipts
 * stay in the executor's isolated world. CDP alone decides and answers dialogs.
 */
const NATIVE_PROMPT = `(() => {
  const descriptor = Object.getOwnPropertyDescriptor(window, "prompt");
  const original = descriptor?.value;
  if (typeof original !== "function" || !descriptor.writable || original.name !== "" ||
      original.length !== 0 || Function.prototype.toString.call(original) !== "function () { [native code] }")
    return () => {};
  let nativePrompt;
  const restore = () => {
    if (window.prompt === temporary) window.prompt = original;
  };
  function temporary(...args) {
    if (window.prompt !== temporary) return original(...args);
    if (!nativePrompt) {
      const frame = document.createElement("iframe");
      frame.hidden = true;
      try {
        document.documentElement.appendChild(frame);
        nativePrompt = frame.contentWindow.prompt.bind(window);
      } finally { frame.remove(); }
    }
    return nativePrompt(...args);
  }
  // Also restore after a detached debugger or a lost setup acknowledgement.
  setTimeout(restore, 6000);
  window.prompt = temporary;
  return restore;
})()`;

export async function prepareElectronPrompt(transport: CdpTransport): Promise<() => void> {
  const reply = await transport.send("Runtime.evaluate", {
    expression: NATIVE_PROMPT, returnByValue: false, userGesture: false, silent: true,
  }) as { result?: { type?: string; objectId?: string }; exceptionDetails?: unknown };
  const objectId = reply?.result?.objectId;
  if (reply?.exceptionDetails || !objectId || reply.result?.type !== "function")
    throw new ProtocolError("unsupported_operation", "Native prompt is unavailable on this page");
  return () => {
    // A remote handle is bound to the original context. Cleanup cannot install
    // anything or overwrite the prompt of a new document / a later click.
    try {
      void transport.send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function() { this(); }", silent: true }).catch(() => {});
      void transport.send("Runtime.releaseObject", { objectId }).catch(() => {});
    } catch { /* A detached binding cannot issue more commands. */ }
  };
}
