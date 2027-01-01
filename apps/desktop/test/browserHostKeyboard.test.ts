import { describe, expect, it, vi } from "vitest";
import { browserGuestKeyboard } from "../src/main/browser/hostKeyboard";

function guest() {
  return { isDestroyed: vi.fn(() => false), sendInputEvent: vi.fn(), insertText: vi.fn(async () => {}) };
}

// Route B (owner 2026-12-08): the executor's keys for a page on screen without the app's focus, sent through the guest's
// own input path (glm-browser-focus experiment s11–s15: Electron key codes, Enter needs its char event).
describe("guest keyboard (route B)", () => {
  it("sends keyDown, the char for a key with text, and keyUp with Electron key codes", () => {
    const g = guest(), keyboard = browserGuestKeyboard(g);
    keyboard.key({ key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    keyboard.key({ key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    keyboard.key({ key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
    expect(g.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([
      { type: "keyDown", keyCode: "Enter" }, { type: "char", keyCode: "\r" }, { type: "keyUp", keyCode: "Enter" },
      { type: "keyDown", keyCode: "Up" }, { type: "keyUp", keyCode: "Up" },
      { type: "keyDown", keyCode: "A", modifiers: ["control"] }, { type: "keyUp", keyCode: "A", modifiers: ["control"] },
    ]);
  });
  it("maps every executor key and refuses others before any input", () => {
    const g = guest(), keyboard = browserGuestKeyboard(g);
    const keys = { Tab: "Tab", Backspace: "Backspace", Escape: "Escape", ArrowLeft: "Left", ArrowRight: "Right", ArrowDown: "Down" };
    for (const [key, keyCode] of Object.entries(keys)) {
      g.sendInputEvent.mockClear();
      keyboard.key({ key, code: key, windowsVirtualKeyCode: 0 });
      expect(g.sendInputEvent.mock.calls.map(([event]) => event)).toEqual([{ type: "keyDown", keyCode }, { type: "keyUp", keyCode }]);
    }
    g.sendInputEvent.mockClear();
    expect(() => keyboard.key({ key: "F5", code: "F5", windowsVirtualKeyCode: 116 })).toThrow(expect.objectContaining({ code: "invalid_request" }));
    expect(g.sendInputEvent).not.toHaveBeenCalled();
  });
  it("inserts text through the guest and refuses a closed page", async () => {
    const g = guest(), keyboard = browserGuestKeyboard(g);
    await keyboard.insertText("你好 hello");
    expect(g.insertText).toHaveBeenCalledWith("你好 hello");
    g.isDestroyed.mockReturnValue(true);
    expect(() => keyboard.insertText("x")).toThrow(expect.objectContaining({ code: "target_closed" }));
    expect(() => keyboard.key({ key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" })).toThrow(expect.objectContaining({ code: "target_closed" }));
    expect(g.insertText).toHaveBeenCalledOnce();
  });
});
