// A voice call ends when the window goes to the tray or the screen locks, not when it is minimized (audit P2-4).
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { on: () => {}, getPath: () => "/nonexistent-cutex-test", getLocale: () => "en" },
  BrowserWindow: class {},
  dialog: {},
  Menu: { buildFromTemplate: () => ({}) },
  nativeImage: { createEmpty: () => ({}), createFromBuffer: () => ({}) },
  Notification: { isSupported: () => false },
  powerMonitor: { on: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
  Tray: class {},
}));
// 关闭窗口时 already chosen (收进托盘): close hides on every platform.
vi.mock("node:fs", async (original) => ({ ...(await original<object>()), readFileSync: () => JSON.stringify({ closeBehavior: "tray", closeBehaviorChosen: true, multiWindowMigrated: true }) }));
vi.mock("node:fs/promises", async (original) => ({ ...(await original<object>()), writeFile: async () => {}, rename: async () => {} }));

const { DesktopShell } = await import("../src/main/shell");
const { wireVoiceLocalEnds } = await import("../src/main/voice/localEnds");

function fakeWindow() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    listeners,
    on(event: string, fn: (...args: unknown[]) => void) { listeners.set(event, [...(listeners.get(event) ?? []), fn]); return this; },
    once(event: string, fn: (...args: unknown[]) => void) { return this.on(event, fn); },
    emit(event: string, ...args: unknown[]) { for (const fn of listeners.get(event) ?? []) fn(...args); },
    hide: vi.fn(),
    isFullScreen: () => false,
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    webContents: { once: () => {} },
  };
}

function wired() {
  const shell = new DesktopShell(() => null, () => {}, () => {});
  // A tray exists (DesktopShell makes it in setup, which needs the real Electron Tray).
  (shell as unknown as { tray: unknown }).tray = {};
  const power = new Map<string, () => void>();
  const end = vi.fn();
  wireVoiceLocalEnds(end, { shell, power: { on: (event, fn) => power.set(event, fn) } });
  const win = fakeWindow();
  shell.attach(win as never);
  return { end, power, win };
}

describe("voice: ends on this computer's reasons", () => {
  it("closing the window to the tray ends the call before the window hides", () => {
    const { end, win } = wired();
    const order: string[] = [];
    end.mockImplementation(() => order.push("end"));
    win.hide.mockImplementation(() => order.push("hide"));
    win.emit("close", { preventDefault: () => {} });
    expect(end).toHaveBeenCalledWith("window_hidden");
    expect(order).toEqual(["end", "hide"]);
  });

  it("minimizing keeps the call", () => {
    const { end, win } = wired();
    win.emit("minimize");
    win.emit("hide");
    expect(end).not.toHaveBeenCalled();
  });

  it("the screen locking ends the call", () => {
    const { end, power } = wired();
    expect(end).not.toHaveBeenCalled();
    power.get("lock-screen")!();
    expect(end).toHaveBeenCalledWith("screen_locked");
  });
});
