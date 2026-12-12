// owner_notify desktop notifications (owner 2026-12-07): urgent ones are Windows 11 important notifications
// (scenario="urgent", shown during Do Not Disturb when allowed), and their title says 主人通知 · who · level.
import { describe, expect, it } from "vitest";
import { urgentToastXml, windowsBuild } from "../src/shared/toastXml";
import { sanitizeShellNotification } from "../src/shared/notificationLevels";
import { ownerNotifyToastTitle } from "../src/renderer/src/lib/ownerNotify";

describe("urgent toast XML", () => {
  it("reads the Windows build", () => {
    expect(windowsBuild("10.0.26200")).toBe(26200);
    expect(windowsBuild("10.0.19045")).toBe(19045);
    expect(windowsBuild("14.5")).toBe(0);
  });

  it("only urgent, on Windows 11 builds that know the scenario; silent, escaped", () => {
    const xml = urgentToastXml({ title: "主人通知 · Eva · 紧急", body: "a < b & \"c\"", urgent: true }, "win32", "10.0.26200");
    expect(xml).toBe('<toast scenario="urgent"><visual><binding template="ToastGeneric"><text>主人通知 · Eva · 紧急</text><text>a &lt; b &amp; &quot;c&quot;</text></binding></visual><audio silent="true"/></toast>');
    expect(urgentToastXml({ title: "t", body: "", urgent: true }, "win32", "10.0.22546")).toContain("<text>t</text></binding>");
    expect(urgentToastXml({ title: "t", body: "b" }, "win32", "10.0.26200")).toBeNull();
    expect(urgentToastXml({ title: "t", body: "b", urgent: true }, "win32", "10.0.22000")).toBeNull();
    expect(urgentToastXml({ title: "t", body: "b", urgent: true }, "darwin", "24.0.0")).toBeNull();
  });

  it("main keeps only a true urgent flag from the renderer", () => {
    expect(sanitizeShellNotification({ key: "owner-notify:ntf-1", title: "t", body: "b", urgent: true })).toEqual({ key: "owner-notify:ntf-1", title: "t", body: "b", urgent: true });
    expect(sanitizeShellNotification({ key: "k", title: "t", body: "b", urgent: "yes" })).toEqual({ key: "k", title: "t", body: "b" });
  });
});

describe("owner_notify toast title", () => {
  const translate = (_key: "ownerNotify.toastTitle", vars: { from: string; level: string }) => `主人通知 · ${vars.from} · ${vars.level}`;

  it("names it an owner notification with who and the level, the host first when not the one shown", () => {
    expect(ownerNotifyToastTitle(translate, { host: null, from: "Eva", level: "紧急" })).toBe("主人通知 · Eva · 紧急");
    expect(ownerNotifyToastTitle(translate, { host: "Remote", from: "Eva", level: "需要你" })).toBe("Remote · 主人通知 · Eva · 需要你");
  });
});

describe("alert quick panel words", () => {
  it("zh-CN, English for other locales, Traditional text without Simplified-only characters", async () => {
    const { quickStrings } = await import("../src/renderer/src/ownerAlert/model");
    expect(quickStrings("zh-CN").follow).toBe("跟随当前窗口");
    expect(quickStrings("de-DE").follow).toBe("Follow current window");
    for (const id of ["zh-Hant-CN", "zh-Hant-TW", "zh-Hant-HK", "zh-Hant-MO"] as const) {
      const text = JSON.stringify(quickStrings(id));
      expect(text).not.toMatch(/[显启动体处贴页发内这标权来设备连该]/);
    }
  });
});
