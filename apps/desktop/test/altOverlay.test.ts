// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installAltOverlay } from "../src/renderer/src/lib/altOverlayKeys";
import { installImeGuards } from "../src/renderer/src/lib/ime";
import { resetKeybindingsForTests, setBindings, setKeybindingPlatform, setRecordingKeys } from "../src/renderer/src/lib/keybindings";

const show = vi.fn(), hide = vi.fn(), jump = vi.fn((key: string) => key === "A" || key === "9");
let stop: () => void;
let editor: HTMLTextAreaElement;
let clock = 0;
function start(trigger: "default" | "double" | "custom" | "off" = "default", terminal = false) {
  const layer = document.createElement("div");
  layer.tabIndex = -1;
  document.body.append(layer);
  stop = installAltOverlay(window, { altOverlayTrigger: trigger, altOverlayTerminal: terminal },
    { show, hide, jump, page: () => false, focus: () => layer.focus() });
}
function key(key: string, opts: KeyboardEventInit = {}, type = "keydown") {
  const e = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...opts });
  Object.defineProperty(e, "timeStamp", { value: clock += 10 });
  document.activeElement!.dispatchEvent(e);
  return e;
}
const down = () => key("Alt", { altKey: true });
const up = () => key("Alt", {}, "keyup");
const tap = () => { down(); return up(); };

beforeEach(() => {
  resetKeybindingsForTests();
  setKeybindingPlatform("windows");
  editor = document.createElement("textarea");
  document.body.append(editor);
  editor.focus();
});
afterEach(() => {
  stop?.();
  setKeybindingPlatform(null);
  document.body.replaceChildren();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("window-local keyboard overlay", () => {
  it("moves focus off an editor and takes Esc before the conversation can interrupt a turn", () => {
    start();
    const interrupt = vi.fn();
    window.addEventListener("keydown", interrupt);
    expect(tap().defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(editor);
    interrupt.mockClear();
    expect(key("Escape").defaultPrevented).toBe(true);
    expect(interrupt).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(editor);
    window.removeEventListener("keydown", interrupt);
    tap(); tap();
    expect(hide).toHaveBeenCalledTimes(2);
  });

  it.each(["Tab", "F4", " ", "ArrowLeft", "3", "Shift", "Control", "Dead"])("leaves Alt+%s untouched", other => {
    start();
    expect(down().defaultPrevented).toBe(false);
    expect(key(other, { altKey: true }).defaultPrevented).toBe(false);
    expect(up().defaultPrevented).toBe(false);
    expect(show).not.toHaveBeenCalled();
  });

  it("cancels a hold, drag, window switch, recording, AltGr and composition (including 229)", () => {
    start();
    down(); clock += 601; up();
    down(); editor.dispatchEvent(new Event("pointerdown", { bubbles: true })); up();
    down(); window.dispatchEvent(new Event("blur")); up();
    setRecordingKeys(true); tap(); setRecordingKeys(false);
    key("AltGraph", { altKey: true, ctrlKey: true }); up();
    key("Alt", { altKey: true, modifierAltGraph: true }); up();
    key("Alt", { isComposing: true }); up();
    key("Alt", { keyCode: 229 }); up();
    const remove = installImeGuards(document);
    editor.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    tap();
    editor.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    remove();
    expect(show).not.toHaveBeenCalled();
  });

  it.each([
    ["a", "KeyQ", "A"], ["q", "KeyA", "Q"], ["z", "KeyW", "Z"], ["W", "KeyZ", "W"],
    ["m", "Semicolon", "M"], ["&", "Digit1", "1"], // AZERTY
    ["y", "KeyZ", "Y"], ["z", "KeyY", "Z"], // QWERTZ
    ["ф", "KeyA", "A"], ["9", "Numpad9", "9"], ["a", "", "A"],
  ])("maps %s (%s) to hint %s", (letter, code, expected) => {
    start();
    tap();
    expect(key(letter, { code }).defaultPrevented).toBe(true);
    expect(jump).toHaveBeenCalledWith(expected);
  });

  it("restores typing after a Shelf jump, including sticky Alt", () => {
    start();
    tap(); key("ç", { code: "Digit9", altKey: true });
    expect(jump).toHaveBeenLastCalledWith("9");
    expect(hide).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(editor);
  });

  it("keeps focus chosen by the destination", () => {
    start();
    const next = document.createElement("input");
    document.body.append(next);
    jump.mockImplementationOnce(() => { next.focus(); return true; });
    tap(); key("a");
    expect(hide).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(next);
  });

  it("releases the focus stop even when the previous editor has gone away", () => {
    start();
    tap(); editor.remove(); key("9");
    expect(document.activeElement).toBe(document.body);
  });

  it.each(["blur", "visibilitychange", "pointerdown"])("restores focus on %s", event => {
    start();
    tap();
    const target = event === "blur" ? window : event === "visibilitychange" ? document : editor;
    target.dispatchEvent(new Event(event, { bubbles: true }));
    expect(hide).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(editor);
  });

  it("leaves scrolling alone, cancelling only a pending gesture", () => {
    start();
    const wheel = () => editor.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 1 }));
    down();
    expect(wheel()).toBe(true);
    expect(up().defaultPrevented).toBe(false);
    expect(show).not.toHaveBeenCalled();
    tap(); wheel();
    expect(hide).not.toHaveBeenCalled();
    stop();
    start("double");
    tap(); wheel(); tap();
    expect(show).toHaveBeenCalledOnce();
  });

  it("double tap requires two clean taps within 400ms", () => {
    start("double");
    tap(); clock += 450; tap(); key("a"); tap();
    expect(show).not.toHaveBeenCalled();
    tap();
    expect(show).toHaveBeenCalledOnce();
  });

  it("custom follows the active key scheme and disabled ignores all triggers", () => {
    setBindings("altOverlay", ["Mod+Shift+KeyL"]);
    const custom = () => key("L", { code: "KeyL", ctrlKey: true, shiftKey: true });
    start("custom");
    tap();
    expect(show).not.toHaveBeenCalled();
    expect(custom().defaultPrevented).toBe(true);
    key("Control", { ctrlKey: true });
    key("Shift", { ctrlKey: true, shiftKey: true });
    expect(custom().defaultPrevented).toBe(true);
    expect(hide).toHaveBeenCalledOnce();
    stop();
    start("off");
    tap(); custom();
    expect(show).toHaveBeenCalledOnce();
  });

  it("leaves an existing dialog and a workspace drag in charge of the keyboard", () => {
    start();
    const dialog = document.createElement("aside");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    Object.defineProperty(dialog, "getClientRects", { value: () => [new DOMRect(0, 0, 100, 100)] });
    tap();
    dialog.removeAttribute("role");
    dialog.dataset.wsDnd = "";
    tap();
    expect(show).not.toHaveBeenCalled();
    dialog.remove();
    tap();
    expect(show).toHaveBeenCalledOnce();
  });

  it("ignores xterm by default and always leaves the browser's own input alone", () => {
    editor.dataset.terminalView = "";
    start(); tap();
    expect(show).not.toHaveBeenCalled();
    stop(); start("default", true); tap(); tap();
    editor.dataset.browserOwnerCapture = "";
    tap();
    expect(show).toHaveBeenCalledOnce();
  });

  it("macOS holds Command for 500ms, keeps shortcuts available and waits for release to move focus", () => {
    vi.useFakeTimers();
    setKeybindingPlatform("mac");
    start();
    tap();
    const cmd = () => key("Meta", { metaKey: true });
    const release = () => key("Meta", {}, "keyup");
    cmd(); key("c", { metaKey: true }); vi.advanceTimersByTime(600); release();
    cmd(); window.dispatchEvent(new WheelEvent("wheel")); vi.advanceTimersByTime(600); release();
    cmd(); vi.advanceTimersByTime(499);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(editor);
    release();
    expect(document.activeElement).not.toBe(editor);
    key("a", { code: "KeyA" });
    expect(jump).toHaveBeenCalledWith("A");
    expect(document.activeElement).toBe(editor);
    cmd(); vi.advanceTimersByTime(500); window.dispatchEvent(new WheelEvent("wheel")); release();
    expect(hide).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(editor);
  });
});
