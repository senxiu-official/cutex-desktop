// @vitest-environment jsdom
// 快捷栏位置 (owner 2026-12-17: 「快捷栏的位置可以移动吗？比如变成输入框左上而不是历史区左上」): three fixed places, ★ the
// history's top left as before. An upgrade keeps every other setting and, without a stored place, the old place; a stored
// place reads back. The icon-only bar shows an item's mark (useBadge) with its tooltip; no mark = the icon as before. A strip
// at the history's bottom keeps the last message clear (lib/timelineReserve reservedBands).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reservedBands } from "../src/renderer/src/lib/timelineReserve";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const prefsWith = async (stored: Record<string, unknown> | null) => {
  vi.resetModules();
  localStorage.clear();
  if (stored) localStorage.setItem("cutex-desktop.ui", JSON.stringify(stored));
  return import("../src/renderer/src/lib/prefs");
};

afterEach(() => localStorage.clear());

describe("快捷栏位置 setting", { timeout: 30_000 }, () => {
  it("reads a stored place; absent or unknown is the history's top left", async () => {
    const { readQuickBarPlace } = await prefsWith(null);
    expect(readQuickBarPlace(undefined)).toBe("historyTop");
    expect(readQuickBarPlace("left")).toBe("historyTop");
    expect(readQuickBarPlace(3)).toBe("historyTop");
    for (const p of ["historyTop", "historyBottom", "composer"]) expect(readQuickBarPlace(p)).toBe(p);
  });

  it("upgrade: prefs from before the setting keep their values and the bar stays where it was", async () => {
    const prefs = await prefsWith({ gutterDockWidth: 300, sideMode: "float", gutterDocked: ["notes.gutter"] });
    const ui = prefs.getUiPrefs();
    expect(ui.quickBarPlace).toBe("historyTop");
    expect(ui.gutterDockWidth).toBe(300);
    expect(ui.sideMode).toBe("float");
    expect(ui.gutterDocked).toEqual(["notes.gutter"]);
  });

  it("a chosen place is kept across a restart", async () => {
    const first = await prefsWith({ gutterDockWidth: 300 });
    first.setUiPref("quickBarPlace", "composer");
    const saved = JSON.parse(localStorage.getItem("cutex-desktop.ui")!) as Record<string, unknown>;
    expect(saved.quickBarPlace).toBe("composer");
    const again = await prefsWith(saved);
    expect(again.getUiPrefs().quickBarPlace).toBe("composer");
    expect(again.getUiPrefs().gutterDockWidth).toBe(300);
  });
});

describe("the icon-only bar's mark", { timeout: 30_000 }, () => {
  const Icon = (p: { size?: number; className?: string }) => h("svg", { "data-size": p.size, className: p.className });
  const entry = (useBadge?: () => { text: string; tip?: string } | null) => ({ moduleId: "m", mode: "show", item: { id: "x.gutter", side: "left", order: 1, titleKey: "x", icon: Icon, useBadge } }) as never;
  const draw = async (e: unknown) => {
    const { QuickBarIcon } = await import("../src/renderer/src/components/gutter/QuickBarIcon");
    const node = document.createElement("div");
    const root = createRoot(node);
    await act(async () => root.render(h(QuickBarIcon, { entry: e as never, hostId: "h", sessionId: "s", size: 13 })));
    return { node, done: () => act(async () => root.unmount()) };
  };

  it("a mark: its text beside the icon, its tooltip over it", async () => {
    const { node, done } = await draw(entry(() => ({ text: "2", tip: "主人变量 · 对此智能体生效 2 项\nstyle = 详细" })));
    expect(node.querySelector("[data-quick-bar-badge]")?.textContent).toBe("2");
    expect(node.querySelector<HTMLElement>("[data-quick-bar-icon]")?.dataset.tip).toBe("主人变量 · 对此智能体生效 2 项\nstyle = 详细");
    await done();
  });

  it("no mark (null) or no hook: the icon alone, no tooltip of its own", async () => {
    for (const e of [entry(() => null), entry()]) {
      const { node, done } = await draw(e);
      expect(node.querySelector("[data-quick-bar-badge]")).toBeNull();
      expect(node.querySelector<HTMLElement>("[data-quick-bar-icon]")?.dataset.tip).toBeUndefined();
      expect(node.querySelectorAll("svg")).toHaveLength(1);
      await done();
    }
  });
});

describe("a strip at the history's bottom", () => {
  it("over the column it reserves the bottom band; beside the column (wide gutter) nothing", () => {
    const scroller = { left: 0, top: 0, right: 800, bottom: 600 };
    const column = { left: 100, top: 0, right: 700, bottom: 600 };
    expect(reservedBands(scroller, column, [{ left: 8, top: 562, right: 360, bottom: 592 }])).toEqual({ top: 0, bottom: 38 });
    expect(reservedBands(scroller, column, [{ left: 8, top: 562, right: 90, bottom: 592 }])).toEqual({ top: 0, bottom: 0 });
  });
});

describe("a failing mark stays inside its entry (module contract §5)", { timeout: 30_000 }, () => {
  it("the entry falls back to its plain icon; the other entry and its mark stay", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { QuickBarIcon } = await import("../src/renderer/src/components/gutter/QuickBarIcon");
    const Icon = (p: { size?: number }) => h("svg", { "data-size": p.size });
    const entry = (id: string, useBadge: () => { text: string } | null) => ({ moduleId: id, mode: "show", item: { id, side: "left", order: 1, titleKey: id, icon: Icon, useBadge } }) as never;
    const bad = entry("bad.gutter", () => { throw new Error("badge test"); });
    const good = entry("good.gutter", () => ({ text: "3" }));
    const node = document.createElement("div");
    const root = createRoot(node);
    await act(async () => root.render(h("div", null, h(QuickBarIcon, { entry: bad, hostId: "h", sessionId: "s", size: 13 }), h(QuickBarIcon, { entry: good, hostId: "h", sessionId: "s", size: 13 }))));
    const icons = [...node.querySelectorAll<HTMLElement>("[data-quick-bar-icon]")].map((e) => e.dataset.quickBarIcon);
    expect(icons).toEqual(["bad.gutter", "good.gutter"]);
    expect(node.querySelector("[data-quick-bar-icon='bad.gutter'] [data-quick-bar-badge]")).toBeNull();
    expect(node.querySelector("[data-quick-bar-icon='good.gutter'] [data-quick-bar-badge]")?.textContent).toBe("3");
    await act(async () => root.unmount());
  });
});
