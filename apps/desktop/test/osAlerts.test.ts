// Side instances never alert the owner outside their window (owner 2026-12-09: members' isolated / mock QA runs posted
// 「demo-writer · 已完成本回合」 toasts and chimes to the owner's desktop as 「Electron」): the rule, main's desktop
// notifications, 置顶提醒窗 and taskbar flash, and the renderer's methods (mock preview included). In-app marks stay.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { osAlertsAllowed } from "../src/shared/osAlerts";

describe("osAlertsAllowed", () => {
  it("honors the new isolation flags and gives explicit empty overrides priority", () => {
    expect(osAlertsAllowed({ TETHYS_UNE_DESKTOP_USER_DATA: "x" })).toBe(false);
    expect(osAlertsAllowed({ TETHYS_UNE_DESKTOP_MULTI_INSTANCE: "1", CUTEX_DESKTOP_MULTI_INSTANCE: "0" })).toBe(false);
    expect(osAlertsAllowed({ TETHYS_UNE_DESKTOP_ALLOW_OS_ALERTS: "0", CUTEX_DESKTOP_ALLOW_OS_ALERTS: "1" })).toBe(false);
    expect(osAlertsAllowed({ TETHYS_UNE_DESKTOP_ALLOW_OS_ALERTS: "", CUTEX_DESKTOP_ALLOW_OS_ALERTS: "1", CUTEX_DESKTOP_USER_DATA: "x" })).toBe(false);
  });

  it("the owner's app (default user data) alerts; a side instance does not", () => {
    expect(osAlertsAllowed({})).toBe(true);
    expect(osAlertsAllowed({ CUTEX_DESKTOP_USER_DATA: "D:/Apps/agent-tmp/x/ud" })).toBe(false);
    expect(osAlertsAllowed({ CUTEX_DESKTOP_MULTI_INSTANCE: "1" })).toBe(false);
    expect(osAlertsAllowed({ CUTEX_DESKTOP_MULTI_INSTANCE: "0" })).toBe(true);
  });

  it("CUTEX_DESKTOP_ALLOW_OS_ALERTS=1 opts a side instance in, =0 silences any run", () => {
    expect(osAlertsAllowed({ CUTEX_DESKTOP_MULTI_INSTANCE: "1", CUTEX_DESKTOP_USER_DATA: "x", CUTEX_DESKTOP_ALLOW_OS_ALERTS: "1" })).toBe(true);
    expect(osAlertsAllowed({ CUTEX_DESKTOP_ALLOW_OS_ALERTS: "0" })).toBe(false);
    expect(osAlertsAllowed({ CUTEX_DESKTOP_USER_DATA: "x", CUTEX_DESKTOP_ALLOW_OS_ALERTS: "yes" })).toBe(false);
  });
});

const shown = vi.hoisted(() => ({ notifications: 0 }));
vi.mock("electron", () => {
  class FakeNotification {
    static isSupported() {
      return true;
    }
    on() {}
    show() {
      shown.notifications++;
    }
    close() {}
  }
  return { Notification: FakeNotification };
});

describe("main in a side instance", () => {
  beforeEach(() => {
    shown.notifications = 0;
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllEnvs());

  async function load(env: Record<string, string>) {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const { DesktopNotifications } = await import("../src/main/notifications");
    const osAlerts = await import("../src/main/osAlerts");
    return { notifications: new DesktopNotifications({ appIcon: () => undefined, show() {} } as never, () => {}), osAlerts };
  }

  it("posts no desktop notification and does not flash; stopping a flash still works", async () => {
    const { notifications, osAlerts } = await load({ CUTEX_DESKTOP_MULTI_INSTANCE: "1", CUTEX_DESKTOP_USER_DATA: "D:/tmp/ud" });
    expect(osAlerts.OS_ALERTS).toBe(false);
    notifications.show({ key: "turn:a:1", title: "demo-writer", body: "已完成本回合" });
    expect(shown.notifications).toBe(0);
    const win = { flashFrame: vi.fn() };
    osAlerts.flashFrame(win, true);
    osAlerts.flashFrame(win, false);
    expect(win.flashFrame.mock.calls).toEqual([[false]]);
  });

  it("the owner's app posts and flashes as before", async () => {
    const { notifications, osAlerts } = await load({ CUTEX_DESKTOP_MULTI_INSTANCE: "", CUTEX_DESKTOP_USER_DATA: "", CUTEX_DESKTOP_ALLOW_OS_ALERTS: "" });
    expect(osAlerts.OS_ALERTS).toBe(true);
    notifications.show({ key: "turn:a:1", title: "Eva", body: "已完成本回合" });
    expect(shown.notifications).toBe(1);
    const win = { flashFrame: vi.fn() };
    osAlerts.flashFrame(win, true);
    expect(win.flashFrame).toHaveBeenCalledWith(true);
  });
});

describe("renderer methods", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.doUnmock("../src/renderer/src/bridge");
    vi.unstubAllGlobals();
  });

  async function methods(bridge: object, isMockBridge: boolean) {
    vi.doMock("../src/renderer/src/bridge", () => ({ bridge }));
    vi.stubGlobal("window", isMockBridge ? { __cutexMockBridge: true } : {});
    vi.doMock("../src/renderer/src/lib/chime", () => ({ chimeSupported: () => true, playChime: vi.fn() }));
    const m = await import("../src/renderer/src/modules/notifications/methods");
    const chime = (await import("../src/renderer/src/lib/chime")).playChime as ReturnType<typeof vi.fn>;
    return { ...m, chime };
  }
  const delivery = { key: "turn:a:1", event: "turn.owner.completed", eventTitle: "", level: "inform" as const, title: "demo-writer", body: "已完成本回合", agentId: "a", agentName: "demo-writer", sound: false };

  it("a side instance's main says no: every OS method is unavailable and delivers nothing", async () => {
    const shell = { state: vi.fn(async () => ({ notificationsSupported: true, osAlerts: false })), notify: vi.fn(), eventAlert: vi.fn() };
    const m = await methods({ shell }, false);
    expect(m.desktopMethod.available()).toBe("ok"); // not known yet
    await m.loadMethodSupport();
    for (const item of [m.desktopMethod, m.soundMethod, m.bigAlertMethod]) {
      expect(item.available()).toBe("unsupported");
      item.deliver(delivery);
    }
    expect(shell.notify).not.toHaveBeenCalled();
    expect(shell.eventAlert).not.toHaveBeenCalled();
    expect(m.chime).not.toHaveBeenCalled();
  });

  it("the mock preview (e.g. in a bare Electron window that grants web notifications) never notifies or chimes", async () => {
    const created = vi.fn();
    vi.stubGlobal("Notification", Object.assign(function () { created(); }, { permission: "granted", requestPermission: vi.fn() }));
    const m = await methods({ shell: undefined }, true);
    await m.loadMethodSupport();
    expect(m.desktopMethod.available()).toBe("unsupported");
    m.desktopMethod.deliver(delivery);
    m.soundMethod.deliver(delivery);
    expect(created).not.toHaveBeenCalled();
    expect(m.chime).not.toHaveBeenCalled();
  });

  it("the owner's app: methods work as before", async () => {
    const shell = { state: vi.fn(async () => ({ notificationsSupported: true })), notify: vi.fn(async () => {}), eventAlert: vi.fn(async () => {}) };
    const m = await methods({ shell }, false);
    await m.loadMethodSupport();
    expect(m.desktopMethod.available()).toBe("ok");
    m.desktopMethod.deliver(delivery);
    m.soundMethod.deliver(delivery);
    m.bigAlertMethod.deliver(delivery);
    expect(shell.notify).toHaveBeenCalledTimes(1);
    expect(shell.eventAlert).toHaveBeenCalledTimes(1);
    expect(m.chime).toHaveBeenCalledTimes(1);
  });
});
