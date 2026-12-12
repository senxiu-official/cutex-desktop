// @vitest-environment jsdom
// ChatGPT Shelf refused (owner 2026-12-10: 「这是我打开的，跟我说不允许」, 「整个 ChatGPT shelf 都不行，whatsapp 还正常」): a new site tab
// reserved its key in the current 浏览器身份 (the owner's was 「ANU」) but mounts in 「个人」, so main refused it as another
// identity's tab (permission_denied, 「未获准操作此标签」). A site tab now reserves in 「个人」 whatever identity is current, and
// a saved site tab main refuses that way gets one fresh 「个人」 key (old key closed) instead of staying stuck.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostsState } from "../src/shared/hosts";

const fakes = vi.hoisted(() => {
  const pending = () => new Promise<never>(() => {});
  const hostApi = { open: vi.fn(pending as (...args: unknown[]) => Promise<never>), close: vi.fn(async (_key: string) => {}), list: vi.fn(async () => []), navigate: vi.fn(pending), back: vi.fn(pending), forward: vi.fn(pending),
    reload: vi.fn(pending), stop: vi.fn(pending), holdReady: vi.fn(async () => {}), releaseLease: vi.fn(async () => {}), setZoom: vi.fn(async () => {}),
    rememberView: vi.fn(async () => {}), restoreView: vi.fn(async () => {}), viewMemory: vi.fn(async () => ({ pid: null, privateMB: null, pressure: false })),
    reserveOwnerTab: vi.fn(async (_identity: string) => ({ tabKey: "6f1c1a52-0b44-4c3e-9a49-1f6d3b1f7a10" })) };
  const browser = { setEnabled: vi.fn(async () => {}), forHost: vi.fn((_host: string) => hostApi), subscribe: vi.fn(() => () => {}) };
  return { hostApi, browser, state: { hosts: null as HostsState | null }, bridge: { browser: browser as typeof browser | undefined, api: { openExternal: vi.fn() } } };
});
vi.mock("../src/renderer/src/bridge", () => ({ bridge: fakes.bridge }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/modules/react", () => ({ useModulePref: (_id: string, _key: string, fallback: unknown) => [fallback, vi.fn()] }));
vi.mock("../src/renderer/src/store", () => ({
  sidebarOf: () => null,
  useApp: Object.assign((select: (state: typeof fakes.state) => unknown) => select(fakes.state), { getState: () => fakes.state, subscribe: () => () => {} }),
}));

import { browserCache } from "../src/renderer/src/modules/browser/browserCache";
import { browserActivation } from "../src/renderer/src/modules/browser/activation";
import { BrowserBody } from "../src/renderer/src/modules/browser/BrowserBody";
import { BROWSER_TAB, SITE_TAB, type BrowserState } from "../src/renderer/src/modules/browser/browserState";
import { useBrowserIdentities } from "../src/renderer/src/modules/browser/identities";
import type { SideBodyProps } from "../src/renderer/src/modules/slots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: { root: Root; el: HTMLElement }[] = [];
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

beforeEach(() => {
  vi.clearAllMocks();
  fakes.state = { hosts: { active: "local", hosts: [{ id: "local", conn: { epoch: "epoch-a" } }] } as never };
  browserCache.clear();
  browserActivation.complete(browserActivation.begin());
  // The owner's current 浏览器身份 is not 「个人」.
  useBrowserIdentities.setState({ state: { current: "3eaeaa8547a449a1f471bae65873bb86", identities: [{ id: "default", name: "个人" }, { id: "3eaeaa8547a449a1f471bae65873bb86", name: "ANU" }] } } as never);
});
afterEach(() => { for (const { root, el } of roots.splice(0)) { act(() => root.unmount()); el.remove(); } useBrowserIdentities.setState({ state: null } as never); });

function mount(kind: string, state: Partial<BrowserState>) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  roots.push({ root, el });
  const setState = vi.fn();
  const props = { hostId: "local", sessionId: null, instance: { id: "side-1", kind, binding: { kind: "host", hostId: "local" }, state: { url: "https://chatgpt.com/", title: "", tabKey: "", ...state }, pinned: true },
    setState, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: vi.fn(), open: vi.fn(), keepMounted: () => true, held: false, keep: vi.fn() } as unknown as SideBodyProps<BrowserState>;
  act(() => root.render(h(BrowserBody, props)));
  return { setState, el };
}

describe("site-locked tabs live in 「个人」", () => {
  it("a new ChatGPT Shelf tab reserves its key in 「个人」 even when another identity is current", async () => {
    mount(SITE_TAB, { site: "chatgpt", newOwner: true, tabKey: "0d2c7e1e-6a7b-4f0e-8c1d-2b3a4c5d6e7f" });
    await flush();
    expect(fakes.hostApi.reserveOwnerTab).toHaveBeenCalledWith("default");
  });

  it("an ordinary new tab still reserves in the current identity", async () => {
    mount(BROWSER_TAB, { url: "https://example.com/", newOwner: true, tabKey: "0d2c7e1e-6a7b-4f0e-8c1d-2b3a4c5d6e7f" });
    await flush();
    expect(fakes.hostApi.reserveOwnerTab).toHaveBeenCalledWith("3eaeaa8547a449a1f471bae65873bb86");
  });

  it("a saved site tab main refuses as another identity's gets one fresh key; the old one is closed", async () => {
    const old = "11111111-2222-4333-8444-555555555555";
    fakes.hostApi.open.mockImplementation(async () => { throw Object.assign(new Error("permission_denied"), { code: "permission_denied" }); });
    const { setState } = mount(SITE_TAB, { site: "chatgpt", tabKey: old });
    await flush();
    expect(fakes.hostApi.close).toHaveBeenCalledWith(old);
    expect(setState).toHaveBeenCalledWith(expect.objectContaining({ site: "chatgpt", newOwner: true }));
    expect(fakes.hostApi.reserveOwnerTab).toHaveBeenCalledWith("default");
  });

  it("an ordinary tab's permission refusal is shown as before (no re-key)", async () => {
    const old = "11111111-2222-4333-8444-555555555555";
    fakes.hostApi.open.mockImplementation(async () => { throw Object.assign(new Error("permission_denied"), { code: "permission_denied" }); });
    const { setState, el } = mount(BROWSER_TAB, { url: "https://example.com/", tabKey: old });
    await flush();
    expect(fakes.hostApi.close).not.toHaveBeenCalledWith(old);
    expect(setState).not.toHaveBeenCalledWith(expect.objectContaining({ newOwner: true }));
    // The owner's own tab: the real reason and the raw code, not 「请先明确授予控制」.
    const alert = el.querySelector("[role=alert]")?.textContent ?? "";
    expect(alert).toContain("browser.error.ownerPermission");
    expect(alert).toContain("permission_denied");
    expect(alert).not.toContain('"browser.error.permission"');
  });
});
