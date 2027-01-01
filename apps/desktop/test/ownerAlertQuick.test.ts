// The 置顶提醒窗's gear panel (main/ownerAlert.ts): the displays and this device's choice, the shown alert's level
// methods on its host (fixed cells refused, only the four quick methods), the display choice checked and stored,
// 全部设置… handed to the app window, and the window placed on the chosen display (falling back when it is gone).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerNotification } from "@cutex-desktop/protocol";
import type { DaemonState } from "../src/shared/ipc";

const fake = vi.hoisted(() => ({
  handler: null as null | ((event: unknown, request: unknown) => Promise<unknown>),
  windows: [] as { webContents: unknown; destroyed: boolean; bounds: unknown }[],
  displays: [] as { id: number; label: string; bounds: { x: number; y: number; width: number; height: number }; workArea: { x: number; y: number; width: number; height: number }; size: { width: number; height: number }; scaleFactor: number; rotation: number }[],
}));
vi.mock("electron", () => {
  class FakeWindow {
    webContents = { send() {}, setWindowOpenHandler() {}, on() {} };
    destroyed = false;
    bounds: unknown = null;
    constructor() {
      fake.windows.push(this);
    }
    isDestroyed() {
      return this.destroyed;
    }
    destroy() {
      this.destroyed = true;
    }
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    setMenu() {}
    once() {}
    on() {}
    showInactive() {}
    moveTop() {}
    setBounds(b: unknown) {
      this.bounds = b;
    }
    loadFile() {
      return Promise.resolve();
    }
    loadURL() {
      return Promise.resolve();
    }
  }
  return {
    app: { isPackaged: true },
    BrowserWindow: FakeWindow,
    ipcMain: { handle: (_channel: string, fn: typeof fake.handler) => void (fake.handler = fn) },
    nativeTheme: { shouldUseDarkColors: false },
    screen: {
      getPrimaryDisplay: () => fake.displays[0],
      getAllDisplays: () => fake.displays,
      getDisplayMatching: () => fake.displays[0],
    },
  };
});
import { OwnerAlerts } from "../src/main/ownerAlert";
import type { AlertDisplayPref } from "../src/shared/alertDisplay";
import type { OwnerAlertQuick } from "../src/shared/ownerAlert";

const MAIN = { id: 1, label: "DELL U2720Q", bounds: { x: 0, y: 0, width: 2560, height: 1440 }, workArea: { x: 0, y: 0, width: 2560, height: 1400 }, size: { width: 2560, height: 1440 }, scaleFactor: 1.5, rotation: 0 };
const SIDE = { id: 2, label: "LG HDR 4K", bounds: { x: 2560, y: 0, width: 1080, height: 1920 }, workArea: { x: 2560, y: 0, width: 1080, height: 1880 }, size: { width: 1080, height: 1920 }, scaleFactor: 2, rotation: 90 };

const record = (notificationId: string, over: Partial<OwnerNotification> = {}): OwnerNotification => ({
  notificationId, agentId: "a1", agentName: "Eva", origin: "agent", text: "help", level: "urgent", requestedLevel: "urgent", downgraded: null, muted: false,
  channels: ["desktop", "bigAlert"], needsReply: false, delegation: null, job: null, turnId: null, state: "open",
  createdAt: "2026-10-10T10:00:00.000Z", acknowledgedAt: null, reply: null, closedAt: null, notificationLevel: "urgent", ...over,
} as OwnerNotification);
const connected = (hostId: string): DaemonState => ({ kind: "connected", baseUrl: "fake://", hostId });
const view = () => ({
  methods: ["needsYou", "mark", "desktop", "phone", "sound", "bigAlert"].map((id) => ({ id })),
  fixedCells: { urgent: { bigAlert: true, needsYou: true } },
  effective: { methods: { urgent: { desktop: true, sound: true, phone: false } } },
});
function daemon(alerting: OwnerNotification[]) {
  return {
    capabilities: vi.fn(async () => ({ featureList: ["owner-messages"] })),
    ownerNotifications: vi.fn(async () => alerting),
    getSettings: vi.fn(async () => ({ ownerNotify: { phonePaired: false } })),
    notificationLevels: vi.fn(async () => view()),
    patchNotificationLevels: vi.fn(async () => view()),
    ownerNotifyAction: vi.fn(async () => ({ ok: true })),
  };
}
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

let local: ReturnType<typeof daemon>;
let pref: AlertDisplayPref;
let openNotifySettings: ReturnType<typeof vi.fn<() => void>>;
let alerts: OwnerAlerts;
const call = (request: unknown) => {
  const win = fake.windows.at(-1)!;
  return fake.handler!({ sender: win.webContents }, request);
};

beforeEach(async () => {
  fake.windows.length = 0;
  fake.handler = null;
  fake.displays = [MAIN, SIDE];
  pref = { mode: "follow" };
  local = daemon([record("ntf-1"), record("ntf-2", { notificationLevel: undefined, level: "attention" } as Partial<OwnerNotification>)]);
  openNotifySettings = vi.fn<() => void>();
  alerts = new OwnerAlerts({
    daemonFor: (hostId) => (hostId === "local" ? (local as never) : null),
    shell: { notifyOff: { bigAlert: false, sound: false }, locale: "en", appIcon() {}, show: vi.fn() } as never,
    ownerWindow: () => null,
    openInApp: vi.fn(),
    openEvent: vi.fn(),
    alertDisplay: () => pref,
    setAlertDisplay: (next) => void (pref = next),
    openNotifySettings,
  });
  alerts.start();
  alerts.onDaemonState("local", connected("HOST-A"));
  await flush();
});

describe("alert quick panel", () => {
  it("lists the displays and the alert's level methods (fixed cells marked, phone unpaired)", async () => {
    const q = (await call({ op: "quick", notificationId: "ntf-1" })) as OwnerAlertQuick;
    expect(q.displays.map((d) => [d.id, d.width, d.height, d.portrait, d.primary])).toEqual([[1, 3840, 2160, false, true], [2, 2160, 3840, true, false]]);
    expect(q.display).toEqual({ mode: "follow" });
    expect(q.level).toBe("urgent");
    expect(q.methods).toEqual({ desktop: { on: true, fixed: false }, bigAlert: { on: true, fixed: true }, phone: { on: false, fixed: false }, sound: { on: true, fixed: false } });
    expect(q.phonePaired).toBe(false);
  });

  it("a record without a decided level has no methods table", async () => {
    const q = (await call({ op: "quick", notificationId: "ntf-2" })) as OwnerAlertQuick;
    expect(q.methods).toBeNull();
    expect(local.notificationLevels).not.toHaveBeenCalled();
  });

  it("switches one method of the level on the host; refuses fixed cells and other methods", async () => {
    await call({ op: "setMethod", notificationId: "ntf-1", method: "sound", on: false });
    expect(local.patchNotificationLevels).toHaveBeenCalledWith({ methods: { cells: { urgent: { sound: false } } } });
    expect(await call({ op: "setMethod", notificationId: "ntf-1", method: "bigAlert", on: false })).toEqual({ ok: false, message: "fixed" });
    await expect(call({ op: "setMethod", notificationId: "ntf-1", method: "mark", on: true })).rejects.toThrow("bad method");
    await expect(call({ op: "setMethod", notificationId: "ntf-1", method: "sound", on: "no" })).rejects.toThrow("bad method");
    expect(local.patchNotificationLevels).toHaveBeenCalledTimes(1);
  });

  it("stores a checked display choice and moves the window there; refuses a broken one", async () => {
    const before = fake.windows.at(-1)!.bounds as { x: number };
    expect(before.x).toBeLessThan(2560);
    const side = { mode: "display", id: 2, key: "LG HDR 4K|3840x2160", label: "LG HDR 4K" };
    const q = (await call({ op: "setDisplay", display: side })) as OwnerAlertQuick;
    expect(pref).toEqual(side);
    expect(q.display).toEqual(side);
    expect((fake.windows.at(-1)!.bounds as { x: number }).x).toBeGreaterThanOrEqual(2560);
    await expect(call({ op: "setDisplay", display: { mode: "display", id: "2" } })).rejects.toThrow("bad alert display");
  });

  it("a picked display that is gone: the window follows (here the primary display)", async () => {
    pref = { mode: "display", id: 2, key: "LG HDR 4K|3840x2160", label: "LG HDR 4K" };
    alerts.replace();
    expect((fake.windows.at(-1)!.bounds as { x: number }).x).toBeGreaterThanOrEqual(2560);
    fake.displays = [MAIN];
    alerts.replace();
    expect((fake.windows.at(-1)!.bounds as { x: number }).x).toBeLessThan(2560);
  });

  it("全部设置… opens the app's settings", async () => {
    expect(await call({ op: "openSettings" })).toEqual({ ok: true });
    expect(openNotifySettings).toHaveBeenCalledTimes(1);
    // An older alert page names no alert: the page, no target.
    expect(openNotifySettings).toHaveBeenLastCalledWith(undefined);
  });

  it("全部设置… names the shown alert's host and event; an event alert its key; anything else no target", async () => {
    await call({ op: "openSettings", notificationId: "ntf-1" });
    expect(openNotifySettings).toHaveBeenLastCalledWith({ hostId: "local", event: "ownerNotify.urgent" });
    await call({ op: "openSettings", notificationId: "ntf-2" });
    expect(openNotifySettings).toHaveBeenLastCalledWith({ hostId: "local", event: "ownerNotify.attention" });
    alerts.showEvent({ key: "turn:a1:t9", agentId: "a1", agentName: "Eva", title: "Failed", text: "x", sound: false });
    await call({ op: "openSettings", notificationId: "evt:turn:a1:t9" });
    expect(openNotifySettings).toHaveBeenLastCalledWith({ alertKey: "turn:a1:t9" });
    await call({ op: "openSettings", notificationId: "ntf-unknown" });
    expect(openNotifySettings).toHaveBeenLastCalledWith(undefined);
  });
});

describe("alert window in a side instance (main/osAlerts.ts)", () => {
  it("opens no window for records, events or the demo, and flashes nothing", async () => {
    fake.windows.length = 0;
    const flashFrame = vi.fn();
    const side = new OwnerAlerts({
      daemonFor: (hostId) => (hostId === "local" ? (daemon([record("ntf-9")]) as never) : null),
      shell: { notifyOff: { bigAlert: false, sound: false }, locale: "en", appIcon() {}, show: vi.fn() } as never,
      ownerWindow: () => ({ isDestroyed: () => false, isFocused: () => false, flashFrame, once() {} }) as never,
      openInApp: vi.fn(),
      openEvent: vi.fn(),
      alertDisplay: () => ({ mode: "follow" }),
      setAlertDisplay: vi.fn(),
      openNotifySettings: vi.fn(),
      osAlerts: () => false,
    });
    side.start();
    side.onDaemonState("local", connected("HOST-A"));
    await flush();
    side.showEvent({ key: "approval:1", agentId: "a1", agentName: "Alden", title: "请求你的批准", text: "注册托管服务", sound: true });
    side.showDemo();
    expect(fake.windows.filter((w) => !w.destroyed)).toHaveLength(0);
    expect(flashFrame).not.toHaveBeenCalled();
  });
});
