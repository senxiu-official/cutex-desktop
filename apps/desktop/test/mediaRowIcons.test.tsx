// @vitest-environment jsdom
// 正在播放 rows (owner 2026-12-16): each tab's controls are icon buttons — their words are the tip (data-tip, shown on
// hover and keyboard focus) and the accessible name, no visible text, so a long English label no longer squeezes the
// title away. 后台播放 is a toggle (aria-pressed). The tray and the Shelf Rail draw this same row.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ setMuted: vi.fn(async () => {}), pauseMedia: vi.fn(async () => {}), setBgplay: vi.fn(), stop: vi.fn(), applies: true }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { browser: { forHost: () => ({ setMuted: fx.setMuted, pauseMedia: fx.pauseMedia }) }, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/modules/browser/identities", () => ({ useIdentity: () => undefined, identityColor: () => null }));
vi.mock("../src/renderer/src/modules/browser/bgplay", () => ({ bgplayApplies: () => fx.applies, setBgplay: fx.setBgplay, trayTabs: () => [], useBgplay: Object.assign(() => null, { getState: () => ({ on: new Set() }), subscribe: () => () => {} }) }));
vi.mock("../src/renderer/src/modules/browser/media", () => ({ mediaTabPlace: () => null, requestMediaStop: fx.stop }));
vi.mock("../src/renderer/src/modules/browser/browserCache", () => ({ browserCache: { get: () => null, all: () => [], subscribe: () => () => {} } }));

const { MediaRow } = await import("../src/renderer/src/modules/browser/MediaTrayButton");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  fx.applies = true; fx.setMuted.mockClear(); fx.setBgplay.mockClear(); fx.stop.mockClear();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const tab = (over: { muted?: boolean; playing?: boolean; ticked?: boolean } = {}) => ({
  hostId: "local", tabKey: "t1", title: "A very long English title that should stay readable", url: "https://example.org/",
  media: { playing: over.playing ?? true, audible: over.playing ?? true, muted: over.muted ?? false }, ticked: over.ticked ?? false,
}) as never;
const draw = (t: never) => act(() => root.render(h(MediaRow, { tab: t, agentName: null, close: () => {} })));
const controls = () => [...host.querySelectorAll("button")].map((b) => ({ name: b.getAttribute("aria-label"), tip: b.getAttribute("data-tip"), text: b.textContent, pressed: b.getAttribute("aria-pressed") }));

describe("正在播放 row controls", () => {
  it("playing: 后台播放 · 静音 · 停止 · 前往 as icons; the words are the tip and the accessible name", async () => {
    await draw(tab());
    expect(controls()).toEqual([
      { name: "browser.bgplay.label", tip: "browser.bgplay.label\nbrowser.bgplay.tip", text: "", pressed: "false" },
      { name: "browser.media.mute", tip: "browser.media.mute", text: "", pressed: null },
      { name: "browser.media.stop", tip: "browser.media.stop", text: "", pressed: null },
      { name: "browser.media.go", tip: "browser.media.go", text: "", pressed: null },
    ]);
    // No label text and no native title (the one tooltip is data-tip; lib/tips shows it on keyboard focus too).
    expect(host.querySelector("button[title], label, input")).toBeNull();
    expect([...host.querySelectorAll("button svg")]).toHaveLength(4);
  });

  it("后台播放 toggles; 取消静音 when muted; a paused tab with 后台播放 on offers remove, not 静音 / 停止", async () => {
    await draw(tab({ muted: true }));
    expect(host.querySelector("[data-browser-media-mute]")?.getAttribute("aria-label")).toBe("browser.media.unmute");
    await act(async () => (host.querySelector("[data-browser-media-mute]") as HTMLButtonElement).click());
    expect(fx.setMuted).toHaveBeenCalledWith("t1", false);
    await act(async () => (host.querySelector("[data-browser-bgplay]") as HTMLButtonElement).click());
    expect(fx.setBgplay).toHaveBeenCalledWith("local", "t1", true);

    await draw(tab({ playing: false, ticked: true }));
    expect(controls().map((c) => c.name)).toEqual(["browser.bgplay.label", "browser.media.go", "browser.bgplay.remove"]);
    expect(host.querySelector("[data-browser-bgplay]")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("an agent-pool or service tab has no 后台播放 toggle", async () => {
    fx.applies = false;
    await draw(tab());
    expect(host.querySelector("[data-browser-bgplay]")).toBeNull();
    expect(controls().map((c) => c.name)).toEqual(["browser.media.mute", "browser.media.stop", "browser.media.go"]);
  });
});
