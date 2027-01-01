// The modifier is a gesture. Never claim its keydown, which may still become a
// system, editing, terminal or Shelf chord. Each app document owns its own timer.
import { overlayInDom } from "./escInterrupt";
import { isImeComposing } from "./ime";
import { isRecordingKeys, keyPlatform, matchesCommand } from "./keybindings";
import { isHTMLElement } from "./ownerWindow";
import type { UiPrefs } from "./prefs";

type Options = Pick<UiPrefs, "altOverlayTrigger" | "altOverlayTerminal">;

interface Layer {
  show(): void;
  hide(): void;
  jump(key: string): boolean;
  page(delta: number): boolean;
  focus(): void;
}

const TAP = 600;
const DOUBLE = 400;
const HOLD = 500;

function hintKey(e: KeyboardEvent): string | null {
  // Match the printed letter across layouts. Fall back to position for
  // non-Latin letters and unshifted number rows such as French AZERTY.
  if (/^[a-z0-9]$/i.test(e.key)) return e.key.toUpperCase();
  return /^(?:Key|Digit|Numpad)([A-Z0-9])$/.exec(e.code)?.[1] ?? null;
}

function consume(e: KeyboardEvent) {
  e.preventDefault();
  e.stopImmediatePropagation();
}

export function installAltOverlay(win: Window, options: Options, layer: Layer): () => void {
  const { altOverlayTrigger: trigger, altOverlayTerminal: terminal } = options;
  if (trigger === "off") return () => {};
  const doc = win.document;
  const mac = keyPlatform() === "mac";
  const modifier = mac ? "Meta" : "Alt";
  let down: number | null = null;
  let lastTap: number | null = null;
  let timer: number | undefined;
  let held = false;
  let open = false;
  let previous: HTMLElement | null = null;
  let focusStop: Element | null = null;

  function clearGesture() {
    win.clearTimeout(timer);
    timer = undefined;
    down = lastTap = null;
    held = false;
  }

  function focusLayer() {
    layer.focus();
    focusStop = doc.activeElement;
  }

  function close() {
    clearGesture();
    if (!open) return;
    open = false;
    const target = previous;
    const stop = focusStop;
    previous = focusStop = null;
    layer.hide();
    // A jump may already have focused its own editor or dialog.
    if (!stop || stop === target || doc.activeElement !== stop) return;
    if (target?.isConnected && !target.closest("[inert]")) target.focus({ preventScroll: true });
    if (doc.activeElement === stop && isHTMLElement(stop)) stop.blur();
  }

  function blocked(e: KeyboardEvent) {
    return isRecordingKeys() || isImeComposing(e) || e.defaultPrevented ||
      e.key === "AltGraph" || e.getModifierState("AltGraph") ||
      !!doc.activeElement?.closest("webview, iframe, [data-browser-owner-capture]") ||
      (!terminal && !!doc.activeElement?.closest("[data-terminal-view], .xterm"));
  }

  function toggle() {
    if (open) return close();
    if (overlayInDom(doc) || doc.querySelector("[data-ws-dnd], [data-side-dnd-shield]")) return;
    previous = isHTMLElement(doc.activeElement) ? doc.activeElement : null;
    open = true;
    layer.show();
    if (!held) focusLayer();
  }

  function onDown(e: KeyboardEvent) {
    if (!open && down === null && lastTap === null && trigger !== "custom" && e.key !== modifier) return;
    if (e.repeat && e.key === modifier && down !== null) return;
    if (blocked(e)) {
      close();
      return;
    }
    if (trigger === "custom" && matchesCommand("altOverlay", e)) {
      consume(e);
      if (!e.repeat) toggle();
      return;
    }
    // Let the entire custom chord arrive before deciding whether to close.
    // Otherwise Ctrl would close the layer and Ctrl+K would open it again.
    if (trigger === "custom" && ["Control", "Meta", "Alt", "Shift"].includes(e.key)) return;
    if (trigger !== "custom" && e.key === modifier && !e.repeat && !e.shiftKey && !e.ctrlKey && !(mac ? e.altKey : e.metaKey)) {
      if (down !== null) return clearGesture();
      down = e.timeStamp;
      if (mac && trigger === "default") {
        timer = win.setTimeout(() => {
          if (down === null || blocked(e)) return;
          held = true;
          toggle();
        }, HOLD);
      }
      return;
    }
    const chord = down !== null;
    clearGesture();
    if (!open) return;
    // A physical chord belongs to the app/system. With Sticky Keys, a lone
    // letter after a completed Alt tap can still arrive with altKey set.
    if (chord || e.ctrlKey || e.metaKey || e.shiftKey || ((mac || trigger === "custom") && e.altKey)) return close();
    if (e.key === "Escape") {
      consume(e);
      close();
      return;
    }
    if (e.key === "PageUp" || e.key === "PageDown") {
      if (layer.page(e.key === "PageUp" ? -1 : 1)) consume(e);
      return;
    }
    const key = hintKey(e);
    if (key) {
      consume(e);
      if (!e.repeat && layer.jump(key)) close();
      return;
    }
    close();
  }

  function onUp(e: KeyboardEvent) {
    if (down === null) return;
    if (blocked(e) || e.key !== modifier || e.ctrlKey || e.shiftKey || (mac ? e.altKey : e.metaKey)) return clearGesture();
    const duration = e.timeStamp - down;
    const shownOnHold = held;
    const first = lastTap;
    clearGesture();
    if (mac && trigger === "default") {
      if (shownOnHold && open) focusLayer();
      return;
    }
    if (duration > TAP) return;
    e.preventDefault();
    if (trigger === "double" && (first === null || e.timeStamp - first > DOUBLE)) {
      lastTap = e.timeStamp;
      return;
    }
    toggle();
  }

  function onWheel() {
    if (held) close();
    else if (down !== null || lastTap !== null) clearGesture();
  }

  win.addEventListener("keydown", onDown, true);
  win.addEventListener("keyup", onUp, true);
  win.addEventListener("wheel", onWheel, { capture: true, passive: true });
  win.addEventListener("compositionstart", close, true);
  win.addEventListener("pointerdown", close, true);
  win.addEventListener("blur", close);
  doc.addEventListener("visibilitychange", close);
  return () => {
    win.removeEventListener("keydown", onDown, true);
    win.removeEventListener("keyup", onUp, true);
    win.removeEventListener("wheel", onWheel, true);
    win.removeEventListener("compositionstart", close, true);
    win.removeEventListener("pointerdown", close, true);
    win.removeEventListener("blur", close);
    doc.removeEventListener("visibilitychange", close);
    close();
  };
}
