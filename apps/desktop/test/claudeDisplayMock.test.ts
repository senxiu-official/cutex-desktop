// @vitest-environment jsdom
// The preview's Claude display versions (runtimes / agent-config mocks): on by default, off under ?claudeDisplayOld.
import { afterEach, describe, expect, it, vi } from "vitest";

async function load(search: string) {
  vi.resetModules();
  window.history.replaceState(null, "", `/${search}`);
  return (await import("../src/renderer/src/modules/runtimes/mock")).mock;
}
afterEach(() => window.history.replaceState(null, "", "/"));

describe("Claude display versions in the preview", () => {
  it("a new host: capability, runtimes and plan carry 2.1.(312+N)-rN", async () => {
    const mock = await load("");
    expect(mock.features?.new).toContain("claude-runtime-display-version");
    const api = mock.api!({} as never);
    const view = await api.runtimes!();
    expect(view?.claude?.find(v => v.release === "claude-r5")).toMatchObject({ displayVersion: "2.1.317-r5", cliVersion: "2.1.317", sdkVersion: "0.2.175" });
    expect((await api.runtimePrunePlan!()).versions.find(v => v.release === "claude-r4")?.displayVersion).toBe("2.1.316-r4");
  });
  it("an older host: no capability, no fields", async () => {
    const mock = await load("?claudeDisplayOld");
    expect(mock.features?.new).not.toContain("claude-runtime-display-version");
    const api = mock.api!({} as never);
    expect((await api.runtimes!())?.claude?.some(v => "displayVersion" in v)).toBe(false);
    expect((await api.runtimePrunePlan!()).versions.some(v => v.displayVersion)).toBe(false);
  });
});
