// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_PORTRAIT_THEMES } from "../src/shared/portraitDefaults";
import { DEFAULT_FLIPS, pinFlippedDefaults } from "../src/renderer/src/modules/defaultFlips";
import { MODULES_PREFS_KEY } from "../src/renderer/src/modules/types";
// Load the preference graph before the timed assertions; each case still
// resets its module state to check fresh-install and saved choices.
import "../src/renderer/src/lib/prefs";
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
afterEach(() => localStorage.clear());
it("retains the existing device's enabled modules, portrait order and absent custom themes across restarts", async () => {
  const selected = [DEFAULT_PORTRAIT_THEMES[5], "my-custom/season", DEFAULT_PORTRAIT_THEMES[2]];
  const preferences = JSON.stringify({ portraitPacks: selected, agentAvatarDefault: "important" });
  const modules = JSON.stringify({ v: 1, enabled: { alarms: false, browser: true, "desk-pet": false, workspace: false } });
  localStorage.setItem("cutex-desktop.ui", preferences);
  localStorage.setItem(MODULES_PREFS_KEY, modules);
  for (const flip of DEFAULT_FLIPS) localStorage.setItem(flip.marker, "1");
  for (const launch of ["upgrade", "restart"]) {
    vi.resetModules();
    expect(pinFlippedDefaults(localStorage), launch).toEqual([]);
    const { getUiPrefs } = await import("../src/renderer/src/lib/prefs");
    expect(getUiPrefs().portraitPacks, launch).toEqual(selected);
    expect(localStorage.getItem("cutex-desktop.ui"), launch).toBe(preferences);
    expect(localStorage.getItem(MODULES_PREFS_KEY), launch).toBe(modules);
  }
});
it("defaults a new install to the owner kit, preserving explicit off and legacy letter choices", async () => {
  localStorage.clear(); vi.resetModules();
  const fresh = await import("../src/renderer/src/lib/prefs");
  expect(fresh.getUiPrefs().portraitPacks).toEqual(DEFAULT_PORTRAIT_THEMES);
  for (const saved of [{ portraitPacks: [] }, { agentAvatarDefault: "letter" }]) {
    localStorage.clear(); localStorage.setItem("cutex-desktop.ui", JSON.stringify(saved)); vi.resetModules();
    const loaded = await import("../src/renderer/src/lib/prefs");
    expect(loaded.getUiPrefs().portraitPacks).toEqual([]);
  }
});
