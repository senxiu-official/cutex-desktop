import { describe, expect, it } from "vitest";
import { AUTO_ONLINE_METHOD, autoOnlineOf, checkAutoOnlineParams } from "../src/shared/autoOnline";
import { SESSION_ACTION_METHODS } from "../src/shared/ipc";

describe("开机自动上线 (runtime-auto-online-on-boot)", () => {
  it("is an allowed session action whose params are exactly { enabled: boolean }", () => {
    expect((SESSION_ACTION_METHODS as readonly string[]).includes(AUTO_ONLINE_METHOD)).toBe(true);
    expect(() => checkAutoOnlineParams({ enabled: true })).not.toThrow();
    expect(() => checkAutoOnlineParams({ enabled: "yes" })).toThrow();
    expect(() => checkAutoOnlineParams({ enabled: true, expectedRevision: 3 })).toThrow();
    expect(() => checkAutoOnlineParams({})).toThrow();
  });
  it("shows only what cutex reports; absent on older hosts", () => {
    expect(autoOnlineOf({ autoOnlineOnBoot: true })).toBe(true);
    expect(autoOnlineOf({ autoOnlineOnBoot: false })).toBe(false);
    expect(autoOnlineOf({})).toBeUndefined();
  });
});
