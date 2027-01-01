// Owner 2026-12-04 「把claude science删了」: an install that had Claude Science on starts cleanly — its switch, own
// preferences, seed marker, pins and launch-page choices go; its saved Shelf tabs are dropped at restore.
import { describe, expect, it } from "vitest";
import { forgetRetiredModules, isRetiredKind, withoutRetiredKeys } from "../src/renderer/src/lib/retiredModules";
import { isRetiredModuleId, RETIRED_MODULE_IDS, BUILT_IN_MODULE_IDS, UPGRADE_PACK_BASELINES } from "../src/shared/modulePacks";

const memory = (init: Record<string, string>) => {
  const data = new Map(Object.entries(init));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null };
};

describe("retired modules", () => {
  it("claude-science is retired and no longer built in or an upgrade pack", () => {
    expect(RETIRED_MODULE_IDS).toEqual(["claude-science", "project-board"]);
    expect(isRetiredModuleId("claude-science")).toBe(true);
    expect(isRetiredModuleId("nci")).toBe(false);
    expect(BUILT_IN_MODULE_IDS).not.toContain("claude-science");
    expect(Object.keys(UPGRADE_PACK_BASELINES)).not.toContain("claude-science");
  });
  it("kinds, page kinds and nav ids of a retired module", () => {
    expect(isRetiredKind("page:claude-science.page")).toBe(true);
    expect(isRetiredKind("claude-science.accounts")).toBe(true);
    expect(isRetiredKind("claude-science.nav")).toBe(true);
    expect(isRetiredKind("page:workflows.page")).toBe(false);
    expect(isRetiredKind("claude-accounts.list")).toBe(false);
    const pins = { "page:claude-science.page": true, "browser.tab": false };
    expect(withoutRetiredKeys(pins)).toEqual({ "browser.tab": false });
    const clean = { "browser.tab": true };
    expect(withoutRetiredKeys(clean)).toBe(clean);
  });
  it("start-up forgets the switch, its place, its own preferences and the seed marker; leaves the rest", () => {
    const s = memory({
      "cutex-desktop.modules": JSON.stringify({ v: 1, enabled: { "claude-science": true, nci: true }, place: { "claude-science": "x" } }),
      "cutex-desktop.module.claude-science": "{}",
      "cutex-desktop.module.claude-science.accounts": "[]",
      "cutex-desktop.modules.seed.claude-science": "1",
      "cutex-desktop.modules.seed.nci": "1",
      "cutex-desktop.module.claude-accounts": "{}",
    });
    forgetRetiredModules(s);
    expect(JSON.parse(s.data.get("cutex-desktop.modules")!)).toEqual({ v: 1, enabled: { nci: true }, place: {} });
    expect([...s.data.keys()].sort()).toEqual(["cutex-desktop.module.claude-accounts", "cutex-desktop.modules", "cutex-desktop.modules.seed.nci"]);
  });
  it("unreadable preferences are left alone", () => {
    const s = memory({ "cutex-desktop.modules": "{not json" });
    expect(() => forgetRetiredModules(s)).not.toThrow();
    expect(s.data.get("cutex-desktop.modules")).toBe("{not json");
  });
});
