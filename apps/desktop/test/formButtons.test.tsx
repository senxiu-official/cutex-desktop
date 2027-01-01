// @vitest-environment jsdom
// UI audit P0-1 (settings S1 / S3): the settings base buttons hand over to the shared ones.
// - Button: the shared faces (btn), `type="button"` by default, `title` as an app tip, `danger` / `size`, and a `reason`
//   that says why it cannot act (ReasonButton: aria-disabled, tip, a press runs onBlocked, never onClick);
// - IconButton / ResetButton: app tips, not native ones; IconButton and HintAction take a reason too;
// - ArmedRemove: the shared ArmedButton — the first press arms the same button at the same size, the second removes;
// - ErrorNote: an optional 重试; Notice: warn text on the text role.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../src/renderer/src/i18n";
import { ArmedRemove, Button, ErrorNote, HintAction, IconButton, Notice, ResetButton } from "../src/renderer/src/components/settings/Form";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, host: HTMLDivElement;
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const show = (node: ReactNode) => act(() => root.render(h(I18nProvider, null, node)));
/** createElement without the overload typing (props checked by the components at run time). */
const el = (type: unknown, props: object | null, ...children: ReactNode[]) => h(type as (p: object) => ReactNode, props, ...children);
const one = () => host.querySelector<HTMLButtonElement>("button")!;

describe("settings base buttons (UI audit P0-1)", () => {
  it("Button: shared face, type button, app tip, danger and size", () => {
    show(el(Button, { title: "说明", danger: true, size: "sm", onClick: () => {} }, "删除"));
    const b = one();
    expect(b.type).toBe("button");
    expect(b.hasAttribute("title")).toBe(false);
    expect(b.dataset.tip).toBe("说明");
    expect(b.className).toMatch(/\bh-6\b/);
    expect(b.className).toMatch(/text-danger-text/);
  });

  it("Button with a reason says why and never runs its action", () => {
    const onClick = vi.fn(), onBlocked = vi.fn();
    show(el(Button, { reason: "先选择目录", onClick, onBlocked }, "保存"));
    const b = one();
    expect(b.disabled).toBe(false);
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.dataset.tip).toBe("先选择目录");
    act(() => b.click());
    expect(onClick).not.toHaveBeenCalled();
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it("IconButton and ResetButton use app tips; IconButton and HintAction take a reason", () => {
    show(el("div", null, el(IconButton, { label: "刷新", onClick: () => {} }, "↻"), el(ResetButton, { title: "恢复默认", onClick: () => {} })));
    const [icon, reset] = [...host.querySelectorAll<HTMLButtonElement>("button")];
    for (const b of [icon!, reset!]) expect(b.hasAttribute("title")).toBe(false);
    expect([icon!.dataset.tip, icon!.getAttribute("aria-label")]).toEqual(["刷新", "刷新"]);
    expect([reset!.dataset.tip, reset!.getAttribute("aria-label")]).toEqual(["恢复默认", "恢复默认"]);

    const run = vi.fn();
    show(el("div", null, el(IconButton, { label: "移除", reason: "正在使用，不能移除", onClick: run }, "×"), el(HintAction, { reason: "先连接主机", onClick: run }, "恢复官方地址")));
    for (const b of host.querySelectorAll<HTMLButtonElement>("button")) {
      expect(b.getAttribute("aria-disabled")).toBe("true");
      act(() => b.click());
    }
    expect(run).not.toHaveBeenCalled();
    expect([...host.querySelectorAll<HTMLButtonElement>("button")].map((b) => b.dataset.tip)).toEqual(["正在使用，不能移除", "先连接主机"]);
  });

  it.each([
    ["icon", undefined],
    ["label", "删除方案"],
  ])("ArmedRemove (%s): the first press arms the same button at the same size; the second removes", (_kind, label) => {
    const onRemove = vi.fn();
    show(el(ArmedRemove, { title: "删除", label, armedLabel: "再左键点击一次删除", onRemove }));
    const b = one();
    const size = b.className.match(/\b(h-\d+|size-\d+)\b/g);
    act(() => b.click());
    expect(one()).toBe(b);
    expect(b.dataset.armed).toBe("true");
    expect(b.className.match(/\b(h-\d+|size-\d+)\b/g)).toEqual(size);
    expect(b.getAttribute("aria-label")).toBe("再左键点击一次删除");
    expect(onRemove).not.toHaveBeenCalled();
    act(() => b.click());
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("ArmedRemove with a reason never arms", () => {
    const onRemove = vi.fn();
    show(el(ArmedRemove, { title: "删除", reason: "主机离线，暂不能删除", onRemove }));
    act(() => one().click());
    act(() => one().click());
    expect(one().dataset.armed).toBeUndefined();
    expect(one().dataset.tip).toBe("主机离线，暂不能删除");
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("a busy spell ends the confirmation: enabled again, the next click only arms (review P0-1 P2)", () => {
    const onRemove = vi.fn();
    const at = (disabled: boolean) => show(el(ArmedRemove, { title: "删除", armedLabel: "再左键点击一次删除", disabled, onRemove }));
    at(false);
    act(() => one().click());
    expect(one().dataset.armed).toBe("true");
    at(true);
    at(false);
    expect(one().dataset.armed).toBeUndefined();
    act(() => one().click());
    expect(onRemove).not.toHaveBeenCalled();
    expect(one().dataset.armed).toBe("true");
    act(() => one().click());
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["icon", undefined],
    ["label", "删除方案"],
  ])("ArmedRemove (%s) busy with a reason: busy wins — natively disabled, no onBlocked (review P0-1 P3)", (_kind, label) => {
    const onRemove = vi.fn(), onBlocked = vi.fn();
    show(el(ArmedRemove, { title: "删除", label, reason: "主机离线，暂不能删除", disabled: true, onBlocked, onRemove }));
    expect(one().disabled).toBe(true);
    act(() => one().click());
    expect(onBlocked).not.toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
    show(el(ArmedRemove, { title: "删除", label, reason: "主机离线，暂不能删除", onBlocked, onRemove }));
    expect(one().disabled).toBe(false);
    act(() => one().click());
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it("ErrorNote offers 重试 when given one; Notice warns on the text role", () => {
    const retry = vi.fn();
    show(el("div", null, el(ErrorNote, { onRetry: retry }, "读取失败"), el(Notice, null, "需要重启")));
    const note = host.querySelector<HTMLElement>("[role=alert]")!;
    expect(note.className).toContain("text-danger-text");
    act(() => note.querySelector<HTMLButtonElement>("[data-error-retry]")!.click());
    expect(retry).toHaveBeenCalledTimes(1);
    const notice = [...host.querySelectorAll("p")].find((p) => p.textContent === "需要重启")!;
    expect(notice.className).toMatch(/\btext-warn-text\b/);
  });
});
