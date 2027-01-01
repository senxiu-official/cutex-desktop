// @vitest-environment jsdom
// 托盘显示 (owner 2026-12-14): while the tray is not fixed, the sidebar's foot carries 需要你 (always, dim at 0) and
// 后台操作 (only while something runs or failed) before ⚙ 设置 — one entry each; the fixed tray has them otherwise.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({ ...(await importOriginal<object>()), useSlot: () => [] }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
const needs = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock("../src/renderer/src/lib/needsYouView", async (importOriginal) => ({ ...(await importOriginal<object>()), useNeedsYouView: () => ({ items: needs.items, elsewhere: [], scope: null, localOnly: true }) }));

const { SidebarFootTray } = await import("../src/renderer/src/components/Sidebar");
const { setTrayPrefs } = await import("../src/renderer/src/lib/trayPrefs");
const { useBackgroundOperations } = await import("../src/renderer/src/lib/backgroundOperations");
const { noteWindowBox } = await import("../src/renderer/src/lib/portrait");
const { MAIN_WINDOW } = await import("../src/renderer/src/lib/windowScope");
const { parseTrayPrefs, shownTrayMode, TRAY_MODES } = await import("../src/renderer/src/lib/trayPrefs");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const render = () => act(() => root!.render(h(SidebarFootTray)));

beforeEach(() => {
  needs.items = [];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

describe("the sidebar foot while the tray is not fixed", () => {
  it("fixed: nothing here (the tray has them)", () => {
    setTrayPrefs({ mode: "fixed" });
    render();
    expect(q("[data-sidebar-foot]")).toBeNull();
  });

  it.each(["off", "auto"] as const)("%s: the 需要你 bell, dim at 0, with the count when something waits", (mode) => {
    setTrayPrefs({ mode });
    render();
    const bell = q('[data-sidebar-foot-item="needs-you"]')!;
    expect(bell.hasAttribute("data-empty")).toBe(true);
    // Not a tray item: the tray's arrow keys and its 需要你 anchor stay the tray's own.
    expect(bell.hasAttribute("data-tray-item")).toBe(false);
    expect(bell.hasAttribute("data-tray-needs")).toBe(false);
    expect(q('[data-sidebar-foot-item="operations"]')).toBeNull();
    needs.items = [{}, {}];
    render();
    expect(q('[data-sidebar-foot-item="needs-you"]')!.hasAttribute("data-empty")).toBe(false);
    expect(q('[data-sidebar-foot-item="needs-you"] [data-count-badge]')!.textContent).toBe("2");
  });

  it("后台操作 shows while one runs", () => {
    setTrayPrefs({ mode: "off" });
    const before = useBackgroundOperations.getState();
    act(() =>
      useBackgroundOperations.setState({
        operations: [{ id: "op1", hostId: "local", titleKey: "operations.title", startedAt: 0, deadline: Date.now() + 60_000, unreadFailure: false, items: [{ key: "a", name: "a", state: "running" }] }],
      } as never),
    );
    render();
    expect(q('[data-sidebar-foot-item="operations"]')).not.toBeNull();
    act(() => useBackgroundOperations.setState(before, true));
  });

  // 仅竖屏显示 (owner 2026-12-15): fixed in a portrait window (the sidebar's own rule, lib/portrait), off otherwise.
  it("仅竖屏显示: the window's orientation decides, live as it is resized across the threshold", () => {
    setTrayPrefs({ mode: "portrait" });
    act(() => void noteWindowBox(MAIN_WINDOW, { width: 1920, height: 1080 }));
    render();
    expect(q("[data-sidebar-foot]")).not.toBeNull();
    // Dragged onto a portrait monitor: the tray is fixed there, so the foot gives its entries back.
    act(() => void noteWindowBox(MAIN_WINDOW, { width: 1080, height: 1920 }));
    expect(q("[data-sidebar-foot]")).toBeNull();
    act(() => void noteWindowBox(MAIN_WINDOW, { width: 1920, height: 1080 }));
    expect(q("[data-sidebar-foot]")).not.toBeNull();
  });
});

describe("托盘显示's choices", () => {
  it("仅竖屏显示 resolves to fixed / off; the other modes are drawn as set", () => {
    expect(TRAY_MODES).toEqual(["fixed", "auto", "portrait", "off"]);
    expect([shownTrayMode("portrait", true), shownTrayMode("portrait", false)]).toEqual(["fixed", "off"]);
    for (const m of ["fixed", "auto", "off"] as const) expect([shownTrayMode(m, true), shownTrayMode(m, false)]).toEqual([m, m]);
  });
  it("stored values read back unchanged (portrait kept; older 托盘常驻 still migrates)", () => {
    expect(parseTrayPrefs({ mode: "portrait" }).mode).toBe("portrait");
    expect(parseTrayPrefs({ mode: "portrait" }).persistent).toBe(false);
    for (const m of ["fixed", "auto", "off"] as const) expect(parseTrayPrefs({ mode: m }).mode).toBe(m);
    expect(parseTrayPrefs({ persistent: true }).mode).toBe("fixed");
    expect(parseTrayPrefs({ persistent: false }).mode).toBe("auto");
  });
});
