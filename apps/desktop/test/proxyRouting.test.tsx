// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProxyLinks } from "../src/renderer/src/components/settings/ProxyLinks";

const openSettings = vi.fn();
const destinations = {
  account: ["profiles", { anchor: "proxy" }],
  host: ["proxy", { anchor: "hostProxy" }],
  desktop: ["proxy", { anchor: "updateProxy" }],
  browser: ["browser", { anchor: "browser-egress" }],
} as const;
const browser = { item: { page: "browser" }, mode: "show" };
const pages = [{ item: { page: "profiles" }, mode: "show" }, { item: { page: "proxy" }, mode: "show" }, browser];

vi.mock("../src/renderer/src/modules/react", () => ({ useSlot: () => pages }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ openSettings }) } }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({ TextLink: "button" }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

it("each proxy editor links to the other three, skipping unavailable settings pages", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const div = document.createElement("div");
  const root = createRoot(div);
  try {
    for (const from of Object.keys(destinations) as (keyof typeof destinations)[]) {
      act(() => root.render(h(ProxyLinks, { from })));
      openSettings.mockClear();
      div.querySelectorAll("button").forEach(button => button.click());
      const other = Object.entries(destinations).filter(([key]) => key !== from).map(([, target]) => target);
      expect(openSettings.mock.calls).toHaveLength(3);
      expect(openSettings.mock.calls).toEqual(expect.arrayContaining(other));
    }
    browser.mode = "hide";
    act(() => root.render(h(ProxyLinks, { from: "account" })));
    expect(div.querySelectorAll("button")).toHaveLength(2);
    expect(div.textContent).not.toContain("proxy.routes.browser");
  } finally {
    browser.mode = "show";
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
