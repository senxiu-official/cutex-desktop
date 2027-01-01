// @vitest-environment jsdom
// The picker trigger shrinks with its bar (2026-12-05, a PA conversation's Shelf 项目 page following it): the face
// 「cutex-desktop（自动）」 ran under the folded 「› 概览 ⌄」 crumb because a <button> in a block wrapper is as wide as its
// content. The wrapper is a flex container, so the trigger is a flex item that can shrink and the name truncates.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { PickerMenu } from "../src/renderer/src/components/PickerMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = "";
});

it("the trigger is a shrinkable flex item of its wrapper", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(h(PickerMenu, { face: h("span", { className: "min-w-0 truncate" }, "cutex-desktop"), label: "切换项目", sections: [], attrs: { "data-picker": "" } })));
  const button = host.querySelector<HTMLButtonElement>("[data-picker]")!;
  const wrapper = button.parentElement!;
  expect(wrapper.classList.contains("flex")).toBe(true);
  expect(wrapper.classList.contains("min-w-0")).toBe(true);
  expect(button.classList.contains("min-w-0")).toBe(true);
  act(() => root.unmount());
});
