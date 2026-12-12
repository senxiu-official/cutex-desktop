// @vitest-environment jsdom
// Route C phase 2: the card's page area for main's native view, and the app-overlay gate (nativeViewport.ts).
import { act, createElement as h, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} };
const native = vi.fn(async (request: { op: string }): Promise<unknown> => request.op === "present" ? { generation: 7 } : request.op === "occlusion" ? true : null);
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { browser: { native: (request: { op: string }) => native(request) } } }));
const { useNativeViewport, visibleClip, nativeAppShortcuts } = await import("../src/renderer/src/modules/browser/nativeViewport");

const rects = new WeakMap<Element, { x: number; y: number; width: number; height: number }>();
const place = (element: Element, x: number, y: number, width: number, height: number) => rects.set(element, { x, y, width, height });
let root: Root, container: HTMLDivElement, original: typeof Element.prototype.getBoundingClientRect;
beforeEach(() => {
  original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = rects.get(this) ?? { x: 0, y: 0, width: 0, height: 0 };
    return { ...r, top: r.y, left: r.x, right: r.x + r.width, bottom: r.y + r.height, toJSON() {} } as DOMRect;
  };
  Object.defineProperty(window, "innerWidth", { value: 1200, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  container = document.createElement("div"); container.id = "root"; document.body.append(container); root = createRoot(container);
  native.mockClear();
});
afterEach(() => { act(() => root.unmount()); container.remove(); Element.prototype.getBoundingClientRect = original; vi.useRealTimers(); });

function Card(props: { active: boolean; onState(state: string): void }) {
  const host = useRef<HTMLDivElement>(null);
  const state = useNativeViewport(host, "local", "tab-1", null, props.active);
  props.onState(state);
  return h("div", { id: "card", style: { overflow: "hidden" } }, h("div", { ref: host, id: "viewport", "data-browser-viewport": "" }));
}
const flushFrames = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); };

describe("native tab page area (route C phase 2)", () => {
  it("cuts the area to clipping ancestors and the window", () => {
    const outer = document.createElement("div"), inner = document.createElement("div");
    outer.style.overflow = "auto"; outer.append(inner); document.body.append(outer);
    place(outer, 0, 100, 500, 200); place(inner, 0, 50, 500, 400);
    expect(visibleClip(inner)).toEqual({ x: 0, y: 100, width: 500, height: 200 });
    place(inner, 1100, 700, 300, 300); place(outer, 0, 0, 2000, 2000);
    expect(visibleClip(inner)).toEqual({ x: 1100, y: 700, width: 100, height: 100 });
    outer.style.display = "none"; expect(visibleClip(inner)).toBeNull();
    outer.remove();
  });
  it("presents, reports its area with the generation main issued and a rising sequence, and parks when it goes", async () => {
    let state = "";
    act(() => root.render(h(Card, { active: true, onState: value => { state = value; } })));
    place(document.getElementById("card")!, 10, 20, 400, 300); place(document.getElementById("viewport")!, 10, 20, 400, 300);
    await flushFrames();
    expect(native).toHaveBeenCalledWith({ op: "present", hostId: "local", tabKey: "tab-1", desk: null });
    const reports = native.mock.calls.map(([request]) => request as { op: string; generation?: number; seq?: number; rect?: unknown; clip?: unknown }).filter(request => request.op === "report");
    expect(reports[0]).toEqual({ op: "report", hostId: "local", tabKey: "tab-1", generation: 7, seq: 1, rect: { x: 10, y: 20, width: 400, height: 300 }, clip: { x: 10, y: 20, width: 400, height: 300 } });
    expect(state).toBe("shown");
    // Unchanged layout: no second report; a scroll that cuts it: a new report, the card says clipped.
    place(document.getElementById("card")!, 10, 20, 400, 200);
    document.dispatchEvent(new Event("scroll"));
    await flushFrames();
    const next = native.mock.calls.map(([request]) => request as { op: string; seq?: number; clip?: unknown }).filter(request => request.op === "report");
    expect(next).toHaveLength(2); expect(next[1]).toMatchObject({ seq: 2, clip: { x: 10, y: 20, width: 400, height: 200 } });
    expect(state).toBe("clipped");
    act(() => root.render(h(Card, { active: false, onState: value => { state = value; } })));
    expect(native).toHaveBeenLastCalledWith({ op: "park", hostId: "local", tabKey: "tab-1", generation: 7, seq: 3 });
    expect(state).toBe("parked");
  });
  it("keeps an app overlay invisible until main has hidden the page; a dialog always counts, a far-away tooltip does not", async () => {
    act(() => root.render(h(Card, { active: true, onState: () => {} })));
    place(document.getElementById("card")!, 10, 20, 400, 300); place(document.getElementById("viewport")!, 10, 20, 400, 300);
    await flushFrames();
    let answer!: (value: unknown) => void;
    native.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const menu = document.createElement("div"); place(menu, 100, 100, 200, 150);
    document.body.append(menu);
    await act(async () => { await Promise.resolve(); });
    expect(native).toHaveBeenLastCalledWith({ op: "occlusion", desk: null, reason: "ov:1", open: true });
    expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(true);
    expect(getComputedStyle(menu).visibility).toBe("hidden");
    await act(async () => { answer(true); await Promise.resolve(); await Promise.resolve(); });
    expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(false);
    // Elsewhere on screen: not an occlusion.
    const tip = document.createElement("div"); place(tip, 900, 700, 100, 40); document.body.append(tip);
    await act(async () => { await Promise.resolve(); });
    expect(native.mock.calls.filter(([request]) => (request as { op: string }).op === "occlusion")).toHaveLength(1);
    // A dialog inside the app, wherever it is: the whole window.
    const dialog = document.createElement("div"); dialog.setAttribute("role", "dialog"); place(dialog, 900, 700, 10, 10);
    container.append(dialog);
    await act(async () => { await Promise.resolve(); });
    expect(native).toHaveBeenLastCalledWith({ op: "occlusion", desk: null, reason: "ov:2", open: true });
    // Closing: removed nodes end their reason (checked before the next paint).
    menu.remove(); dialog.remove();
    await flushFrames();
    const closes = native.mock.calls.map(([request]) => request as { op: string; open?: boolean; reason?: string }).filter(request => request.op === "occlusion" && request.open === false);
    expect(closes.map(request => request.reason).sort()).toEqual(["ov:1", "ov:2"]);
    tip.remove();
  });
  it("passes only app shortcuts with a modifier (never bare typing keys)", () => {
    const combos = nativeAppShortcuts();
    expect(combos).toContain("Mod+KeyK");
    expect(combos.every(combo => /(Mod|Ctrl|Meta|Alt)\+/.test(combo))).toBe(true);
    expect(combos).not.toContain("Slash");
  });
  const occlusions = () => native.mock.calls.map(([request]) => request as { op: string; open?: boolean; reason?: string }).filter(request => request.op === "occlusion");
  const mountShown = async () => {
    act(() => root.render(h(Card, { active: true, onState: () => {} })));
    place(document.getElementById("card")!, 10, 20, 400, 300); place(document.getElementById("viewport")!, 10, 20, 400, 300);
    await flushFrames();
  };
  it("counts an inline dropdown marked data-native-occludes over the page (address suggestions), not other in-flow content", async () => {
    await mountShown();
    // In-flow app content inside the root over the page area, unmarked: never an occlusion.
    const status = document.createElement("div"); place(status, 20, 30, 100, 20);
    document.getElementById("card")!.append(status);
    await flushFrames();
    expect(occlusions()).toHaveLength(0);
    // The suggestions listbox drops from the address bar over the page.
    const list = document.createElement("div"); list.setAttribute("role", "listbox"); list.setAttribute("data-native-occludes", ""); place(list, 10, 10, 400, 120);
    document.getElementById("card")!.prepend(list);
    await act(async () => { await Promise.resolve(); });
    expect(occlusions()).toEqual([{ op: "occlusion", desk: null, reason: "ov:1", open: true }]);
    await flushFrames();
    expect(list.hasAttribute("data-native-occlusion-pending")).toBe(false);
    list.remove(); status.remove();
    await flushFrames();
    expect(occlusions().at(-1)).toEqual({ op: "occlusion", desk: null, reason: "ov:1", open: false });
    // The real dropdowns of the browser card carry the marker.
    const dir = join(dirname(fileURLToPath(import.meta.url)), "../src/renderer/src/modules/browser");
    expect(readFileSync(join(dir, "AddressExtras.tsx"), "utf8")).toMatch(/role="listbox" data-browser-suggestions="" data-native-occludes=""/);
    expect(readFileSync(join(dir, "PasswordParts.tsx"), "utf8")).toMatch(/data-browser-fill-offer={offer.offerId} data-native-occludes=""/);
  });
  it("never draws an overlay without main's true: no answer in time or a refusal keeps it hidden and asks again", async () => {
    await mountShown();
    const answers: Array<(value: unknown) => void> = [];
    native.mockImplementation(async (request: { op: string }) => request.op === "occlusion" ? new Promise(resolve => answers.push(resolve)) : request.op === "present" ? { generation: 7 } : null);
    try {
      const menu = document.createElement("div"); place(menu, 100, 100, 200, 150); document.body.append(menu);
      await act(async () => { await Promise.resolve(); });
      expect(answers).toHaveLength(1);
      // Main does not answer within a second: still hidden, asked again.
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
      expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(true);
      expect(answers).toHaveLength(2);
      // Main refuses (its 65th reason in that window): still hidden, asked again shortly.
      await act(async () => { answers[1]!(false); await new Promise(resolve => setTimeout(resolve, 300)); });
      expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(true);
      expect(answers).toHaveLength(3);
      expect(occlusions().every(request => request.reason === "ov:1" && request.open === true)).toBe(true);
      // Main hid the pages: drawn.
      await act(async () => { answers[2]!(true); await Promise.resolve(); await Promise.resolve(); });
      expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(false);
      // A late answer to an earlier ask changes nothing; no more asks.
      await act(async () => { answers[0]!(false); await new Promise(resolve => setTimeout(resolve, 300)); });
      expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(false);
      expect(answers).toHaveLength(3);
      menu.remove(); await flushFrames();
    } finally { native.mockImplementation(async (request: { op: string }) => request.op === "present" ? { generation: 7 } : request.op === "occlusion" ? true : null); }
  });
  it("re-checks an overlay that is positioned after it appears (style change) or that the page moves under", async () => {
    await mountShown();
    // A picker's first pass: inserted far from the page, then placed over it.
    const picker = document.createElement("div"); place(picker, 900, 700, 120, 80); document.body.append(picker);
    await flushFrames();
    expect(occlusions()).toHaveLength(0);
    place(picker, 50, 60, 120, 80); picker.style.top = "60px";
    await flushFrames();
    expect(occlusions()).toEqual([{ op: "occlusion", desk: null, reason: "ov:1", open: true }]);
    expect(picker.hasAttribute("data-native-occlusion-pending")).toBe(false);
    // A tooltip elsewhere; then the page moves under it (a card report re-checks).
    const tip = document.createElement("div"); place(tip, 600, 500, 80, 30); document.body.append(tip);
    await flushFrames();
    expect(occlusions()).toHaveLength(1);
    place(document.getElementById("card")!, 400, 400, 400, 300); place(document.getElementById("viewport")!, 400, 400, 400, 300);
    document.dispatchEvent(new Event("scroll"));
    await flushFrames();
    expect(occlusions().at(-1)).toEqual({ op: "occlusion", desk: null, reason: "ov:2", open: true });
    picker.remove(); tip.remove(); await flushFrames();
  });
  it("measures a portal wrapper with no size of its own by its positioned content", async () => {
    await mountShown();
    const wrapper = document.createElement("div"), content = document.createElement("div");
    wrapper.append(content); place(content, 60, 80, 150, 100);
    document.body.append(wrapper);
    await act(async () => { await Promise.resolve(); });
    expect(occlusions()).toEqual([{ op: "occlusion", desk: null, reason: "ov:1", open: true }]);
    // The content goes, the wrapper stays: the reason ends.
    content.remove(); await flushFrames();
    expect(occlusions().at(-1)).toEqual({ op: "occlusion", desk: null, reason: "ov:1", open: false });
    wrapper.remove();
  });
  it("answers main's hold probe one frame later, so a held press is dropped under a new overlay or replayed (VM 2026-12-08)", async () => {
    let probes = 0;
    native.mockImplementation(async (request: { op: string }) => {
      if (request.op === "hold-wait") return probes++ === 0 ? { nonce: 5 } : new Promise(() => {});
      return request.op === "present" ? { generation: 7 } : request.op === "occlusion" ? true : null;
    });
    try {
      await mountShown();
      const calls = () => native.mock.calls.map(([request]) => request as { op: string; nonce?: number });
      expect(calls().filter(request => request.op === "hold-wait")).toEqual([{ op: "hold-wait", desk: null }, { op: "hold-wait", desk: null }]);
      expect(calls().filter(request => request.op === "settled")).toEqual([{ op: "settled", desk: null, nonce: 5 }]);
      // The answer follows the probe (after a frame), then the loop asks again.
      const order = calls().map(request => request.op);
      expect(order.indexOf("settled")).toBeGreaterThan(order.indexOf("hold-wait"));
    } finally { native.mockImplementation(async (request: { op: string }) => request.op === "present" ? { generation: 7 } : request.op === "occlusion" ? true : null); }
  });
});
