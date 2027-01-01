// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ bridge: {}, api: {}, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
import { Button, SettingsGroup, SubPageRow } from "../src/renderer/src/components/settings/Form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (node: ReactNode) => act(() => root.render(node));

// Owner 2026-12-23: in 设置 › 账号 「视为同一服务 · [桌面应用] 恢复默认顺序」 read as if the marker belonged to the next button.
it("puts a toolbar button's scope marker right after it, as an icon with an app tip", () => {
  render(h("div", null,
    h(SettingsGroup, { agents: "none", source: "local", children: h(Button, { onClick: () => {}, children: "Same service" }) }),
    h(SettingsGroup, { agents: "none", source: "local", children: h(Button, { onClick: () => {}, children: "New account" }) }),
  ));
  const groups = host.querySelectorAll<HTMLElement>("[data-settings-group-button]");
  expect(host.querySelectorAll("[data-scope-icon]")).toHaveLength(2);
  expect(groups).toHaveLength(2);
  for (const group of groups) {
    const [button, ...rest] = Array.from(group.children);
    expect(button?.tagName).toBe("BUTTON");
    const chip = group.querySelector<HTMLElement>("[data-scope-icon]");
    if (!chip) continue;
    expect(rest.some((el) => el.contains(chip))).toBe(true);
    expect(chip.textContent).toBe("");
    expect(chip.getAttribute("data-tip")).toBeTruthy();
    expect(chip.getAttribute("aria-label")).toBe(chip.getAttribute("data-tip"));
  }
});

// Review of 4e9fff642: a second button (变更 · 撤销) or a dialog goes with the lead; the markers follow all of them.
it("puts the markers after the group's last button, not between two buttons", () => {
  render(h("div", null,
    h(SettingsGroup, { agents: "none", source: "host", children: [h("button", { type: "button", key: "c" }, "Change"), h("button", { type: "button", key: "r" }, "Revoke"), h("div", { "data-dialog": "", key: "d" })] }),
  ));
  const group = host.querySelector<HTMLElement>("[data-settings-group-button]")!;
  const [inner, marker] = Array.from(group.children);
  // The buttons keep a toolbar's spacing between them (review r2: 改权限 · 撤销 at 2px read as one control).
  expect(inner?.hasAttribute("data-settings-group-parts")).toBe(true);
  expect(inner?.className.split(" ")).toContain("gap-1.5");
  expect(Array.from(inner!.children).map((el) => el.textContent)).toEqual(["Change", "Revoke", ""]);
  // The markers follow the last of them, tight.
  expect(marker?.querySelector("[data-scope-icon]") ?? (marker?.hasAttribute("data-scope-icon") ? marker : null)).not.toBeNull();
  expect(group.className.split(" ")).toContain("gap-0.5");
});

// A read-only or navigation group has no markers: its button keeps the plain wrapper, so its own negative margins and
// shrinking stay as they were (the account card's model name, 用量's 补上价格 in a narrow window).
it("leaves read-only, navigation and sub-page groups unwrapped", () => {
  render(h("div", null,
    h(SettingsGroup, { agents: "none", source: "host", readOnly: true, children: h("button", { type: "button", className: "-mx-1 max-w-full truncate px-1" }, "Sonnet") }),
    h(SettingsGroup, { agents: "none", source: "local", navigation: true, children: h("button", { type: "button", className: "shrink-0" }, "Add prices") }),
    h(SubPageRow, { title: "More", onOpen: () => {} }),
  ));
  expect(host.querySelector("[data-settings-group-button]")).toBeNull();
  for (const b of host.querySelectorAll("button")) expect(b.parentElement?.className).toBe("contents");
});

it("the wrapper shrinks as its button did", () => {
  render(h("div", null,
    h(SettingsGroup, { agents: "none", source: "host", children: h("button", { type: "button", className: "shrink-0 px-2" }, "Fixed") }),
    h(SettingsGroup, { agents: "none", source: "host", children: h("button", { type: "button", className: "min-w-0 truncate" }, "Truncates") }),
    h(SettingsGroup, { agents: "none", source: "host", children: h("button", { type: "button" }, "Plain") }),
  ));
  const [fixed, truncates, plain] = Array.from(host.querySelectorAll<HTMLElement>("[data-settings-group-button]")).map((el) => el.className.split(" "));
  expect(fixed).toContain("shrink-0");
  expect(fixed).not.toContain("min-w-0");
  expect(truncates).toContain("min-w-0");
  expect(plain).not.toContain("min-w-0");
  expect(plain).not.toContain("shrink-0");
});
