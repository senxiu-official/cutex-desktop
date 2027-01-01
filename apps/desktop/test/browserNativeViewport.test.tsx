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
const { useNativeViewport, useNativeOccluded, useNativeCover, closeNativeCover, CLOSE_GRACE_MS, useNativeOverlayFrame, visibleClip, nativeAppShortcuts } = await import("../src/renderer/src/modules/browser/nativeViewport");

const rects = new WeakMap<Element, { x: number; y: number; width: number; height: number }>();
/** Lays an element out at this box. It paints a background unless `paint` is false (only painted overlays hide a page). */
const place = (element: Element, x: number, y: number, width: number, height: number, paint = true) => {
  rects.set(element, { x, y, width, height });
  if (paint && element instanceof HTMLElement && !element.style.backgroundColor) element.style.backgroundColor = "white";
};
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

function Card(props: { active: boolean; onState(state: string): void; pageGeneration?: number; suffix?: string; onCover?(cover: ReturnType<typeof useNativeCover>): void }) {
  const host = useRef<HTMLDivElement>(null);
  const suffix = props.suffix ?? "";
  const state = useNativeViewport(host, "local", `tab-1${suffix}`, null, props.active);
  const occluded = useNativeOccluded(host);
  const cover = useNativeCover(host);
  if (props.onCover) props.onCover(cover);
  // As BrowserBody: covered, the frozen frame is asked for at once.
  const frame = useNativeOverlayFrame(host, "local", `tab-1${suffix}`, null, props.active, `guest-1${suffix}`, props.pageGeneration, occluded);
  props.onState(state);
  return h("div", { id: `card${suffix}`, style: { overflow: "hidden" } }, h("div", {
    ref: host, id: `viewport${suffix}`, "data-browser-viewport": "", "data-frozen": frame, "data-occluded": occluded,
  }));
}
const flushFrames = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); };

describe("native tab page area (route C phase 2)", () => {
  it("samples the page once per idle poll and still notices an ancestor moving without a resize", async () => {
    vi.useFakeTimers();
    await act(async () => root.render(h(Card, { active: true, onState: () => {} })));
    const card = document.getElementById("card")!, viewport = document.getElementById("viewport")!;
    place(card, 10, 20, 400, 300);
    place(viewport, 10, 20, 400, 300);
    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    await advance(100);
    const measure = vi.spyOn(viewport, "getBoundingClientRect");
    const reports = () => native.mock.calls.filter(([r]) => r.op === "report");
    await advance(200);
    expect(measure).toHaveBeenCalledTimes(1);
    expect(reports()).toHaveLength(1);
    place(card, 500, 20, 400, 300);
    await advance(200);
    expect(reports().at(-1)?.[0]).toMatchObject({ seq: 2, clip: null });
    place(card, 50, 20, 400, 300);
    await advance(200);
    expect(reports().at(-1)?.[0]).toMatchObject({ seq: 3, clip: { x: 50, y: 20, width: 360, height: 300 } });
    act(() => root.render(h(Card, { active: false, onState: () => {} })));
    measure.mockClear();
    await advance(400);
    expect(measure).not.toHaveBeenCalled();
    measure.mockRestore();
  });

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
    // Unchanged layout sends no report. A scroll changes the clip while the page stays shown.
    place(document.getElementById("card")!, 10, 20, 400, 200);
    document.dispatchEvent(new Event("scroll"));
    await flushFrames();
    const next = native.mock.calls.map(([request]) => request as { op: string; seq?: number; clip?: unknown }).filter(request => request.op === "report");
    expect(next).toHaveLength(2); expect(next[1]).toMatchObject({ seq: 2, clip: { x: 10, y: 20, width: 400, height: 200 } });
    expect(state).toBe("shown");
    act(() => root.render(h(Card, { active: false, onState: value => { state = value; } })));
    expect(native).toHaveBeenLastCalledWith({ op: "park", hostId: "local", tabKey: "tab-1", generation: 7, seq: 3 });
    expect(state).toBe("parked");
  });
  it("gates overlapping menus and dialogs while leaving overlays elsewhere visible", async () => {
    act(() => root.render(h(Card, { active: true, onState: () => {} })));
    place(document.getElementById("card")!, 10, 20, 400, 300); place(document.getElementById("viewport")!, 10, 20, 400, 300);
    await flushFrames();
    let answer!: (value: unknown) => void;
    native.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const menu = document.createElement("div"); place(menu, 100, 100, 200, 150);
    document.body.append(menu);
    await act(async () => { await Promise.resolve(); });
    expect(native).toHaveBeenLastCalledWith({ op: "occlusion", desk: null, reason: "ov:1", open: true, rects: [{ x: 100, y: 100, width: 200, height: 150 }] });
    expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(true);
    expect(getComputedStyle(menu).opacity).toBe("0");
    await act(async () => { answer(true); await Promise.resolve(); await Promise.resolve(); });
    expect(menu.hasAttribute("data-native-occlusion-pending")).toBe(false);
    // Elsewhere on screen: not an occlusion.
    const tip = document.createElement("div"); place(tip, 900, 700, 100, 40); document.body.append(tip);
    await act(async () => { await Promise.resolve(); });
    expect(native.mock.calls.filter(([request]) => (request as { op: string }).op === "occlusion")).toHaveLength(1);
    // A dialog inside the app can sit outside the page until it is moved.
    const dialog = document.createElement("div"); dialog.setAttribute("role", "dialog"); place(dialog, 900, 700, 10, 10);
    container.append(dialog);
    await act(async () => { await Promise.resolve(); });
    expect(native.mock.calls.filter(([request]) => request.op === "occlusion")).toHaveLength(1);
    place(dialog, 90, 80, 20, 20);
    dialog.style.left = "90px";
    await flushFrames();
    expect(native).toHaveBeenLastCalledWith({ op: "occlusion", desk: null, reason: "ov:2", open: true, rects: [{ x: 90, y: 80, width: 20, height: 20 }] });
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
  it("moves an existing overlay between cards without occluding a clipped-away area", async () => {
    const props = { active: true, onState: () => {} };
    act(() => root.render([h(Card, { ...props, key: "first" }), h(Card, { ...props, key: "second", suffix: "-second" })]));
    const first = document.getElementById("viewport")!, second = document.getElementById("viewport-second")!;
    place(document.getElementById("card")!, 0, 0, 300, 300);
    place(first, 0, 0, 300, 300);
    place(document.getElementById("card-second")!, 400, 0, 400, 300);
    place(second, 200, 0, 600, 300);
    await flushFrames();
    const menu = document.createElement("div");
    place(menu, 220, 30, 45, 30);
    document.body.append(menu);
    await flushFrames();
    expect(first.dataset.occluded).toBe("true"); expect(second.dataset.occluded).toBe("false");
    place(menu, 430, 30, 45, 30); menu.style.left = "430px";
    await flushFrames();
    expect(first.dataset.occluded).toBe("false"); expect(second.dataset.occluded).toBe("true");
    expect(occlusions()).toEqual([
      { op: "occlusion", desk: null, reason: "ov:1", open: true, rects: [{ x: 220, y: 30, width: 45, height: 30 }] },
      { op: "occlusion", desk: null, reason: "ov:1", open: true, rects: [{ x: 430, y: 30, width: 45, height: 30 }] },
    ]);
    menu.remove();
    await flushFrames();
    expect(second.dataset.occluded).toBe("false");
  });
  it("keeps the search focused through initial gating and shrinking an overlay over the same card", async () => {
    await mountShown();
    let acknowledge!: (value: unknown) => void;
    const delay = () => native.mockImplementationOnce(() => new Promise(resolve => { acknowledge = resolve; }));
    delay();
    const picker = document.createElement("div");
    const search = picker.appendChild(document.createElement("input"));
    place(picker, 35, 70, 170, 150);
    document.body.append(picker);
    search.focus();
    await act(async () => { await Promise.resolve(); });
    expect(getComputedStyle(picker).opacity).toBe("0");
    expect(getComputedStyle(picker).visibility).toBe("visible");
    expect(document.activeElement).toBe(search);
    await act(async () => { acknowledge(true); });
    delay();
    search.value = "ab";
    place(picker, 35, 70, 170, 85);
    picker.style.height = "85px";
    await flushFrames();
    expect(occlusions().at(-1)).toMatchObject({ open: true, rects: [{ x: 35, y: 70, width: 170, height: 85 }] });
    expect(picker.hasAttribute("data-native-occlusion-pending")).toBe(false);
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe("ab");
    await act(async () => { acknowledge(true); });
    picker.remove();
    await flushFrames();
  });
  it("prepares a decoded backing frame before occlusion and rejects it after navigation", async () => {
    await mountShown();
    const render = (pageGeneration: number) => act(() => root.render(h(Card, { active: true, onState: () => {}, pageGeneration })));
    render(5);
    const image = "data:image/jpeg;base64,AA==";
    native.mockImplementation(async ({ op }) => op === "overlay-frame" ? { guestId: "guest-1", pageGeneration: 5, image } : op === "occlusion" ? true : null);
    const originalDecode = Image.prototype.decode;
    Image.prototype.decode = vi.fn(async () => {});
    const scrim = document.createElement("div");
    scrim.setAttribute("data-dialog-scrim", "");
    place(scrim, 0, 0, 1200, 800);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    place(dialog, 900, 700, 100, 40);
    scrim.append(dialog);
    const viewport = document.getElementById("viewport")!;
    try {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 260)); });
      expect(viewport.dataset.frozen).toBe(image);
      expect(viewport.dataset.occluded).toBe("false");
      container.append(scrim);
      await flushFrames();
      expect(viewport.dataset.frozen).toBe(image);
      expect(viewport.dataset.occluded).toBe("true");
      render(6);
      expect(viewport.dataset.frozen).toBeUndefined();
      scrim.remove();
      await flushFrames();
      expect(viewport.dataset.occluded).toBe("false");
    } finally {
      scrim.remove();
      Image.prototype.decode = originalDecode;
      native.mockImplementation(async ({ op }) => op === "present" ? { generation: 7 } : op === "occlusion" ? true : null);
    }
  });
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
    expect(occlusions()).toEqual([{ op: "occlusion", desk: null, reason: "ov:1", open: true, rects: [{ x: 10, y: 10, width: 400, height: 120 }] }]);
    await flushFrames();
    expect(list.hasAttribute("data-native-occlusion-pending")).toBe(false);
    list.remove(); status.remove();
    await flushFrames();
    expect(occlusions().at(-1)).toMatchObject({ op: "occlusion", desk: null, reason: "ov:1", open: false, restore: true });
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
  it("keeps the page live while a native layer opens, then gates the DOM fallback if the layer fails", async () => {
    await mountShown();
    const menu = document.createElement("div");
    menu.setAttribute("data-native-layer-pending", "");
    menu.setAttribute("data-native-occludes", "");
    place(menu, 100, 100, 200, 150);
    try {
      container.append(menu);
      await flushFrames();
      expect(occlusions()).toHaveLength(0);
      expect(getComputedStyle(menu).opacity).toBe("0");
      menu.removeAttribute("data-native-layer-pending");
      await flushFrames();
      expect(occlusions()).toEqual([{ op: "occlusion", desk: null, reason: "ov:1", open: true, rects: [{ x: 100, y: 100, width: 200, height: 150 }] }]);
    } finally {
      menu.remove();
    }
  });
  it("never gates a toolbar tooltip over the page and leaves a newly focused app control alone", async () => {
    await mountShown();
    const tooltip = document.createElement("div");
    tooltip.setAttribute("role", "tooltip");
    place(tooltip, 40, 80, 120, 24);
    document.body.append(tooltip);
    const menu = document.createElement("div");
    place(menu, 100, 100, 200, 150);
    const field = document.createElement("input");
    try {
      await flushFrames();
      expect(occlusions()).toHaveLength(0);
      document.body.append(menu);
      await flushFrames();
      container.append(field);
      field.focus();
      menu.remove();
      await flushFrames();
      expect(occlusions().at(-1)).toEqual({ op: "occlusion", desk: null, reason: "ov:1", open: false });
    } finally {
      tooltip.remove(); menu.remove(); field.remove();
    }
  });
  it("re-checks an overlay that is positioned after it appears (style change) or that the page moves under", async () => {
    await mountShown();
    // A picker's first pass: inserted far from the page, then placed over it.
    const picker = document.createElement("div"); place(picker, 900, 700, 120, 80); document.body.append(picker);
    await flushFrames();
    expect(occlusions()).toHaveLength(0);
    place(picker, 50, 60, 120, 80); picker.style.top = "60px";
    await flushFrames();
    expect(occlusions()).toEqual([{ op: "occlusion", desk: null, reason: "ov:1", open: true, rects: [{ x: 50, y: 60, width: 120, height: 80 }] }]);
    expect(picker.hasAttribute("data-native-occlusion-pending")).toBe(false);
    // A tooltip elsewhere; then the page moves under it (a card report re-checks).
    const tip = document.createElement("div"); place(tip, 600, 500, 80, 30); document.body.append(tip);
    await flushFrames();
    expect(occlusions()).toHaveLength(1);
    place(document.getElementById("card")!, 400, 400, 400, 300); place(document.getElementById("viewport")!, 400, 400, 400, 300);
    document.dispatchEvent(new Event("scroll"));
    await flushFrames();
    expect(occlusions().slice(-2)).toEqual([
      { op: "occlusion", desk: null, reason: "ov:2", open: true, rects: [{ x: 600, y: 500, width: 80, height: 30 }] },
      { op: "occlusion", desk: null, reason: "ov:1", open: false },
    ]);
    picker.remove(); tip.remove(); await flushFrames();
  });
  it("measures a portal wrapper with no size of its own by its positioned content", async () => {
    await mountShown();
    const wrapper = document.createElement("div"), content = document.createElement("div");
    wrapper.append(content); place(content, 60, 80, 150, 100);
    document.body.append(wrapper);
    await act(async () => { await Promise.resolve(); });
    expect(occlusions()).toEqual([{ op: "occlusion", desk: null, reason: "ov:1", open: true, rects: [{ x: 60, y: 80, width: 150, height: 100 }] }]);
    // The content goes, the wrapper stays: the reason ends.
    content.remove(); await flushFrames();
    expect(occlusions().at(-1)).toMatchObject({ op: "occlusion", desk: null, reason: "ov:1", open: false, restore: true });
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

// 2026-12-28 (owner: a blank page under 「关闭浮层后继续浏览」 with nothing on screen): only an overlay the owner can see hides
// a page, a registration never outlives its overlay, and the card says what covers the page and can close it.
describe("app overlays never leave a native page hidden behind nothing", () => {
  const occlusions = () => native.mock.calls.map(([request]) => request as { op: string; open?: boolean; reason?: string; rects?: unknown }).filter(request => request.op === "occlusion");
  const opened = () => occlusions().filter(request => request.open);
  let cover: ReturnType<typeof useNativeCover> = null;
  const mountShown = async (pageGeneration?: number) => {
    act(() => root.render(h(Card, { active: true, onState: () => {}, pageGeneration, onCover: value => { cover = value; } })));
    place(document.getElementById("card")!, 10, 20, 400, 300); place(document.getElementById("viewport")!, 10, 20, 400, 300);
    await flushFrames();
  };
  const portal = (role: string | null, x = 50, y = 60, width = 200, height = 120) => {
    const node = document.createElement("div");
    if (role) node.setAttribute("role", role);
    place(node, x, y, width, height); document.body.append(node);
    return node;
  };
  const viewport = () => document.getElementById("viewport")!;
  const sweep = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 650)); });

  it("an overlay that is not painted never hides the page: hidden, transparent, screen-reader-only, or a transparent row", async () => {
    await mountShown();
    const hidden = portal("menu"); hidden.style.visibility = "hidden";
    const clear = portal("dialog"); clear.style.opacity = "0";
    const srOnly = portal("group", 30, 40, 1, 1); srOnly.style.overflow = "hidden";
    // A full-width toast row that paints nothing itself; its card sits outside the page.
    const row = document.createElement("div"); row.setAttribute("role", "status"); place(row, 0, 100, 1200, 60, false);
    const toast = document.createElement("div"); toast.textContent = "Saved"; place(toast, 600, 110, 200, 40); row.append(toast);
    document.body.append(row);
    await flushFrames();
    expect(opened()).toEqual([]);
    expect(viewport().dataset.occluded).toBe("false");
    // The toast moves over the page: only its own box counts.
    place(toast, 100, 110, 200, 40); toast.style.backgroundColor = "black";
    await flushFrames();
    expect(opened()).toEqual([expect.objectContaining({ open: true, rects: [{ x: 100, y: 110, width: 200, height: 40 }] })]);
    for (const node of [hidden, clear, srOnly, row]) node.remove();
    await flushFrames();
  });
  it("the app's overlay-scrollbar layer is never an overlay: present before the card, or showing a thumb over the page", async () => {
    // As main.tsx installs it before React mounts: a transparent full-window fixed layer straight under <body>.
    const layer = document.createElement("div"); layer.setAttribute("data-overlay-scrollbars", ""); layer.setAttribute("aria-hidden", "true");
    place(layer, 0, 0, 1200, 800, false); document.body.append(layer);
    try {
      await mountShown();
      expect(opened()).toEqual([]);
      const clip = document.createElement("div"), thumb = document.createElement("div");
      place(clip, 380, 40, 12, 200, false); place(thumb, 382, 60, 8, 80); clip.append(thumb); layer.append(clip);
      await flushFrames(); await sweep();
      expect(opened()).toEqual([]);
      expect(viewport().dataset.occluded).toBe("false");
      // The layer this exempts is the one the scrollbar manager draws.
      const manager = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/renderer/src/lib/overlayScrollbarManager.ts"), "utf8");
      expect(manager).toMatch(/const LAYER_ATTR = "data-overlay-scrollbars";/);
      expect(manager).toMatch(/doc\.body\.appendChild\(layer\)/);
    } finally { layer.remove(); }
  });
  it("closing an overlay always restores the page", async () => {
    await mountShown();
    const menu = portal("menu");
    await flushFrames();
    expect(viewport().dataset.occluded).toBe("true");
    expect(cover?.kind).toBe("menu");
    menu.remove();
    await flushFrames();
    expect(occlusions().at(-1)).toMatchObject({ open: false });
    expect(viewport().dataset.occluded).toBe("false");
    expect(cover).toBeNull();
  });
  it("a registration whose overlay went away without any event the observer sees is dropped by the sweep", async () => {
    await mountShown();
    const dialog = portal("dialog");
    await flushFrames();
    expect(viewport().dataset.occluded).toBe("true");
    // Its box collapses (an animation ending, a parent's layout) with no DOM mutation at all.
    place(dialog, 0, 0, 0, 0);
    await sweep();
    expect(occlusions().at(-1)).toMatchObject({ open: false });
    expect(viewport().dataset.occluded).toBe("false");
    // Shown again the same way: counted again.
    place(dialog, 50, 60, 200, 120);
    await sweep();
    expect(viewport().dataset.occluded).toBe("true");
    dialog.remove(); await flushFrames();
  });
  it("a modal dialog that ignores Escape stays counted after 「关闭它」: its button takes the focus into it (review P2)", async () => {
    await mountShown();
    const dialog = portal("dialog"); dialog.setAttribute("aria-modal", "true");
    const ok = document.createElement("button"); ok.textContent = "OK"; place(ok, 60, 70, 40, 20); dialog.append(ok);
    let escapes = 0, outside = 0;
    dialog.addEventListener("keydown", event => { if ((event as KeyboardEvent).key === "Escape") escapes++; });
    document.addEventListener("pointerdown", () => { outside++; }, { once: true });
    await flushFrames();
    expect(cover?.kind).toBe("dialog");
    (document.activeElement as HTMLElement | null)?.blur();
    act(() => closeNativeCover(cover!));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, CLOSE_GRACE_MS + 50)); });
    await sweep();
    expect(viewport().dataset.occluded).toBe("true");
    expect(cover?.kind).toBe("dialog");
    expect(occlusions().at(-1)).toMatchObject({ open: true });
    // Nothing was sent to it or around it; the owner is taken to it.
    expect(escapes).toBe(0); expect(outside).toBe(0);
    expect(document.activeElement).toBe(ok);
    dialog.remove(); await flushFrames();
    expect(viewport().dataset.occluded).toBe("false");
  });
  it("「转到对话框」 focuses what the dialog marks, else its first control that destroys nothing, else the dialog (review P3)", async () => {
    await mountShown();
    const button = (dialog: HTMLElement, text: string, attrs: Record<string, string> = {}) => {
      const b = document.createElement("button"); b.textContent = text; for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v); dialog.append(b); return b;
    };
    const open = async (fill: (dialog: HTMLElement) => void) => {
      const dialog = portal("dialog"); dialog.setAttribute("aria-modal", "true"); fill(dialog);
      await flushFrames();
      (document.activeElement as HTMLElement | null)?.blur();
      act(() => closeNativeCover(cover!));
      const focused = document.activeElement;
      dialog.remove(); await flushFrames();
      return focused;
    };
    let keep!: HTMLElement, marked!: HTMLElement, dialogEl!: HTMLElement;
    expect(await open(d => { button(d, "删除"); keep = button(d, "取消"); })).toBe(keep);
    expect(await open(d => { button(d, "Delete forever", { class: "bg-danger text-white" }); marked = button(d, "Keep", { autofocus: "" }); button(d, "Other"); })).toBe(marked);
    expect(await open(d => { dialogEl = d; button(d, "移除"); button(d, "Discard", { "data-destructive": "" }); })).toBe(dialogEl);
  });
  it("「关闭它」 presses outside only when its overlay is the only one open, so another open popover stays (review P3)", async () => {
    await mountShown();
    // A popover that closes on an outside press, open beside the menu being closed.
    const other = portal(null, 700, 60, 120, 80);
    other.setAttribute("data-popover", "");
    const closeOnOutside = (node: HTMLElement) => document.addEventListener("pointerdown", event => { if (!node.contains(event.target as Node)) node.remove(); });
    closeOnOutside(other);
    const menu = portal("menu");
    await flushFrames();
    expect(cover?.kind).toBe("menu");
    act(() => closeNativeCover(cover!));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, CLOSE_GRACE_MS + 50)); });
    await flushFrames();
    expect(other.isConnected).toBe(true);
    // Alone, a menu that closes only on an outside press is closed by it.
    other.remove(); menu.remove(); await flushFrames();
    const alone = portal("menu"); closeOnOutside(alone);
    await flushFrames();
    act(() => closeNativeCover(cover!));
    await flushFrames();
    expect(alone.isConnected).toBe(false);
    expect(viewport().dataset.occluded).toBe("false");
  });
  it("「关闭它」 closes an overlay that answers Escape, and puts one that does not behind the page until it changes", async () => {
    await mountShown();
    const menu = portal("menu");
    menu.addEventListener("keydown", event => { if ((event as KeyboardEvent).key === "Escape") menu.remove(); });
    await flushFrames();
    expect(cover?.kind).toBe("menu");
    act(() => closeNativeCover(cover!));
    await flushFrames();
    expect(viewport().dataset.occluded).toBe("false");
    // A stuck notice that closes on nothing.
    const stuck = portal("status");
    await flushFrames();
    expect(cover?.kind).toBe("notice");
    act(() => closeNativeCover(cover!));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, CLOSE_GRACE_MS + 50)); });
    await flushFrames();
    expect(occlusions().at(-1)).toMatchObject({ open: false });
    expect(viewport().dataset.occluded).toBe("false");
    // New content in it is a new overlay to the owner: counted again.
    const line = document.createElement("span"); line.textContent = "New"; stuck.append(line);
    await flushFrames();
    expect(viewport().dataset.occluded).toBe("true");
    stuck.remove(); await flushFrames();
  });
  it("covered with no frame yet: the frozen page is asked for at once, so the card is never a blank placeholder", async () => {
    const image = "data:image/jpeg;base64,AA==";
    let frames = 0;
    native.mockImplementation(async ({ op }) => op === "overlay-frame" ? (frames++, { guestId: "guest-1", pageGeneration: 3, image })
      : op === "present" ? { generation: 7 } : op === "occlusion" ? true : null);
    const originalDecode = Image.prototype.decode;
    Image.prototype.decode = vi.fn(async () => {});
    try {
      // The overlay is already open when the tab comes up (before the first 220 ms capture).
      const dialog = portal("dialog");
      act(() => root.render(h(Card, { active: true, onState: () => {}, pageGeneration: 3, onCover: value => { cover = value; } })));
      place(document.getElementById("card")!, 10, 20, 400, 300); place(document.getElementById("viewport")!, 10, 20, 400, 300);
      const start = Date.now();
      // Well before the first ordinary capture (220 ms after the tab came up), the covered card has its frozen page.
      for (let i = 0; i < 12 && viewport().dataset.frozen === undefined; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
      expect(Date.now() - start).toBeLessThan(200);
      expect(viewport().dataset.occluded).toBe("true");
      expect(frames).toBeGreaterThan(0);
      expect(viewport().dataset.frozen).toBe(image);
      dialog.remove(); await flushFrames();
    } finally {
      Image.prototype.decode = originalDecode;
      native.mockImplementation(async (request: { op: string }) => request.op === "present" ? { generation: 7 } : request.op === "occlusion" ? true : null);
    }
  });
});
