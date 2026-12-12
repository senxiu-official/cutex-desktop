// Where the 置顶提醒窗 shows (shared/alertDisplay.ts): follow / primary / a picked display found by id and stable key,
// falling back to follow when it is not connected; the pickers' options; DesktopPrefs keeps only a checked choice.
import { describe, expect, it } from "vitest";
import { describeDisplays, displayKey, displayOptionValue, displayText, parseAlertDisplay, pickAlertDisplay, prefOfOption, selectedOption, type DisplayLike } from "../src/shared/alertDisplay";
import { parsePrefs } from "../src/shared/shell";

const dell: DisplayLike = { id: 10, label: "DELL U2720Q", bounds: { x: 0, y: 0, width: 2560, height: 1440 }, size: { width: 2560, height: 1440 }, scaleFactor: 1.5, rotation: 0 };
const lgPortrait: DisplayLike = { id: 20, label: "LG HDR 4K", bounds: { x: 2560, y: 0, width: 1080, height: 1920 }, size: { width: 1080, height: 1920 }, scaleFactor: 2, rotation: 90 };
const laptop: DisplayLike = { id: 30, label: "", bounds: { x: -1280, y: 0, width: 1280, height: 800 }, size: { width: 1280, height: 800 }, scaleFactor: 2, rotation: 0 };
const all = [dell, lgPortrait, laptop];
const words = { numbered: "显示器 {n}", portrait: "竖屏", landscape: "横屏", primary: "主显示器" };

describe("display list", () => {
  it("keys by name and native resolution, the same when the screen is turned", () => {
    expect(displayKey(dell)).toBe("DELL U2720Q|3840x2160");
    expect(displayKey(lgPortrait)).toBe("LG HDR 4K|3840x2160");
    expect(displayKey({ ...lgPortrait, size: { width: 1920, height: 1080 }, rotation: 0 })).toBe(displayKey(lgPortrait));
  });

  it("describes resolution as turned, orientation and the primary display", () => {
    const list = describeDisplays(all, 10);
    expect(list[0]).toMatchObject({ id: 10, width: 3840, height: 2160, portrait: false, primary: true });
    expect(list[1]).toMatchObject({ id: 20, width: 2160, height: 3840, portrait: true, primary: false });
    expect(displayText(list[0]!, 0, words)).toBe("DELL U2720Q · 3840×2160 · 横屏 · 主显示器");
    expect(displayText(list[1]!, 1, words)).toBe("LG HDR 4K · 2160×3840 · 竖屏");
    expect(displayText(list[2]!, 2, words)).toBe("显示器 3 · 2560×1600 · 横屏");
  });
});

describe("pickAlertDisplay", () => {
  const lgPref = { mode: "display" as const, id: 20, key: "LG HDR 4K|3840x2160", label: "LG HDR 4K" };

  it("follows the owner's window by default, else the primary display", () => {
    expect(pickAlertDisplay({ mode: "follow" }, all, 10, 30)).toEqual({ id: 30, fallback: false });
    expect(pickAlertDisplay(undefined, all, 10, null)).toEqual({ id: 10, fallback: false });
    expect(pickAlertDisplay({ mode: "follow" }, all, 10, 99)).toEqual({ id: 10, fallback: false });
  });

  it("primary ignores the owner's window", () => {
    expect(pickAlertDisplay({ mode: "primary" }, all, 10, 30)).toEqual({ id: 10, fallback: false });
  });

  it("a picked display by id, or by key after a reboot renumbered it", () => {
    expect(pickAlertDisplay(lgPref, all, 10, 30)).toEqual({ id: 20, fallback: false });
    const renumbered = [dell, { ...lgPortrait, id: 21 }, laptop];
    expect(pickAlertDisplay(lgPref, renumbered, 10, 30)).toEqual({ id: 21, fallback: false });
  });

  it("not connected (or two displays with that key): follows the owner's window", () => {
    expect(pickAlertDisplay(lgPref, [dell, laptop], 10, 30)).toEqual({ id: 30, fallback: true });
    expect(pickAlertDisplay(lgPref, [dell, laptop], 10, null)).toEqual({ id: 10, fallback: true });
    const twins = [dell, { ...lgPortrait, id: 21 }, { ...lgPortrait, id: 22 }];
    expect(pickAlertDisplay(lgPref, twins, 10, null)).toEqual({ id: 10, fallback: true });
  });
});

describe("pickers and stored preference", () => {
  const list = describeDisplays(all, 10);

  it("options round-trip; a gone display has no option", () => {
    expect(selectedOption({ mode: "follow" }, list)).toBe("follow");
    expect(selectedOption({ mode: "primary" }, list)).toBe("primary");
    expect(selectedOption({ mode: "display", id: 99, key: list[1]!.key, label: "LG" }, list)).toBe(displayOptionValue(list[1]!));
    expect(selectedOption({ mode: "display", id: 5, key: "BenQ|3840x2160", label: "BenQ" }, list)).toBeNull();
    expect(prefOfOption(displayOptionValue(list[1]!), list)).toEqual({ mode: "display", id: 20, key: list[1]!.key, label: "LG HDR 4K" });
    expect(prefOfOption("follow", list)).toEqual({ mode: "follow" });
    expect(prefOfOption("missing", list)).toBeNull();
  });

  it("parses only a well-formed preference", () => {
    expect(parseAlertDisplay({ mode: "primary" })).toEqual({ mode: "primary" });
    expect(parseAlertDisplay({ mode: "display", id: 20, key: "k", label: 3 })).toEqual({ mode: "display", id: 20, key: "k", label: "" });
    for (const bad of [null, "follow", { mode: "display", id: 1.5, key: "k" }, { mode: "display", id: 1, key: "" }, { mode: "display", id: 1, key: "x".repeat(201) }, { mode: "other" }]) {
      expect(parseAlertDisplay(bad)).toBeNull();
    }
  });

  it("DesktopPrefs keeps a picked / primary choice and drops follow or a broken one", () => {
    const pref = { mode: "display", id: 20, key: "LG HDR 4K|3840x2160", label: "LG HDR 4K" };
    expect(parsePrefs({ ownerAlertDisplay: pref }).ownerAlertDisplay).toEqual(pref);
    expect(parsePrefs({ ownerAlertDisplay: { mode: "primary" } }).ownerAlertDisplay).toEqual({ mode: "primary" });
    expect(parsePrefs({ ownerAlertDisplay: { mode: "follow" } }).ownerAlertDisplay).toBeUndefined();
    expect(parsePrefs({ ownerAlertDisplay: { mode: "display" } }).ownerAlertDisplay).toBeUndefined();
  });
});
