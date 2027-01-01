import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { applyCrashSwitches, CrashLog, crashSource, GPU_CRASH_LIMIT_SWITCH, RECOVERY_RELOAD_URL, recoveryPageUrl, RendererRecovery } from "../src/main/crashResilience";

const mainSource = () => readFileSync(join(__dirname, "../src/main/index.ts"), "utf8");

describe("GPU process crash limit", () => {
  it("turns Chromium's crash limit off and nothing else", () => {
    const appendSwitch = vi.fn();
    applyCrashSwitches({ appendSwitch });
    expect(appendSwitch.mock.calls).toEqual([[GPU_CRASH_LIMIT_SWITCH]]);
    expect(GPU_CRASH_LIMIT_SWITCH).toBe("disable-gpu-process-crash-limit");
  });

  it("is applied at module load, before app ready, and keeps the 3D API domain blocking", () => {
    const main = mainSource();
    const applied = main.indexOf("applyCrashSwitches(app.commandLine);");
    expect(applied).toBeGreaterThan(0);
    expect(applied).toBeLessThan(main.indexOf("app.whenReady()"));
    expect(main).not.toContain("disableDomainBlockingFor3DAPIs");
    expect(readFileSync(join(__dirname, "../src/main/crashResilience.ts"), "utf8")).not.toMatch(/disableDomainBlockingFor3DAPIs\(/);
  });
});

describe("crashSource", () => {
  it("names a service by slug and a web page by host, never the path or query", () => {
    expect(crashSource({ url: "http://native-framing-review.svc.localhost:24300/view?token=abc", type: "webview" }))
      .toEqual({ kind: "service", type: "webview", slug: "native-framing-review" });
    expect(crashSource({ url: "https://example.com/a/b?secret=1#x", type: "webview" })).toEqual({ kind: "web", type: "webview", host: "example.com" });
    expect(crashSource({ url: "http://127.0.0.1:5173/x?y", type: "webview" })).toEqual({ kind: "local", type: "webview", host: "127.0.0.1" });
    expect(crashSource({ url: "file:///C:/app/index.html", type: "window", appWindow: true })).toEqual({ kind: "app-window", type: "window" });
    expect(crashSource({ url: "file:///C:/app/index.html", type: "window", appUrl: (u) => u.startsWith("file://") })).toEqual({ kind: "app-page", type: "window" });
    expect(crashSource({ url: "", type: "webview" })).toEqual({ kind: "other", type: "webview" });
    expect(JSON.stringify(crashSource({ url: "cutex-frame://doc/x?k=v" }))).not.toContain("k=v");
  });
});

describe("CrashLog", () => {
  it("writes one numbered line per GPU crash so the log's repeat filter keeps each", () => {
    const log = vi.fn();
    const crashes = new CrashLog(log, () => 1000);
    for (let i = 0; i < 10; i++) crashes.childGone({ type: "GPU", reason: "crashed", exitCode: -2147483645 });
    expect(log).toHaveBeenCalledTimes(10);
    const messages = log.mock.calls.map(([record]) => record.message);
    expect(new Set(messages).size).toBe(10);
    expect(log.mock.calls[9]![0]).toMatchObject({ source: "crash", method: "child-process-gone", processType: "GPU", reason: "crashed", exitCode: -2147483645, seq: 10 });
  });

  it("caps each kind at 12 a minute and reports how many it dropped", () => {
    let now = 0;
    const log = vi.fn();
    const crashes = new CrashLog(log, () => now);
    for (let i = 0; i < 20; i++) crashes.rendererGone({ kind: "service", slug: "s" }, { reason: "oom", exitCode: 1 });
    crashes.childGone({ type: "Utility", reason: "crashed", exitCode: 3 });
    expect(log).toHaveBeenCalledTimes(13);
    now = 60_000;
    crashes.rendererGone({ kind: "service", slug: "s" }, { reason: "oom", exitCode: 1 });
    expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ method: "render-process-gone", origin: "service", slug: "s", seq: 21, dropped: 8 }));
  });

  it("logs hangs and recoveries with their origin", () => {
    const log = vi.fn();
    const crashes = new CrashLog(log);
    crashes.hang({ kind: "web", type: "webview", host: "example.com" }, "unresponsive");
    crashes.hang({ kind: "web", type: "webview", host: "example.com" }, "responsive");
    crashes.recovery("reload", "crashed");
    expect(log.mock.calls.map(([r]) => r.method)).toEqual(["unresponsive", "responsive", "app-window-recovery"]);
    expect(log.mock.calls[0]![0]).toMatchObject({ origin: "web", contentsType: "webview", host: "example.com" });
    expect(log.mock.calls[2]![0]).toMatchObject({ action: "reload", reason: "crashed" });
  });
});

describe("RendererRecovery", () => {
  it("reloads twice a minute, then holds until the owner reloads", () => {
    let now = 0;
    const recovery = new RendererRecovery(() => now);
    expect(recovery.next()).toBe("reload");
    now = 10_000;
    expect(recovery.next()).toBe("reload");
    now = 20_000;
    expect(recovery.next()).toBe("hold");
    now = 61_000; // the first reload has left the minute
    expect(recovery.next()).toBe("reload");
    expect(recovery.next()).toBe("hold");
    recovery.reset();
    expect(recovery.next()).toBe("reload");
  });
});

describe("recovery page", () => {
  const html = (url: string) => decodeURIComponent(url.slice(url.indexOf(",") + 1));

  it("says why in the owner's language, with a reload link and no script or network", () => {
    const zh = html(recoveryPageUrl("zh-CN", "oom", 3));
    expect(zh).toContain("窗口已停止");
    expect(zh).toContain("内存不足");
    expect(zh).toContain(`href="${RECOVERY_RELOAD_URL}"`);
    expect(zh).toContain("重新载入");
    expect(zh).toContain("default-src 'none'");
    expect(zh).not.toMatch(/<script/i);
    const en = html(recoveryPageUrl("en", "crashed", 3));
    expect(en).toContain("The window stopped");
    expect(en).toContain("crashed 3 times");
    expect(en).toContain(">Reload<");
    expect(html(recoveryPageUrl("zh-Hant-TW", "killed", 3))).toContain("重新載入");
  });

  it("shows an unknown reason's raw code", () => {
    expect(html(recoveryPageUrl("zh-CN", "integrity-failure", 3))).toContain("integrity-failure");
    expect(html(recoveryPageUrl("en", "memory-eviction", 3))).toContain("memory-eviction");
  });

  it("is wired: the main window reloads after a crash and the recovery link reloads the app", () => {
    const main = mainSource();
    expect(main).toContain("const action = windowRecovery.next();");
    expect(main).toContain("if (action === \"reload\") loadAppPage(win, false);");
    expect(main).toContain("event.url === RECOVERY_RELOAD_URL");
    expect(main).toContain("app.on(\"render-process-gone\", (_event, contents, details) => crashLog.rendererGone(contentsSource(contents), details));");
  });
});
