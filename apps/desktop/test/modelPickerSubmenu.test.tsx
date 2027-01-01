// @vitest-environment jsdom
// The composer's model menu (owner 2026-11-29): the owner's pins on top in their order (at most 5), arranged by the
// row's ⋯ (上移 / 下移), Alt+↑ / Alt+↓ or a drag; without pins a big list opens on account priority, not
// the first rows A–Z; 「更多模型」 portals beside the menu; 在菜单里隐藏 only when the host stores it; small lists show
// everything; Claude lists keep their primary rows.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const prefs = vi.hoisted(() => ({ modelOrders: {} as Record<string, unknown>, modelPins: {} as Record<string, Record<string, string[]>>, modelRecent: {} as Record<string, Record<string, string[]>> }));
const setUiPref = vi.hoisted(() => vi.fn());
const hide = vi.hoisted(() => ({ fn: null as null | ((id: string) => Promise<void>), overlay: null as null | Map<string, boolean>, specialty: new Map<string, string>(), refresh: vi.fn() }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => prefs, getUiPrefs: () => prefs, setUiPref }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ useModelName: () => (id: string) => id, rawIdTitle: () => undefined }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useComposerHost: () => "local" }));
vi.mock("../src/renderer/src/lib/profileVisibility", () => ({ useProfileVisibility: () => ({ hide: hide.fn, overlay: hide.overlay, specialty: hide.specialty, refresh: hide.refresh }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, string>) => (vars?.n ? `${key}${vars.n}` : key) }) }));
import { ModelPicker } from "../src/renderer/src/components/ModelPicker";
import { OwnerDocumentContext } from "../src/renderer/src/lib/ownerContext";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement;
const selected = vi.fn(), opened = vi.fn();
type Row = { model: string; displayName: string; description: string; hidden?: boolean; primary?: boolean };
// 25 chat models, delivered A–Z like a relay catalogue; model-0 is current.
const models: Row[] = Array.from({ length: 25 }, (_, i) => ({ model: `model-${i}`, displayName: "", description: "" }));
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); (el as HTMLElement).click(); });
const button = (text: string, doc: Document = document) => [...doc.querySelectorAll("button")].find(el => el.textContent === text)!;
const render = (list: Row[] = models, current: string | null = models[0]!.model) => act(() => root.render(h(ModelPicker, { profile: "Gemini", models: list, current, label: "model trigger", onOpen: opened, onSelect: selected })));
const openMenu = () => click(button("model trigger"));
const moreButton = (doc: Document = document) => [...doc.querySelectorAll("button")].find(el => el.textContent?.startsWith("composer.model.more"))!;
const open = () => { openMenu(); click(moreButton()); };
const top = () => [...document.querySelectorAll("[data-model-top] [data-model-row]")].map((r) => r.getAttribute("data-model-row"));
const rowOf = (model: string) => document.querySelector<HTMLElement>(`[data-model-row="${model}"]`)!;
const actionsOf = (model: string) => { click(rowOf(model).querySelector("[data-model-actions-button]")!); return document.querySelector(`[data-model-actions="${model}"]`)!; };
const action = (menu: Element, name: string) => menu.querySelector<HTMLButtonElement>(`[data-model-action="${name}"]`);
const savedPins = () => setUiPref.mock.calls.filter(([k]) => k === "modelPins").at(-1)?.[1]?.local?.Gemini;

beforeEach(() => {
  vi.clearAllMocks();
  prefs.modelOrders = {};
  prefs.modelPins = {};
  prefs.modelRecent = {};
  hide.fn = null;
  hide.overlay = null;
  hide.specialty = new Map();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const box = this.hasAttribute("data-popover") ? { left: 620, top: 500, width: 320, height: 180 } : this.textContent?.includes("composer.model.more") ? { left: 624, top: 630, width: 312, height: 30 } : { left: 900, top: 700, width: 40, height: 20 };
    return { ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height, toJSON: () => box } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return this.hasAttribute("data-flyout") ? 324 : 320; });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return this.hasAttribute("data-flyout") ? 792 : 180; });
  host = document.createElement("div"); host.style.overflow = "hidden"; document.body.appendChild(host); root = createRoot(host); render();
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe("availability", () => {
  it("warns on an unavailable current value, lists it above the available rows and opens an actionable picker", () => {
    act(() => root.render(h(ModelPicker, { profile: "Gemini", models, current: "wrong-model", label: "wrong-model", unavailable: true, onOpen: opened, onSelect: selected })));
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="composer.model.chooseAvailable"]')!;
    expect(trigger.dataset.tip).toContain("composer.model.unlisted");
    expect(trigger.querySelector("[data-model-unlisted]")!.className).toContain("text-warn");
    click(trigger);
    const missing = document.querySelector("[data-model-unavailable]")!;
    expect(missing.getAttribute("aria-disabled")).toBe("true");
    expect(missing.textContent).toContain("wrong-model");
    expect(missing.querySelector("button")).toBeNull();
    click([...document.querySelectorAll("[data-model-top] button")].find(b => b.textContent?.startsWith("model-24"))!);
    expect(selected).toHaveBeenCalledWith("model-24");
  });

  it("has no warning when the caller's catalog is unknown or stale", () => {
    act(() => root.render(h(ModelPicker, { profile: "Gemini", models: [], current: "future-model", label: "future-model", unavailable: false, onOpen: opened, onSelect: selected })));
    expect(host.querySelector("[data-model-unlisted]")).toBeNull();
    click(button("future-model"));
    expect(document.querySelector("[data-model-unavailable]")).toBeNull();
  });
});

describe("the top rows", () => {
  it("without an account catalogue the current selection and newest versions precede old recent picks", () => {
    prefs.modelRecent = { local: { Gemini: ["model-11"] } };
    render();
    openMenu();
    expect(top()).toEqual(["model-0", "model-24", "model-23", "model-22"]);
  });

  it("the owner's pins, in their order, at most five; the rest under 更多模型", () => {
    prefs.modelPins = { local: { Gemini: ["model-9", "model-2", "model-30-gone", "model-14", "model-5", "model-7", "model-1"] } };
    render();
    openMenu();
    expect(top()).toEqual(["model-9", "model-2", "model-14", "model-5", "model-7"]);
    expect(button("composer.model.more20")).toBeTruthy();
    // Number keys follow the owner's order.
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true })); });
    expect(selected).toHaveBeenCalledWith("model-2");
  });

  it("uses the manual catalog order across top and more, without losing hidden or unavailable slots when moving pins", () => {
    const ids = ["model-2", "missing", "model-5", "model-3", "model-9", "model-7", "model-4", "model-14", "model-1"];
    prefs.modelOrders = { local: { uuid: { name: "Gemini", ids, count: 5 } }, other: { uuid: { name: "Gemini", ids: ["model-10"], count: 1 } } };
    prefs.modelPins = { local: { Gemini: ["model-11"] } };
    hide.overlay = new Map([["model-5", true]]);
    render();
    open();
    expect(top()).toEqual(["model-2", "model-3", "model-9", "model-7", "model-4"]);
    const more = [...document.querySelectorAll("[data-model-row]")].filter(r => !r.closest("[data-model-top]"));
    expect(more.slice(0, 2).map(m => m.getAttribute("data-model-row"))).toEqual(["model-14", "model-1"]);
    expect(rowOf("model-5")).toBeNull();
    click(action(actionsOf("model-2"), "down")!);
    const saved = setUiPref.mock.calls.at(-1)!;
    expect(saved[0]).toBe("modelOrders");
    expect(saved[1].local.uuid.ids.slice(0, 6)).toEqual(["model-3", "missing", "model-5", "model-2", "model-9", "model-7"]);
    expect(saved[1].other).toEqual(prefs.modelOrders.other);
    expect(savedPins()).toBeUndefined();
  });

  it("keeps Claude IDs distinct from labels and keeps the hidden current model outside manual favorites", () => {
    prefs.modelOrders = { local: { Gemini: { name: "Gemini", ids: ["alias", "fixed", "custom"], count: 2 } } };
    const list = [
      { ...models[0]!, id: "custom", primary: true },
      { ...models[1]!, id: "fixed", primary: false },
      { ...models[2]!, id: "alias", primary: true, hidden: true },
    ];
    render(list, "model-2");
    open();
    expect(top()).toEqual(["model-1", "model-0"]);
    expect(rowOf("model-2")).toBeTruthy();
    expect(rowOf("model-2").querySelector("[data-model-actions-button]")).toBeNull();
  });

  it("a sixth pin is refused with the reason, in the row's actions", () => {
    prefs.modelPins = { local: { Gemini: ["model-9", "model-2", "model-14", "model-5", "model-7"] } };
    render();
    open();
    const pin = action(actionsOf("model-3"), "pin")!;
    expect(pin.disabled).toBe(true);
    expect(pin.textContent).toContain("composer.model.pinFull5");
  });

  it("上移 / 下移 from the row's actions; Alt+↑ / Alt+↓ on the focused row", () => {
    prefs.modelPins = { local: { Gemini: ["model-3", "model-5", "model-9"] } };
    render();
    openMenu();
    const first = actionsOf("model-3");
    expect(action(first, "up")!.disabled).toBe(true);
    click(action(first, "down")!);
    expect(savedPins()).toEqual(["model-5", "model-3", "model-9"]);
    // The actions menu closes; the popover stays.
    expect(document.querySelector("[data-model-actions]")).toBeNull();
    expect(document.querySelector("[data-model-top]")).not.toBeNull();
    act(() => { rowOf("model-9").querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true })); });
    expect(savedPins()).toEqual(["model-3", "model-9", "model-5"]);
    expect(selected).not.toHaveBeenCalled();
  });

  it("drags a pinned row to another place", () => {
    prefs.modelPins = { local: { Gemini: ["model-3", "model-5", "model-9"] } };
    render();
    openMenu();
    const fire = (el: Element, type: string, clientY: number) => act(() => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { clientY, dataTransfer: { setData: () => {}, effectAllowed: "" } });
      el.dispatchEvent(e);
    });
    expect(rowOf("model-9").getAttribute("draggable")).toBe("true");
    fire(rowOf("model-9"), "dragstart", 0);
    fire(rowOf("model-3"), "dragover", 702); // upper half: before model-3
    fire(rowOf("model-3"), "drop", 702);
    expect(savedPins()).toEqual(["model-9", "model-3", "model-5"]);
  });

  it("the first pin keeps the auto rows and adds the new one; right-click opens the same actions", () => {
    render();
    open();
    act(() => { rowOf("model-7").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    click(action(document.querySelector('[data-model-actions="model-7"]')!, "pin")!);
    expect(savedPins()).toEqual(["model-0", "model-24", "model-23", "model-22", "model-7"]);
  });

  it("a small list shows every row, pinned ones first, no 更多模型", () => {
    const small = models.slice(0, 6);
    prefs.modelPins = { local: { Gemini: ["model-4"] } };
    render(small);
    openMenu();
    expect(top()).toEqual(["model-4", "model-0", "model-5", "model-3", "model-2", "model-1"]);
    expect(document.body.textContent).not.toContain("composer.model.more");
  });

  it("Claude lists keep their primary rows up front and offer no hide", () => {
    hide.fn = vi.fn(async () => {});
    const claude = ["opus", "sonnet", "haiku", "claude-opus-4-1", "claude-sonnet-4-5"].map((model, i) => ({ model, displayName: "", description: "", primary: i < 3 }));
    render(claude, "sonnet");
    openMenu();
    expect(top()).toEqual(["opus", "sonnet", "haiku"]);
    expect(action(actionsOf("opus"), "hide")).toBeNull();
  });
});

describe("hiding", () => {
  it("hidden rows are left out unless current; the menu hides through the host when it can", async () => {
    hide.fn = vi.fn(async (id: string) => { hide.overlay = new Map([[id, true]]); });
    const list = models.map((m) => (m.model === "model-24" || m.model === "model-0" ? { ...m, hidden: true } : m));
    render(list);
    open();
    expect(rowOf("model-0").querySelector('[data-icon="checked"]')).not.toBeNull();
    expect(document.querySelector('[data-model-row="model-24"]')).toBeNull();
    click(action(actionsOf("model-7"), "hide")!);
    await act(async () => {});
    expect(hide.fn).toHaveBeenCalledWith("model-7", "agent-config.profile.modelHiddenToast");
    expect(document.querySelector('[data-model-row="model-7"]')).toBeNull();
    expect(document.querySelector("[data-model-manage]")).not.toBeNull();
  });

  it("the Profile's current visibility overrides a running Native's list; its specialty sorts rows; read on open", () => {
    hide.overlay = new Map([["model-24", true], ["model-5", false]]);
    hide.specialty = new Map([["model-6", "image"]]);
    render(models.map((m) => (m.model === "model-5" ? { ...m, hidden: true } : m)));
    open();
    expect(hide.refresh).toHaveBeenCalled();
    expect(document.querySelector('[data-model-row="model-24"]')).toBeNull();
    expect(document.querySelector('[data-model-row="model-5"]')).not.toBeNull();
    expect(document.querySelector("[data-model-specialised]")!.textContent).toContain("1");
  });

  it("an older host (no capability) shows neither the hide action nor the manage link", () => {
    open();
    expect(action(actionsOf("model-7"), "hide")).toBeNull();
    expect(document.querySelector("[data-model-manage]")).toBeNull();
  });
});

describe("the 更多模型 flyout", () => {
  it("portals 21 extra models beyond the pane's overflow, inside the viewport, with a filter", () => {
    open();
    const flyout = document.querySelector<HTMLElement>("[data-flyout]")!;
    expect(flyout.parentElement).toBe(document.body);
    expect(host.contains(flyout)).toBe(false);
    expect(Number.parseFloat(flyout.style.left)).toBeGreaterThanOrEqual(4);
    expect(Number.parseFloat(flyout.style.left) + 324).toBeLessThanOrEqual(996);
    expect(flyout.style.top).toBe("4px");
    expect(flyout.querySelector('[role="menu"]')!.className).toContain("overflow-y-auto");
    expect(flyout.textContent).toContain("model-1");
    expect(flyout.querySelector("[data-model-filter]")).not.toBeNull();
    expect(opened).toHaveBeenCalledOnce();
  });

  it("entering the portalled submenu keeps it open, and its item click selects and closes", () => {
    open();
    const flyout = document.querySelector<HTMLElement>("[data-flyout]")!;
    const row = button("composer.model.more21").parentElement!;
    act(() => row.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: flyout })));
    expect(document.querySelector("[data-flyout]")).toBe(flyout);
    click([...flyout.querySelectorAll("button")].find(el => el.textContent === "model-7")!);
    expect(selected).toHaveBeenCalledWith("model-7");
    expect(document.querySelector("[data-popover]")).toBeNull();
  });

  it("pinning from the flyout and scrolling inside it do not dismiss the parent", () => {
    open();
    const flyout = document.querySelector<HTMLElement>("[data-flyout]")!;
    click(action(actionsOf("model-7"), "pin")!);
    act(() => flyout.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 100 })));
    expect(document.querySelector("[data-flyout]")).toBe(flyout);
    expect(selected).not.toHaveBeenCalled();
  });

  it.each(["outside", "Escape", "number"])("keeps %s dismissal or selection working", how => {
    open();
    act(() => {
      if (how === "outside") document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: how === "number" ? "2" : "Escape", bubbles: true }));
    });
    expect(document.querySelector("[data-popover]")).toBeNull();
    if (how === "number") expect(selected).toHaveBeenCalledWith("model-24");
  });

  it("uses the owning desk document for both levels", () => {
    const frame = document.createElement("iframe"); document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    act(() => root.render(h(OwnerDocumentContext.Provider, { value: doc }, h(ModelPicker, { profile: "Gemini", models, current: null, label: "desk trigger", onOpen: opened, onSelect: selected }))));
    click(button("desk trigger")); expect(moreButton(doc).textContent).toBe("composer.model.more21"); click(moreButton(doc));
    expect(doc.querySelector("[data-flyout]")!.parentElement).toBe(doc.body);
    expect(document.querySelector("[data-flyout]")).toBeNull();
    act(() => root.unmount()); root = createRoot(host); frame.remove();
  });
});
