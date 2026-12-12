import type { ExecutorKey, ExecutorKeyboard } from "@cutex-desktop/browser-cdp";
import { ProtocolError } from "@cutex-desktop/browser-protocol";

/** The part of a guest WebContents route B uses (Electron's own input path into that page). */
export interface BrowserKeyboardGuest {
  isDestroyed(): boolean;
  sendInputEvent(event: { type: "keyDown" | "char" | "keyUp"; keyCode: string; modifiers?: Array<"shift" | "control" | "alt" | "meta"> }): void;
  insertText(text: string): Promise<void>;
}

/** The executor's DOM key names (browser-cdp keySpec, plus the fill's select-all 'a') → Electron accelerator key codes. */
const KEY_CODES: Readonly<Record<string, string>> = {
  Enter: "Enter", Tab: "Tab", Backspace: "Backspace", Escape: "Escape",
  ArrowLeft: "Left", ArrowUp: "Up", ArrowRight: "Right", ArrowDown: "Down", a: "A",
};

/** CDP modifier bits (Input.dispatchKeyEvent) → Electron modifier names. */
function modifierNames(bits = 0): Array<"shift" | "control" | "alt" | "meta"> {
  const names: Array<"shift" | "control" | "alt" | "meta"> = [];
  if (bits & 1) names.push("alt");
  if (bits & 2) names.push("control");
  if (bits & 4) names.push("meta");
  if (bits & 8) names.push("shift");
  return names;
}

/**
 * Route B (owner 2026-12-08): keys for a <webview> guest on screen that lacks the app's keyboard focus. The guest is an
 * inner WebContents: CDP key input goes to the app's focused widget (the composer), but the guest's own sendInputEvent /
 * insertText reach its widget only (trusted events, measured on Electron 44 in the glm-browser-focus experiment s11–s15).
 * A key with text (Enter's '\r') also sends the char event; without it Enter does not submit a form.
 */
export function browserGuestKeyboard(guest: BrowserKeyboardGuest): ExecutorKeyboard {
  const live = () => { if (guest.isDestroyed()) throw new ProtocolError("target_closed", "The page closed before input"); };
  return {
    key(spec: ExecutorKey) {
      const keyCode = KEY_CODES[spec.key];
      if (!keyCode) throw new ProtocolError("invalid_request", "Unsupported key for this page");
      live();
      const modifiers = modifierNames(spec.modifiers);
      const extra = modifiers.length ? { modifiers } : {};
      guest.sendInputEvent({ type: "keyDown", keyCode, ...extra });
      if (spec.text) guest.sendInputEvent({ type: "char", keyCode: spec.text, ...extra });
      guest.sendInputEvent({ type: "keyUp", keyCode, ...extra });
    },
    insertText(text: string) { live(); return guest.insertText(text); },
  };
}
