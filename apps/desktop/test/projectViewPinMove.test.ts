// @vitest-environment jsdom
// The title bar's pin of the former 项目视图 launcher (pane kind) moves to the project page's Shelf action once
// (owner 2026-12-03: the button's id changed, a pin must not be lost).
import { beforeEach, describe, expect, it } from "vitest";
import { getUiPrefs, setUiPref } from "../src/renderer/src/lib/prefs";
import { movePinnedLauncher } from "../src/renderer/src/modules/project-view/open";

describe("project-view pin move", () => {
  beforeEach(() => setUiPref("sideLauncherPins", {}));

  it("moves the old launcher's pin to action:project-view.open and leaves other pins", () => {
    setUiPref("sideLauncherPins", { "project-view.view": true, terminal: false });
    movePinnedLauncher();
    expect(getUiPrefs().sideLauncherPins).toEqual({ terminal: false, "action:project-view.open": true });
    movePinnedLauncher();
    expect(getUiPrefs().sideLauncherPins).toEqual({ terminal: false, "action:project-view.open": true });
  });

  it("keeps a choice already made for the new launcher", () => {
    setUiPref("sideLauncherPins", { "project-view.view": true, "action:project-view.open": false });
    movePinnedLauncher();
    expect(getUiPrefs().sideLauncherPins).toEqual({ "action:project-view.open": false });
  });
});
