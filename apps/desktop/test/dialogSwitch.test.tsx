// @vitest-environment jsdom
// The confirm / prompt dialog's on/off choice is a switch (「同时归档主管 / 成员」…; review 2026-12-23 of
// feat/toggle-sweep-2). Enter while the switch (or its (i)) has the focus belongs to that control: it does not confirm
// the dialog with the old value. The detail under the switch (「归档会中断当前回合」…) is its description. One press on
// the switch or its text toggles once and the value goes back through `check.checked`; the (i) does not toggle; 取消
// resolves false.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Overlays } from "../src/renderer/src/components/Overlays";
import { closeDialog, confirmDialog, type DialogCheck } from "../src/renderer/src/lib/contextMenu";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (state: unknown) => unknown) => select({ notify: vi.fn() }) }));
vi.mock("../src/renderer/src/components/AgentMentionChip", () => ({ AgentMentionChip: () => null }));
vi.mock("../src/renderer/src/components/AgentInfoDialog", () => ({ AgentInfoDialog: () => null }));
vi.mock("../src/renderer/src/components/StopIdleDialog", () => ({ StopIdleDialog: () => null }));
vi.mock("../src/renderer/src/components/FolderBrowser", () => ({ FolderBrowser: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const BUSY = "它正在执行任务，归档会中断当前回合并停止运行时\n其他成员保持原样";
let node: HTMLDivElement; let root: Root;
beforeEach(() => {
  node = document.body.appendChild(document.createElement("div"));
  root = createRoot(node);
  act(() => root.render(h(Overlays)));
});
afterEach(() => { act(() => { closeDialog(); root.unmount(); }); node.remove(); });

async function open(check: DialogCheck) {
  const settled = vi.fn();
  act(() => { void confirmDialog("Archive the project?", true, undefined, check).then(settled); });
  await act(async () => { await Promise.resolve(); });
  const sw = document.querySelector<HTMLButtonElement>("[data-dialog-check] [role=switch]")!;
  return { settled, sw };
}
const key = (target: EventTarget, k = "Enter") => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: k, code: k });
  act(() => target.dispatchEvent(event));
  return event;
};
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

it("Enter on the switch leaves it to the switch: no confirm, default not prevented; the switch then changes the value", async () => {
  const check: DialogCheck = { label: "同时归档主管 Eva", detail: BUSY, checked: true };
  const { settled, sw } = await open(check);
  sw.focus();
  const event = key(sw);
  await flush();
  expect(event.defaultPrevented).toBe(false);
  expect(settled).not.toHaveBeenCalled();
  expect(document.querySelector("[data-dialog-check]")).not.toBeNull();
  // The browser turns that Enter into the button's click (jsdom does not): one click, one change.
  act(() => sw.click());
  expect(sw.getAttribute("aria-checked")).toBe("false");
  expect(check.checked).toBe(false);
  // 确定 then submits the new value.
  act(() => document.querySelector<HTMLButtonElement>("[data-dialog-ok]")!.click());
  await flush();
  expect(settled).toHaveBeenCalledWith(true);
  expect(check.checked).toBe(false);
});

it("Enter elsewhere still confirms (the default button's behaviour is unchanged)", async () => {
  const { settled } = await open({ label: "同时归档主管 Eva", checked: true });
  const event = key(document.querySelector<HTMLButtonElement>("[data-dialog-ok]")!);
  await flush();
  expect(event.defaultPrevented).toBe(true);
  expect(settled).toHaveBeenCalledWith(true);
});

it("the consequence is the switch's description, linked on and off; no dangling reference without a detail", async () => {
  const { sw } = await open({ label: "同时归档主管 Eva", detail: BUSY, checked: true });
  const describedBy = () => document.getElementById(sw.getAttribute("aria-describedby") ?? "")?.textContent;
  expect(sw.getAttribute("aria-label")).toBe("同时归档主管 Eva");
  expect(describedBy()).toContain("归档会中断当前回合");
  act(() => sw.click());
  expect(describedBy()).toContain("归档会中断当前回合");
  act(() => closeDialog());
  const plain = await open({ label: "同时归档成员", info: "跳过的成员恢复时回来", checked: true });
  expect(plain.sw.hasAttribute("aria-describedby")).toBe(false);
});

it("the text toggles once; the (i) does not toggle; 取消 resolves false", async () => {
  const check: DialogCheck = { label: "同时归档成员", info: "跳过的成员恢复时回来", checked: true };
  const { settled, sw } = await open(check);
  const text = document.querySelector<HTMLElement>("[data-dialog-check] span.block")!;
  act(() => text.click());
  expect(sw.getAttribute("aria-checked")).toBe("false");
  expect(check.checked).toBe(false);
  act(() => document.querySelector<HTMLElement>("[data-dialog-check-info]")!.click());
  expect(check.checked).toBe(false);
  const info = document.querySelector<HTMLElement>("[data-dialog-check-info] button, [data-dialog-check-info] [tabindex]");
  if (info) { key(info); await flush(); expect(settled).not.toHaveBeenCalled(); }
  act(() => document.querySelector<HTMLButtonElement>("[data-dialog-cancel]")!.click());
  await flush();
  expect(settled).toHaveBeenCalledWith(false);
});
