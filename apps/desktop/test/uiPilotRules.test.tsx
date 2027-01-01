// @vitest-environment jsdom
// UI rules a test can decide: a blocked button stays focusable with its reason readable and never runs its
// action, and the sample topic renders with the real components.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ bridge: {}, api: {}, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
const { ReasonButton } = await import("../src/renderer/src/components/ReasonButton");
const { btn } = await import("../src/renderer/src/components/Button");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a blocked button", () => {
  it("stays focusable, carries its reason for hover, focus and screen readers, and runs onBlocked instead of the action", () => {
    const action = vi.fn();
    const blocked = vi.fn();
    act(() => root.render(h(ReasonButton, { reason: "先勾选要删除的智能体", onBlocked: blocked, onClick: action, className: btn({ danger: true }) }, "删除")));
    const button = host.querySelector("button")!;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("data-tip")).toBe("先勾选要删除的智能体");
    expect(button.getAttribute("aria-description")).toBe("先勾选要删除的智能体");
    button.focus();
    expect(document.activeElement).toBe(button);
    act(() => button.click());
    expect(action).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledOnce();
    expect(button.className.split(/\s+/)).toContain("aria-disabled:opacity-40");
  });

  it("runs the action once nothing blocks it", () => {
    const action = vi.fn();
    act(() => root.render(h(ReasonButton, { reason: null, onClick: action }, "删除")));
    const button = host.querySelector("button")!;
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    act(() => button.click());
    expect(action).toHaveBeenCalledOnce();
  });
});

describe("the sample topic (settings-variants.html?topic=uilang)", () => {
  it("renders its eight blocks with the real components", async () => {
    const { UiLanguageTopic } = await import("../src/renderer/src/dev/uiLanguageTopic");
    // The 加载、空、错误 block uses Loading / ReadIssueLine, which read the locale (the preview page has the provider).
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    act(() => root.render(h(I18nProvider, null, h(UiLanguageTopic))));
    expect([...host.querySelectorAll("[data-ui-sample]")].map((el) => el.getAttribute("data-ui-sample"))).toEqual(["按钮", "带操作的条目", "状态行", "快捷栏触发按钮", "对话框", "选择", "加载、空、错误", "按键信息层"]);
    // docs/ui/choice-controls.md (P1-9): the segmented control and two choice-card groups.
    expect(host.querySelectorAll("[data-ui-sample=\"选择\"] [role=radiogroup]")).toHaveLength(3);
    expect(host.querySelector("[data-ui-sample=\"选择\"] [data-choice-frame] [data-choice-detail]")).not.toBeNull();
    // 快捷栏触发按钮 (docs/ui/quick-bar-trigger.md): one open, neutral counts, 0 shows none.
    const triggers = [...host.querySelectorAll("[data-ui-sample=\"快捷栏触发按钮\"] button[aria-haspopup]")];
    expect(triggers.map((b) => [b.getAttribute("aria-expanded"), b.querySelector("[data-count-badge]")?.getAttribute("data-count-badge") ?? null])).toEqual([["false", "neutral"], ["true", "neutral"], ["false", null]]);
    expect([...host.querySelectorAll("[data-overlay-key]")].map((el) => el.textContent)).toEqual(["A", "2"]);
    expect(host.querySelector("[data-ui-sample=\"对话框\"] .rounded-dialog")).not.toBeNull();
    expect(host.querySelectorAll("[data-face]").length).toBeGreaterThanOrEqual(9);
    expect(host.querySelector("[data-ui-blocked]")?.getAttribute("aria-disabled")).toBe("true");
    // The sample dialog shows the caller's Esc next to the shell's scrim cancel (review 2026-12-18 r2).
    const open = [...host.querySelectorAll("button")].find((b) => b.textContent === "打开对话框")!;
    act(() => open.click());
    const shell = document.querySelector("[data-dialog-shell]")!;
    expect(shell).not.toBeNull();
    act(() => { (document.activeElement ?? shell).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(document.querySelector("[data-dialog-shell]")).toBeNull();
  }, 60_000); // the first import pulls Avatar and its portrait tables
});

