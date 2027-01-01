import { describe, expect, it } from "vitest";
import { BROWSER_ERROR_CODES } from "@cutex-desktop/browser-protocol";
import { RELAY_CODES } from "../src/main/browser/relayTypes";
import { browserErrorKey } from "../src/renderer/src/modules/browser/browserState";
import { zhCN } from "../src/renderer/src/modules/browser/i18n";
import { en } from "../src/renderer/src/modules/browser/i18n.en";
import { browserToolView } from "../src/renderer/src/modules/browser/browserTimeline";
import { browserRefusalAction } from "../src/shared/browser";

describe("browser owner error localization", () => {
  it("offers the explicit owner confirmation only for SSH desktop loopback", () => {
    expect(browserRefusalAction("remote_loopback")).toBe("allowDesktopLoopback");
    expect(browserRefusalAction("protected_endpoint")).toBeNull();
    expect(zhCN["browser.refusal.openDesktopLoopback"]).toContain("本机");
    expect(en["browser.refusal.openDesktopLoopback"]).toContain("this computer");
  });
  it.each([...new Set([...RELAY_CODES, ...BROWSER_ERROR_CODES, "browser_identity_recovered"])])("localizes %s in both languages without raw diagnostics", code => {
    const key = browserErrorKey({ code, message: "SECRET http://private/" });
    expect(key).not.toBe("browser.error.unknown");
    expect(zhCN[key]).toBeTruthy(); expect(en[key]).toBeTruthy(); expect(zhCN[key]).not.toBe(code); expect(en[key]).not.toBe(code);
    expect(browserErrorKey(new Error(`Error invoking remote method 'cutex:browser': Error: ${code}`))).toBe(key);
  });
  it.each(RELAY_CODES.filter(code => code !== "loopback_only"))("timeline recognizes safe typed %s for the same localized projection", code => {
    const view = browserToolView({ id: "i", type: "mcpToolCall", server: "cutex", tool: "browser_open", status: "completed",
      result: { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code, message: "SECRET" } }) }] } });
    expect(view?.errorCode).toBe(code);
    expect(view?.state).toBe(code === "outcome_unknown" ? "unknown" : "failed");
    expect(JSON.stringify(view)).not.toContain("SECRET");
  });
  it("gives actionable lease-limit and honest isolated-recovery text, never an arbitrary message fallback", () => {
    // Owner 2026-12-10: says why (the code) and that nothing else changed — no 「请先释放一个标签」.
    expect(zhCN[browserErrorKey("lease_limit")]).toContain("lease_limit"); expect(zhCN[browserErrorKey("lease_limit")]).toContain("已有标签不受影响");
    expect(zhCN[browserErrorKey("lease_limit")]).not.toContain("请先释放"); expect(en[browserErrorKey("lease_limit")]).toContain("lease_limit");
    expect(zhCN[browserErrorKey("browser_identity_recovered")]).toContain("原登录状态未沿用");
    expect(browserErrorKey(Error("SECRET token=private"))).toBe("browser.error.unknown");
  });
});
