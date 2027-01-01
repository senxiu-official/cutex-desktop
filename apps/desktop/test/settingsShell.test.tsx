// @vitest-environment jsdom
// The settings page shell (owner 2026-12-16: 「顶栏始终固定，顶栏下面给导航」): the page declares its sections, the nav row
// lists the ones with something on screen (two or more), a click jumps there, scrolling highlights the section reached,
// and inside the shell a card that says `pin` (保存 and the like) keeps its title row pinned, on an opaque background. 各项目的结果 folds to the common outcome and the
// other projects (owner: 28 flat rows pushed 浏览器身份 to the bottom).
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Children passed positionally (createElement's typing wants them in props for components that require children).
const h = createElement as unknown as (type: unknown, props?: object | null, ...children: ReactNode[]) => ReactElement;

const { currentSection, scrollTopFor } = await import("../src/renderer/src/lib/settingsShellNav");
const { resolutionSummary, RESOLUTION_FULL_UP_TO } = await import("../src/renderer/src/modules/personal-assistants/projectRulesModel");
const { SettingsShell, ShellSection } = await import("../src/renderer/src/components/settings/SettingsShell");
const { Section, SettingsPage } = await import("../src/renderer/src/components/settings/Form");
const { PageBody } = await import("../src/renderer/src/components/Page");

describe("which section is current", () => {
  const boxes = [{ id: "a", top: 0, height: 300 }, { id: "empty", top: 300, height: 0 }, { id: "b", top: 300, height: 400 }, { id: "c", top: 700, height: 100 }];
  it("is the last section the scroll reached; an empty one never counts; the bottom means the last", () => {
    expect(currentSection(boxes, 0, false)).toBe("a");
    expect(currentSection(boxes, 295, false)).toBe("b");
    expect(currentSection(boxes, 500, false)).toBe("b");
    expect(currentSection(boxes, 500, true)).toBe("c");
    expect(currentSection([{ id: "x", top: 0, height: 0 }], 0, false)).toBeNull();
  });
  it("a jump puts the section's top just under the nav", () => {
    expect(scrollTopFor({ id: "b", top: 300, height: 1 })).toBe(296);
    expect(scrollTopFor({ id: "a", top: 0, height: 1 })).toBe(0);
  });
});

describe("各项目的结果 folded", () => {
  const item = (id: string, included: boolean, rule: string | null, status = "active", role: "observe" | "coordinate" | "confirmForYou" | null = included ? "coordinate" : null) =>
    ({ ref: { instanceId: "h", projectId: id }, status, effective: { included, role, winningRuleId: rule, reason: included ? "included" : "excluded" } });
  it("the common outcome as one line and every other project; few projects stay a full list", () => {
    const items = [...Array.from({ length: 9 }, (_, i) => item(`p${i}`, true, "host")), item("w", true, "w", "active", "confirmForYou"), item("r", false, "r"), item("old", true, "host", "archived")];
    const s = resolutionSummary(items)!;
    expect(s.count).toBe(9);
    expect(s.common.ref.projectId).toBe("p0");
    expect(s.others.map((i) => i.ref.projectId)).toEqual(["w", "r", "old"]);
    expect(resolutionSummary(items.slice(0, RESOLUTION_FULL_UP_TO))).toBeNull();
    // No outcome shared by two: the full list.
    expect(resolutionSummary(Array.from({ length: 8 }, (_, i) => item(`q${i}`, true, `r${i}`)))).toBeNull();
  });
});

describe("the shell", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const rect = Element.prototype.getBoundingClientRect;
  beforeEach(() => {
    // jsdom lays nothing out: a section is as tall as its data-h, at its data-y.
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const el = this as HTMLElement;
      const src = el.dataset.h ? el : el.querySelector<HTMLElement>("[data-h]");
      const y = Number(src?.dataset.y ?? 0), height = Number(src?.dataset.h ?? 0);
      return { x: 0, y, top: y, left: 0, right: 100, bottom: y + height, width: 100, height, toJSON: () => ({}) } as DOMRect;
    };
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); Element.prototype.getBoundingClientRect = rect; });

  const block = (y: number, children: ReactNode = null) => h("div", { "data-h": "200", "data-y": String(y) }, children);

  it("lists the declared sections with something on screen, in page order; one alone gets no row", () => {
    act(() => root.render(h(SettingsShell, null,
      h(ShellSection, { id: "a", label: "A" }, block(0)),
      h(ShellSection, { id: "empty", label: "Empty" }, null),
      h(ShellSection, { id: "b", label: "B" }, block(200)))));
    expect([...host.querySelectorAll("[data-shell-nav-item]")].map((b) => b.textContent)).toEqual(["A", "B"]);
    const row = host.querySelector("nav > div")!;
    expect(row.classList.contains("flex-wrap")).toBe(true);
    expect(row.classList.contains("overflow-x-auto")).toBe(false);
    expect([...row.querySelectorAll("button")].map(button => button.tabIndex)).toEqual([0, 0]);
    expect(host.querySelector("nav")!.getAttribute("aria-label")).toBe("settings.shell.nav");
    act(() => root.render(h(SettingsShell, null, h(ShellSection, { id: "a", label: "A" }, block(0)))));
    expect(host.querySelector("[data-settings-shell-nav]")).toBeNull();
  });

  it("a click jumps to the section and marks it current", () => {
    act(() => root.render(h(SettingsShell, null,
      h(ShellSection, { id: "a", label: "A" }, block(0)),
      h(ShellSection, { id: "b", label: "B" }, block(300)))));
    const scroller = host.querySelector<HTMLElement>("[data-settings-shell-scroll]")!;
    const scrollTo = vi.fn();
    scroller.scrollTo = scrollTo as never;
    act(() => host.querySelector<HTMLButtonElement>('[data-shell-nav-item="b"]')!.click());
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 296 }));
    expect(host.querySelector('[data-shell-nav-item="b"]')!.getAttribute("aria-current")).toBe("location");
  });

  // Owner 2026-12-19 (「设置页是不是第一个标题有吸附后面都没有」): pinning is for a button an edit needs before it takes
  // effect, said by the card — 本机提醒's 测试通知 / 测试声音 / 测试提醒窗 are one-off actions and scroll with it.
  it("inside the shell a card that says pin keeps its title row pinned; actions alone, no actions, or outside, it scrolls", () => {
    act(() => root.render(h("div", null,
      h(SettingsShell, null,
        h(Section, { title: "With", pin: true, actions: h("button", null, "保存") }, "x"),
        h(Section, { title: "Test only", actions: h("button", null, "测试通知") }, "t"),
        h(Section, { title: "Without", pin: true }, "y"),
        h(Section, { title: "Sub", pin: true, sub: true, actions: h("button", null, "保存") }, "s")),
      h(Section, { title: "Outside", pin: true, actions: h("button", null, "保存") }, "z"))));
    const pinned = [...host.querySelectorAll("[data-settings-card-pinned]")];
    expect(pinned.map((p) => p.textContent)).toEqual([expect.stringContaining("With")]);
    expect(pinned[0]!.className).toContain("sticky");
    // At rest it looks like any other card title: no band of its own (owner 2026-12-17); a background only while stuck.
    expect(pinned[0]!.className).not.toContain("bg-");
    expect(pinned[0]!.getAttribute("style")).toBeNull();
    expect(pinned[0]!.getAttribute("data-settings-card-pinned")).toBe("");
  });

  // Owner 2026-12-19: the rows showed through a stuck title on a translucent surface. Stuck, it paints one opaque colour:
  // the translucent layers composited over the nearest opaque one.
  it("a stuck title's background is opaque even when the page's surface is translucent", () => {
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = this.hasAttribute("data-test-scroller") ? 100 : this.tagName === "SECTION" ? 40 : this.hasAttribute("data-settings-card-pinned") ? 100 : 0;
      return { top, bottom: top + 10, left: 0, right: 100, width: 100, height: 10, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    const fills: string[] = [];
    const ctx = { canvas: { width: 0, height: 0 }, set fillStyle(c: string) { fills.push(c); }, fillRect() {}, getImageData: () => ({ data: [11, 22, 33, 255] }) };
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    try {
      act(() => root.render(h("div", { style: { backgroundColor: "rgb(250, 250, 250)" } },
        h("div", { "data-test-scroller": "", style: { overflowY: "auto", backgroundColor: "rgba(0, 0, 0, 0.5)" } },
          h(SettingsShell, null, h(Section, { title: "With", pin: true, actions: h("button", null, "保存") }, "x"))))));
      const row = host.querySelector<HTMLElement>("[data-settings-card-pinned]")!;
      expect(row.getAttribute("data-settings-card-pinned")).toBe("stuck");
      expect(row.style.background).toBe("rgb(11, 22, 33)");
      // The opaque page colour first, then the translucent surface over it.
      expect(fills).toEqual(["rgb(250, 250, 250)", "rgba(0, 0, 0, 0.5)"]);
      // No canvas (or none could be made): the nearest opaque colour, never the translucent one.
      canvas.mockReturnValue(null);
      act(() => root.unmount());
      root = createRoot(host);
      act(() => root.render(h("div", { style: { backgroundColor: "rgb(250, 250, 250)" } },
        h("div", { "data-test-scroller": "", style: { overflowY: "auto", backgroundColor: "rgba(0, 0, 0, 0.5)" } },
          h(SettingsShell, null, h(Section, { title: "With", pin: true, actions: h("button", null, "保存") }, "x"))))));
      expect(host.querySelector<HTMLElement>("[data-settings-card-pinned]")!.style.background).toBe("rgb(250, 250, 250)");
    } finally { rects.mockRestore(); canvas.mockRestore(); }
  });

  // Review of 867bb04a7, P3-1: switching the theme or 亚克力 while a title is stuck repaints it at once, not only after
  // it scrolls out and back; plain scrolling does not read the colours again.
  it("a stuck title takes the new colour when the theme changes while it is stuck", async () => {
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = this.hasAttribute("data-test-scroller") ? 100 : this.tagName === "SECTION" ? 40 : this.hasAttribute("data-settings-card-pinned") ? 100 : 0;
      return { top, bottom: top + 10, left: 0, right: 100, width: 100, height: 10, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    let pixel = [11, 22, 33, 255];
    let reads = 0;
    const ctx = { canvas: { width: 0, height: 0 }, set fillStyle(_c: string) {}, fillRect() {}, getImageData: () => (reads++, { data: pixel }) };
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    const html = document.documentElement;
    try {
      act(() => root.render(h("div", { style: { backgroundColor: "rgb(250, 250, 250)" } },
        h("div", { "data-test-scroller": "", style: { overflowY: "auto", backgroundColor: "rgba(0, 0, 0, 0.5)" } },
          h(SettingsShell, null, h(Section, { title: "With", pin: true, actions: h("button", null, "保存") }, "x"))))));
      const row = () => host.querySelector<HTMLElement>("[data-settings-card-pinned]")!;
      const scroller = host.querySelector<HTMLElement>("[data-test-scroller]")!;
      expect(row().style.background).toBe("rgb(11, 22, 33)");
      act(() => { scroller.dispatchEvent(new Event("scroll")); });
      expect(reads).toBe(1);
      // 深色 while stuck: the next colour, without scrolling out and back.
      pixel = [44, 55, 66, 255];
      await act(async () => { html.dataset.theme = "dark"; await Promise.resolve(); });
      expect(row().style.background).toBe("rgb(44, 55, 66)");
      act(() => { scroller.dispatchEvent(new Event("scroll")); });
      expect(row().style.background).toBe("rgb(44, 55, 66)");
      expect(reads).toBe(2);
    } finally { delete html.dataset.theme; rects.mockRestore(); canvas.mockRestore(); }
  });

  const items = () => [...host.querySelectorAll("[data-shell-nav-item]")].map((b) => b.textContent);

  it("a top-level card with a plain title is a section by its title; cards inside a declared section or a card are not", () => {
    act(() => root.render(h(SettingsShell, null,
      h(Section, { title: "颜色", id: "colors" }, block(0, h(Section, { title: "Inner", sub: true }, "i"))),
      h(Section, { title: h("span", null, "Not plain") }, block(200)),
      h(ShellSection, { id: "group", label: "Group" }, h(Section, { title: "In group" }, block(400)), h(ShellSection, { id: "nested", label: "Nested" }, block(600))),
      h(Section, { title: "字体" }, block(800)))));
    expect(items()).toEqual(["颜色", "Group", "字体"]);
    expect(host.querySelector('[data-shell-nav-item="colors"]')).not.toBeNull();
  });

  it("the settings column: the page header and the nav row stay above the scroller", () => {
    act(() => root.render(h(PageBody, { shell: true, scrollKey: "p" },
      h(SettingsPage, { title: "外观" }, h(Section, { title: "颜色" }, block(0)), h(Section, { title: "字体" }, block(200))))));
    const head = host.querySelector("[data-page-head]")!;
    const scroller = host.querySelector("[data-page-width]:not([data-page-head])")!;
    expect(head.querySelector("[data-settings-header]")!.textContent).toContain("外观");
    expect(head.querySelector("[data-settings-shell-nav]")).not.toBeNull();
    expect(scroller.querySelector("[data-settings-header]")).toBeNull();
    expect(items()).toEqual(["颜色", "字体"]);
  });

  it("other page columns keep the header in the scroller and have no nav", () => {
    act(() => root.render(h(PageBody, null, h(SettingsPage, { title: "外观" }, h(Section, { title: "颜色" }, block(0)), h(Section, { title: "字体" }, block(200))))));
    expect(host.querySelector("[data-page-head]")).toBeNull();
    expect(host.querySelector("[data-page-width] [data-settings-header]")).not.toBeNull();
    expect(host.querySelector("[data-settings-shell-nav]")).toBeNull();
    expect(host.querySelector("[data-settings-card-pinned]")).toBeNull();
  });
});
