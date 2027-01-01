import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserOverlayWindows } from "../src/main/browser/overlayWindows";
import { parseNativeRequest } from "../src/main/browser/nativePresentation";

vi.mock("electron", () => ({ BrowserWindow: {} }));

function windowFixture() {
  const frame = { x: 15, y: 20, width: 400, height: 300 };
  const contents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler: vi.fn(),
    getZoomFactor: vi.fn(() => 1.25),
    setZoomFactor: vi.fn(),
  });
  const win = Object.assign(new EventEmitter(), {
    getContentBounds: vi.fn(() => frame),
    getBounds: vi.fn(() => frame),
    isVisible: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    isDestroyed: vi.fn(() => false),
    isFocused: vi.fn(() => false),
    setBounds: vi.fn(),
    setShape: vi.fn(),
    focus: vi.fn(),
    show: vi.fn(),
    showInactive: vi.fn(),
    setIgnoreMouseEvents: vi.fn(),
    destroy: vi.fn(),
    webContents: contents,
  });
  return { win, contents, browser: win as unknown as BrowserWindow };
}

const area = { x: 4, y: 20, width: 150, height: 48 };
afterEach(() => vi.useRealTimers());

describe.runIf(process.platform === "win32")("native browser app overlay windows", () => {
  it("admits only its one-use blank popup, then shows a shaped window for the original owner", () => {
    vi.useFakeTimers();
    const manager = new BrowserOverlayWindows();
    const parent = windowFixture(), other = windowFixture(), child = windowFixture();
    parent.win.isVisible.mockReturnValue(true);
    const token = manager.ticket(parent.browser, area, "mouse")!;
    const opening = { url: "about:blank", frameName: token };
    expect(manager.openResponse({ ...opening, url: "https://fixture.invalid" })).toBeNull();
    expect(manager.openResponse(opening)).toMatchObject({ action: "allow", overrideBrowserWindowOptions: { parent: parent.browser, focusable: false, show: false } });
    expect(manager.openResponse(opening)).toBeNull();
    manager.adopt(child.browser, token);
    expect(child.win.showInactive).not.toHaveBeenCalled();
    const second = { x: 180, y: 20, width: 100, height: 20 };
    expect(manager.shape(other.browser, token, [area])).toBe(false);
    expect(manager.shape(parent.browser, token, [area, second])).toBe(true);
    expect(child.win.setShape).toHaveBeenCalledWith([
      { x: 5, y: 25, width: 188, height: 60 },
      { x: 225, y: 25, width: 125, height: 25 },
    ]);
    expect(manager.blocksPress(parent.browser, 210, 30)).toBe(false);
    expect(manager.blocksPress(parent.browser, 250, 30)).toBe(true);
    expect(child.win.showInactive).toHaveBeenCalledOnce();
    parent.win.emit("hide");
    expect(child.win.destroy).toHaveBeenCalledOnce();
    expect(manager.blocksPress(parent.browser, 250, 30)).toBe(false);
  });

  it("expires unused tickets and refuses a late child after its owner closes", () => {
    vi.useFakeTimers();
    const manager = new BrowserOverlayWindows();
    const parent = windowFixture(), child = windowFixture();
    const token = manager.ticket(parent.browser, area, "keyboard")!;
    vi.advanceTimersByTime(1500);
    expect(manager.openResponse({ url: "about:blank", frameName: token })).toBeNull();
    manager.adopt(child.browser, token);
    expect(child.win.destroy).toHaveBeenCalledOnce();
    expect(child.win.show).not.toHaveBeenCalled();
  });

  it("routes focus on returning to the owner to its newest live modal only", () => {
    vi.useFakeTimers();
    const manager = new BrowserOverlayWindows();
    const parent = windowFixture(), other = windowFixture();
    parent.win.isVisible.mockReturnValue(true);
    const adopt = (input: "keyboard" | "modal") => {
      const child = windowFixture();
      const token = manager.ticket(parent.browser, area, input)!;
      expect(manager.openResponse({ url: "about:blank", frameName: token })).toMatchObject({ action: "allow", overrideBrowserWindowOptions: { focusable: true } });
      manager.adopt(child.browser, token);
      expect(manager.shape(parent.browser, token, [area])).toBe(true);
      child.win.isVisible.mockReturnValue(true);
      return { token, child };
    };
    const menu = adopt("keyboard"), lower = adopt("modal"), top = adopt("modal");
    expect(top.child.win.showInactive).toHaveBeenCalledOnce();
    parent.win.emit("focus");
    expect(top.child.win.focus).not.toHaveBeenCalled();
    parent.win.isFocused.mockReturnValue(true);
    other.win.emit("focus");
    expect(top.child.win.focus).not.toHaveBeenCalled();
    parent.win.emit("focus");
    expect(top.child.win.focus).toHaveBeenCalledOnce();
    expect(lower.child.win.focus).not.toHaveBeenCalled();
    expect(menu.child.win.focus).not.toHaveBeenCalled();
    manager.close(parent.browser, top.token);
    parent.win.emit("focus");
    expect(lower.child.win.focus).toHaveBeenCalledOnce();
    expect(top.child.win.focus).toHaveBeenCalledOnce();
    manager.clear();
    expect(parent.win.listenerCount("focus")).toBe(0);
  });
});

it("accepts only the fixed overlay IPC shapes and bounded rectangle lists", () => {
  const token = `cutex-overlay:${"0".repeat(32)}`;
  const shape = { op: "overlay-shape", desk: null, token, rects: [area] };
  expect(parseNativeRequest(shape)).toEqual(shape);
  expect(parseNativeRequest({ ...shape, rects: Array(9).fill(area) })).toBeNull();
  expect(parseNativeRequest({ ...shape, rects: [{ ...area, width: Infinity }] })).toBeNull();
  expect(parseNativeRequest({ ...shape, windowId: 91 })).toBeNull();
  expect(parseNativeRequest({ op: "overlay-ticket", desk: null, rect: area, input: "keyboard", url: "about:blank" })).toBeNull();
});
