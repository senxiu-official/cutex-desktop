import { describe, expect, it } from "vitest";
import { autoOnlineFailureOf, onlyBootFailures } from "../src/renderer/src/lib/runtimeRestore";

describe("restore card: boot auto-online failure reasons (r331 autoOnlineFailure)", () => {
  it("words the known codes and keeps unknown ones raw", () => {
    expect(autoOnlineFailureOf({ autoOnlineFailure: "maintenance_in_progress" })).toEqual({ key: "restore.failure.maintenance" });
    expect(autoOnlineFailureOf({ autoOnlineFailure: "workspace_migration_wait_timeout" })).toEqual({ key: "restore.failure.migrationTimeout" });
    expect(autoOnlineFailureOf({ autoOnlineFailure: "agent_bus_unavailable" })).toEqual({ code: "agent_bus_unavailable" });
  });
  it("older hosts (no field) show nothing new", () => {
    expect(autoOnlineFailureOf({})).toBeNull();
    expect(autoOnlineFailureOf({ autoOnlineFailure: null })).toBeNull();
    expect(autoOnlineFailureOf({ autoOnlineFailure: " " })).toBeNull();
    expect(onlyBootFailures([{}, {}])).toBe(false);
  });
  it("the headline says 开机没能自动上线 only when every item is a boot failure", () => {
    expect(onlyBootFailures([{ autoOnlineFailure: "maintenance_in_progress" }, { autoOnlineFailure: "x" }])).toBe(true);
    expect(onlyBootFailures([{ autoOnlineFailure: "maintenance_in_progress" }, {}])).toBe(false);
    expect(onlyBootFailures([])).toBe(false);
  });
});
