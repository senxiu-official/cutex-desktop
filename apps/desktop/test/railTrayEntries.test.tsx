// @vitest-environment jsdom
// 正在播放 when the tray is off (owner 2026-12-16): a `tray.entry` item with `shelfRail` (§29.1, v1.40) is in one place
// only — the tray unless 托盘显示 is 关闭 and a Shelf Rail is on screen; then the bottom of one rail (the focused
// workspace's first). Entries without the flag stay in the tray.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
const Media = () => h("span", { "data-probe": "media" });
const Pet = () => h("span", { "data-probe": "pet" });
const Quiet = () => null;
const slot = vi.hoisted(() => ({ entries: [] as unknown[] }));
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({ ...(await importOriginal<object>()), useSlot: () => slot.entries }));
vi.mock("../src/renderer/src/modules/app", async (importOriginal) => ({ ...(await importOriginal<object>()), startedAppModules: () => ({}) }));

const { RailTrayEntries } = await import("../src/renderer/src/components/side/RailTrayEntries");
const { railSpotWinner, trayEntryPlace, useTrayEntriesAtRail, useRailSpots } = await import("../src/renderer/src/lib/railEntries");
const { setTrayPrefs } = await import("../src/renderer/src/lib/trayPrefs");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
const inRail = (rail: string) => [...host.querySelectorAll(`[data-rail="${rail}"] [data-probe]`)].map((e) => e.getAttribute("data-probe"));
let atRail: boolean | null = null;
function TrayProbe() {
  atRail = useTrayEntriesAtRail();
  return null;
}
const render = (rails: { name: string; rank: number }[]) =>
  act(() => root!.render(h("div", null, h(TrayProbe), ...rails.map((r) => h("nav", { key: r.name, "data-rail": r.name }, h(RailTrayEntries, { rank: r.rank }))))));

beforeEach(() => {
  slot.entries = [
    { moduleId: "browser", item: { id: "browser.media", order: 200, Button: Media, shelfRail: true } },
    { moduleId: "desk-pet", item: { id: "desk-pet.tray", order: 100, Button: Pet } },
  ];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  setTrayPrefs({ mode: "fixed" });
});

describe("where a shelfRail tray entry goes", () => {
  it("pure: the tray unless the tray is off and a rail is on screen; the focused rail mounted first wins", () => {
    expect(trayEntryPlace("fixed", true)).toBe("tray");
    expect(trayEntryPlace("auto", true)).toBe("tray");
    expect(trayEntryPlace("off", false)).toBe("tray");
    expect(trayEntryPlace("off", true)).toBe("rail");
    expect(railSpotWinner([])).toBeNull();
    expect(railSpotWinner([{ id: 3, rank: 1, seq: 3 }, { id: 5, rank: 0, seq: 5 }, { id: 4, rank: 0, seq: 4 }])).toBe(4);
  });

  it.each(["fixed", "auto"] as const)("%s: the rails draw nothing; the tray keeps every entry", (mode) => {
    setTrayPrefs({ mode });
    render([{ name: "a", rank: 0 }]);
    expect(inRail("a")).toEqual([]);
    expect(host.querySelector("[data-shelf-rail-entries]")).toBeNull();
    expect(atRail).toBe(false);
  });

  it("off: one rail only (the focused workspace's), only flagged entries; the tray leaves them out", () => {
    setTrayPrefs({ mode: "off" });
    render([{ name: "peer", rank: 1 }, { name: "left", rank: 0 }, { name: "right", rank: 0 }]);
    expect(inRail("peer")).toEqual([]);
    expect(inRail("left")).toEqual(["media"]);
    expect(inRail("right")).toEqual([]);
    expect(host.querySelectorAll("[data-shelf-rail-entries]")).toHaveLength(1);
    expect(atRail).toBe(true);
    // The focused rail goes: the other workspace's rail takes it.
    render([{ name: "peer", rank: 1 }]);
    expect(inRail("peer")).toEqual(["media"]);
    // No rail on screen: back to the tray (revealed by Ctrl/⌘+J), nothing pops up elsewhere.
    render([]);
    expect(atRail).toBe(false);
    expect(useRailSpots.getState().spots).toEqual([]);
  });

  it("off, the entry shows nothing (nothing plays): the box is empty, so ⋯ keeps the bottom (shelfCard.css :empty)", () => {
    slot.entries = [{ moduleId: "browser", item: { id: "browser.media", order: 200, Button: Quiet, shelfRail: true } }];
    setTrayPrefs({ mode: "off" });
    render([{ name: "a", rank: 0 }]);
    const box = host.querySelector("[data-shelf-rail-entries]")!;
    expect(box.childNodes).toHaveLength(0);
    setTrayPrefs({ mode: "fixed" });
    render([{ name: "a", rank: 0 }]);
    expect(host.querySelector("[data-shelf-rail-entries]")).toBeNull();
  });
});
