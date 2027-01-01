// @vitest-environment jsdom
// 设置 › 浏览器 › 浏览器身份 as a long list (长列表 batch 1, docs/ui/long-list.md §0): the card shows 原始 first and the
// next by name, 5 in all, with 「全部（M）›」; the sub-page 全部浏览器身份 lists every identity with a filter.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserIdentityView } from "../src/shared/browserIdentity";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {}, browser: { identities: {} } }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/stopIdle", () => ({ hostLabel: (id: string) => id }));
vi.mock("../src/renderer/src/modules/browser/BrowserSettings", () => ({ BrowserSitePermissionSettings: () => null }));
vi.mock("../src/renderer/src/modules/browser/identityMenus", () => ({ openIdentityHistory: () => {}, openIdentityPage: () => {}, openIdentityPasswords: () => {} }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { useBrowserIdentities } from "../src/renderer/src/modules/browser/identities";
import { BrowserIdentitiesSection } from "../src/renderer/src/modules/browser/IdentitySettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const identity = (id: string, name: string, isDefault = false): BrowserIdentityView => ({
  id, name, color: "teal", initial: name[0]!, isDefault, createdAt: 0, updatedAt: 0, revision: 1, hosts: [], openTabs: 0,
  access: { assistants: "none", chosen: [], directors: false, confirmSends: true },
});
// Out of order on purpose: 原始 first, then by name as read (Work 2 before Work 10).
const VIEWS = [identity("w10", "Work 10"), identity("w2", "Work 2"), identity("orig", "Original", true), identity("a", "Alpha"), identity("z", "Zeta"), identity("w1", "Work 1"), identity("m", "Mail")];

let root: Root | null = null;
let box: HTMLDivElement;
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); }); };
const rows = () => [...box.querySelectorAll<HTMLElement>("[data-identity-row]")].map((el) => el.dataset.identityRow);
async function mount(all: boolean) {
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  await act(async () => { root!.render(h(I18nProvider, null, h(BrowserIdentitiesSection, { all }))); });
  await settle();
}
beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  useBrowserIdentities.setState({ supported: true, state: { identities: VIEWS, current: "orig" } });
});
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; });

describe("浏览器身份, long", () => {
  it("the card: 原始 first, then by name, 5 of 7, and 全部（7）", async () => {
    await mount(false);
    expect(rows()).toEqual(["orig", "a", "m", "w1", "w2"]);
    expect(box.querySelector("[data-list-preview]")?.getAttribute("data-list-preview")).toBe("7");
    expect(box.querySelector("[data-settings-subpage]")?.textContent).toContain("全部（7）");
  });
  it("the sub-page: every identity, and the filter finds one by name", async () => {
    await mount(true);
    expect(rows()).toEqual(["orig", "a", "m", "w1", "w2", "w10", "z"]);
    const input = box.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "work 1"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(rows()).toEqual(["w1", "w10"]);
  });
});
