// @vitest-environment jsdom
// The screen a conversation was left on (delegation 995aa8, owner 2026-12-10 「只渲染上次那一屏」): what is noted, and
// how many turns switching back opens with.
import { afterEach, describe, expect, it } from "vitest";
import { captureScreen, clearScreens, initialTurnsFor, LAST_SCREENS_MAX, lastScreenOf, rememberScreen } from "../src/renderer/src/lib/lastScreen";

const ids = ["t1", "t2", "t3", "t4", "t5", "t6"];

describe("initialTurnsFor", () => {
  it("at the bottom: the turns that were on screen and one more, within the window", () => {
    expect(initialTurnsFor({ visible: 1, anchorTurnId: "t6", offset: 0, atBottom: true }, ids, 30)).toBe(2);
    expect(initialTurnsFor({ visible: 3, anchorTurnId: "t4", offset: 0, atBottom: true }, ids, 30)).toBe(4);
    expect(initialTurnsFor({ visible: 9, anchorTurnId: "t1", offset: 0, atBottom: true }, ids, 30)).toBe(6);
    expect(initialTurnsFor({ visible: 9, anchorTurnId: "t1", offset: 0, atBottom: true }, ids, 4)).toBe(4);
  });
  it("read higher up: from the first turn on screen down to the newest (new turns since then included)", () => {
    expect(initialTurnsFor({ visible: 2, anchorTurnId: "t3", offset: 40, atBottom: false }, ids, 30)).toBe(4);
    expect(initialTurnsFor({ visible: 2, anchorTurnId: "t3", offset: 40, atBottom: false }, [...ids, "t7"], 30)).toBe(5);
  });
  it("opens as usual without a screen, without turns, or when its turn is gone or past the window", () => {
    expect(initialTurnsFor(null, ids, 30)).toBeNull();
    expect(initialTurnsFor({ visible: 1, anchorTurnId: "t6", offset: 0, atBottom: true }, [], 30)).toBeNull();
    expect(initialTurnsFor({ visible: 1, anchorTurnId: "gone", offset: 0, atBottom: false }, ids, 30)).toBeNull();
    expect(initialTurnsFor({ visible: 1, anchorTurnId: "t1", offset: 0, atBottom: false }, ids, 3)).toBeNull();
  });
});

describe("captureScreen", () => {
  const box = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON() {} });
  const setup = (rows: [string, number, number][], view = box(100, 300)) => {
    const scroller = document.createElement("div");
    const content = document.createElement("div");
    scroller.append(content);
    scroller.getBoundingClientRect = () => view as DOMRect;
    for (const [id, top, height] of rows) {
      const row = document.createElement("div");
      // Timeline rows: "" = a later row of the turn above (only a turn's first row names it).
      row.dataset.tlRow = "";
      if (id) row.dataset.turnId = id;
      row.getBoundingClientRect = () => box(top, height) as DOMRect;
      content.append(row);
    }
    return { scroller, content };
  };
  it("notes the turns reaching into the view and how far the first one's top is above it", () => {
    const { scroller, content } = setup([["t1", -200, 250], ["t2", 50, 120], ["t2", 170, 40], ["t3", 210, 100], ["t4", 310, 200], ["t5", 510, 100]]);
    expect(captureScreen(scroller, content, false)).toEqual({ visible: 3, anchorTurnId: "t2", offset: 50, atBottom: false });
  });
  it("a long turn whose first row is above the view: that turn, offset from its first row", () => {
    const { scroller, content } = setup([["t1", -500, 100], ["", -400, 800], ["t2", 400, 100]]);
    expect(captureScreen(scroller, content, true)).toEqual({ visible: 1, anchorTurnId: "t1", offset: 600, atBottom: true });
  });
  it("nothing on screen, or no view: nothing noted", () => {
    const above = setup([["t1", 0, 50]]);
    expect(captureScreen(above.scroller, above.content, true)).toBeNull();
    const hidden = setup([["t1", 100, 50]], box(0, 0));
    expect(captureScreen(hidden.scroller, hidden.content, true)).toBeNull();
  });
});

describe("the kept screens", () => {
  afterEach(() => clearScreens());
  it("keep the latest per conversation, a bounded number of them", () => {
    for (let i = 0; i <= LAST_SCREENS_MAX; i++) rememberScreen(`h\nc${i}`, { visible: i + 1, anchorTurnId: null, offset: 0, atBottom: true });
    expect(lastScreenOf("h\nc0")).toBeNull();
    expect(lastScreenOf(`h\nc${LAST_SCREENS_MAX}`)?.visible).toBe(LAST_SCREENS_MAX + 1);
    rememberScreen("h\nc1", { visible: 7, anchorTurnId: "x", offset: 3, atBottom: false });
    expect(lastScreenOf("h\nc1")).toEqual({ visible: 7, anchorTurnId: "x", offset: 3, atBottom: false });
  });
});
