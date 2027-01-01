import type { ExecutorKey, ExecutorKeyboard } from "@cutex-desktop/browser-cdp";
import { ProtocolError } from "@cutex-desktop/browser-protocol";

/** The part of a guest WebContents route B uses (Electron's own input path into that page). */
export interface BrowserKeyboardGuest {
  isDestroyed(): boolean;
  sendInputEvent(event: { type: "keyDown" | "char" | "keyUp"; keyCode: string; modifiers?: Array<"shift" | "control" | "alt" | "meta"> }): void;
  insertText(text: string): Promise<void>;
}

/** DOM key names to Electron accelerator codes. Bare letters use insertText, 'a' is only for select-all. */
const KEY_CODES: Readonly<Record<string, string>> = {
  Enter: "Enter", Tab: "Tab", Backspace: "Backspace", Escape: "Escape",
  ArrowLeft: "Left", ArrowUp: "Up", ArrowRight: "Right", ArrowDown: "Down", a: "A",
  Home: "Home", End: "End", Delete: "Delete", PageUp: "PageUp", PageDown: "PageDown", " ": "Space",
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
      const keyCode = Object.hasOwn(KEY_CODES, spec.key) && KEY_CODES[spec.key];
      const bits = spec.modifiers ?? 0;
      const allowed = spec.key === "a" ? bits === 2 || bits === 4
        : spec.key === "Enter" ? Number.isInteger(bits) && bits >= 0 && bits <= 15 && (bits === 0 || bits === 8 || !!(bits & 6))
        : bits === 0;
      if (!keyCode || !allowed || spec.text !== undefined && spec.text !== (spec.key === "Enter" ? "\r" : spec.key === " " ? " " : undefined))
        throw new ProtocolError("invalid_request", "Unsupported key for this page");
      live();
      const modifiers = modifierNames(spec.modifiers);
      const extra = modifiers.length ? { modifiers } : {};
      try {
        guest.sendInputEvent({ type: "keyDown", keyCode, ...extra });
        if (spec.text) guest.sendInputEvent({ type: "char", keyCode: spec.text, ...extra });
      } finally {
        if (!guest.isDestroyed()) guest.sendInputEvent({ type: "keyUp", keyCode, ...extra });
      }
    },
    insertText(text: string) { live(); return guest.insertText(text); },
  };
}
