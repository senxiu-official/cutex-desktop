// 在浮窗中打开 (module message-popout, owner 2026-12-12), main side: popout tickets (main/deskWindows.ts kind "popout"),
// where a popout opens (shared/popoutDisplay.ts, shared/windowBounds.ts placePopout) and the stored preference
// (shared/shell.ts parsePrefs). The renderer's bar button: test/turnFooterBar.test.tsx.
import { describe, expect, it } from "vitest";
import { DeskRegistry, deskKindOf, MAX_DESKS, MAX_POPOUTS } from "../src/main/deskWindows";
import type { DisplayLike } from "../src/shared/alertDisplay";
import { parsePopoutDisplay, pickPopoutDisplay } from "../src/shared/popoutDisplay";
import { parsePrefs } from "../src/shared/shell";
import { DEFAULT_POPOUT_SIZE, MIN_POPOUT_SIZE, parseWindowStates, placePopout, POPOUT_CASCADE, type Rect } from "../src/shared/windowBounds";

const MAIN = 7;

function registry(multiWindow: boolean) {
  let n = 0;
  return new DeskRegistry<{ name: string }>(() => 1_000, (bytes) => (n++).toString(16).padStart(bytes * 2, "0"), () => multiWindow);
}

describe("popout tickets", () => {
  it("are not behind 多窗口: a popout opens while desks are refused", () => {
    const reg = registry(false);
    expect(reg.issue(MAIN)).toBeNull();
    const ticket = reg.issue(MAIN, undefined, "popout")!;
    expect(ticket.deskId).toMatch(/^p[0-9a-f]{12}$/);
    expect(deskKindOf(ticket.deskId)).toBe("popout");
    expect(reg.admit({ url: "about:blank", frameName: ticket.name, openerId: MAIN })).toBe(ticket.deskId);
    expect(reg.register(ticket.name, MAIN, { name: ticket.name }, 40)?.deskId).toBe(ticket.deskId);
  });

  it("admit stays main's one-use about:blank check", () => {
    const reg = registry(false);
    const ticket = reg.issue(MAIN, undefined, "popout")!;
    expect(reg.admit({ url: "https://example.com/", frameName: ticket.name, openerId: MAIN })).toBeNull();
    expect(reg.admit({ url: "about:blank", frameName: ticket.name, openerId: 9 })).toBeNull();
    expect(reg.admit({ url: "about:blank", frameName: ticket.name, openerId: MAIN })).toBe(ticket.deskId);
    expect(reg.admit({ url: "about:blank", frameName: ticket.name, openerId: MAIN })).toBeNull();
  });

  it("their own cap; never a requested id; desks keep theirs", () => {
    const reg = registry(true);
    expect(reg.issue(MAIN, "p0123456789ab", "popout")!.deskId).not.toBe("p0123456789ab");
    for (let i = 1; i < MAX_POPOUTS; i++) expect(reg.issue(MAIN, undefined, "popout")).not.toBeNull();
    expect(reg.issue(MAIN, undefined, "popout")).toBeNull();
    for (let i = 0; i < MAX_DESKS; i++) expect(reg.issue(MAIN)!.deskId).toMatch(/^d/);
    expect(reg.issue(MAIN)).toBeNull();
  });
});

const dell: DisplayLike = { id: 10, label: "DELL U2720Q", bounds: { x: 0, y: 0, width: 2560, height: 1440 }, size: { width: 2560, height: 1440 }, scaleFactor: 1.5, rotation: 0 };
const laptop: DisplayLike = { id: 30, label: "", bounds: { x: -1280, y: 0, width: 1280, height: 800 }, size: { width: 1280, height: 800 }, scaleFactor: 2, rotation: 0 };

describe("浮窗位置", () => {
  it("follow (default) / primary / a display as the 置顶提醒窗 picks; 上次的位置 leaves it to the last bounds", () => {
    expect(pickPopoutDisplay(undefined, [dell, laptop], 10, 30)).toEqual({ id: 30, follow: 30 });
    expect(pickPopoutDisplay({ mode: "primary" }, [dell, laptop], 10, 30)).toEqual({ id: 10, follow: 30 });
    expect(pickPopoutDisplay({ mode: "last" }, [dell, laptop], 10, 30)).toEqual({ id: null, follow: 30 });
  });

  it("the stored preference: last kept, follow dropped, junk ignored", () => {
    expect(parsePopoutDisplay({ mode: "last" })).toEqual({ mode: "last" });
    expect(parsePopoutDisplay({ mode: "nope" })).toBeNull();
    expect(parsePrefs({ messagePopoutDisplay: { mode: "last" } }).messagePopoutDisplay).toEqual({ mode: "last" });
    expect(parsePrefs({ messagePopoutDisplay: { mode: "follow" } }).messagePopoutDisplay).toBeUndefined();
    expect(parsePrefs({ messagePopoutDisplay: 3 }).messagePopoutDisplay).toBeUndefined();
  });

  const area: Rect = { x: 0, y: 0, width: 2560, height: 1400 };
  const side: Rect = { x: -1280, y: 0, width: 1280, height: 760 };

  it("centred on the picked display at the default size, cascaded by the popouts already open", () => {
    const first = placePopout(area, null, [area, side], area);
    expect(first).toEqual({ x: (2560 - DEFAULT_POPOUT_SIZE.width) / 2, y: (1400 - DEFAULT_POPOUT_SIZE.height) / 2, ...DEFAULT_POPOUT_SIZE });
    expect(placePopout(area, null, [area, side], area, 2)).toEqual({ ...first, x: first.x + 2 * POPOUT_CASCADE, y: first.y + 2 * POPOUT_CASCADE });
  });

  it("上次的位置: the last bounds while on a display; else centred where follow points, at the last size", () => {
    const last = { bounds: { x: -1200, y: 40, width: 500, height: 600 }, maximized: false };
    expect(placePopout(null, last, [area, side], area)).toEqual(last.bounds);
    expect(placePopout(null, last, [area], area)).toEqual({ x: 1030, y: 400, width: 500, height: 600 });
    // Any display: the last size, never below the minimum unless the display is smaller.
    expect(placePopout(side, { bounds: { x: 0, y: 0, width: 100, height: 100 }, maximized: false }, [side], side).width).toBe(MIN_POPOUT_SIZE.width);
  });

  it("window-state.json keeps the last popout's bounds next to the main window's and the desks'", () => {
    const parsed = parseWindowStates({ main: { bounds: { x: 0, y: 0, width: 1200, height: 800 }, maximized: false }, popout: { bounds: { x: 10, y: 20, width: 500, height: 600 }, maximized: false } });
    expect(parsed.popout?.bounds).toEqual({ x: 10, y: 20, width: 500, height: 600 });
    expect(parseWindowStates({ popout: "junk" }).popout ?? null).toBeNull();
  });
});
