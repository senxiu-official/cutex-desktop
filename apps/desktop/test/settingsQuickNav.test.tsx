// @vitest-environment jsdom
// 快捷导航 on screen (owner 2026-12-28): the page and 要做的事 above the settings search results show the same rows
// (lib/quickNavView) — ↑ / ↓ / Enter through both parts, questions that expand in place, and why a row is greyed.
import { act, createElement as h, createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  docs: [] as unknown[],
  statuses: new Map<string, unknown>(),
  known: true,
  owner: true,
  accounts: [] as string[] | null,
  openPage: vi.fn(),
  reveal: vi.fn(),
}));
const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t, locale: "zh-CN" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({
  ...(await original<object>()),
  useSlot: (slot: string) => (slot === "main.page" ? [{ mode: "show", item: { id: "projects.page" } }] : []),
  useModuleStatuses: () => fx.statuses,
}));
vi.mock("../src/renderer/src/modules/app", async (original) => ({
  ...(await original<object>()),
  services: { ui: { openPage: fx.openPage } },
  appModules: () => ({ modules: [{ id: "storage", titleKey: "module.storage", contributes: { "settings.page": [{ page: "storage", sections: [{ anchor: "storage-cleanup" }] }] } }] }),
}));
vi.mock("../src/renderer/src/lib/settingsSearchView", async (original) => ({ ...(await original<object>()), useSettingsSearchIndex: () => fx.docs, requestSettingsReveal: fx.reveal }));
vi.mock("../src/renderer/src/lib/settingsGateView", async (original) => ({ ...(await original<object>()), useSettingsGateTarget: () => ({ host: { featuresKnown: fx.known }, access: { isOwner: fx.owner } }) }));
vi.mock("../src/renderer/src/lib/settingsHost", async (original) => ({ ...(await original<object>()), useSettingsHost: () => "local" }));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({ ...(await original<object>()), useHostScope: () => ({ multi: false, hosts: [], showHostMarks: false, host: () => ({ id: "local", label: "EVA", indicator: { status: "connected" } }) }) }));
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({ ...(await original<object>()), loadProfileList: async () => (fx.accounts ? { profiles: fx.accounts.map((name) => ({ name })) } : null) }));

const { QuickNavPage } = await import("../src/renderer/src/components/settings/QuickNavPage");
const { SettingsSearchResults } = await import("../src/renderer/src/components/Settings");
const { QUICK_NAV_CLOSED, useQuickNavOpen, QUICK_NAV_ACCOUNTS } = await import("../src/renderer/src/lib/quickNavView");
const { useApp } = await import("../src/renderer/src/store");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tx = (s: string) => ({ current: s, other: s });
const doc = (page: string, title: string, anchor: string | null = null, section: string | null = null, disabled: string | null = null) =>
  ({ page, pageOrder: 0, pageTitle: tx(title), anchor, sectionTitle: section ? tx(section) : null, keywords: [], disabled });
const DOCS = [
  doc("storage", "存储"), doc("storage", "存储", "storage-cleanup", "清理"),
  doc("proxy", "网络代理"), doc("proxy", "网络代理", "proxy.host", "主机代理"), doc("proxy", "网络代理", "proxy.update", "桌面下载"),
  doc("profiles", "账号"), doc("profiles", "账号", "profile-proxy", "代理"),
  doc("browser", "浏览器"), doc("browser", "浏览器", "browser-egress", "出口"),
];

let box: HTMLDivElement;
let root: Root;
const openSettings = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  Object.assign(fx, { docs: DOCS, statuses: new Map(), known: true, owner: true, accounts: ["Amber", "Rei"] });
  vi.clearAllMocks();
  useQuickNavOpen.setState(QUICK_NAV_CLOSED);
  useApp.setState({ openSettings } as never);
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const show = async (node: ReactNode) => act(async () => root.render(node));
const row = (id: string) => box.querySelector<HTMLButtonElement>(`[data-quick-nav="${id}"]`);
const press = async (id: string) => act(async () => row(id)!.click());

describe("the page", () => {
  it("a direct thing opens its page and shows the card", async () => {
    await show(h(QuickNavPage));
    await press("disk");
    expect(openSettings.mock.calls[0]![0]).toBe("storage");
    expect(fx.reveal).toHaveBeenCalledWith("storage-cleanup");
  });

  it("a question expands in place; the answer about one account lists the accounts and goes to that account's card", async () => {
    await show(h(QuickNavPage));
    expect(row("proxy/host")).toBeNull();
    await press("proxy");
    expect(row("proxy")!.getAttribute("aria-expanded")).toBe("true");
    expect(openSettings).not.toHaveBeenCalled();
    await press("proxy/account");
    await press("proxy/account/account:Rei");
    expect(openSettings).toHaveBeenCalledWith("profiles", { profile: "Rei", anchor: "proxy" });
    await press("proxy");
    expect(row("proxy/host")).toBeNull();
  });

  it("more accounts than fit end in 全部; none, or a failed read, says so with a way on", async () => {
    fx.accounts = Array.from({ length: QUICK_NAV_ACCOUNTS + 3 }, (_, i) => `a${i}`);
    useQuickNavOpen.setState({ intent: "proxy", answer: "account" });
    await show(h(QuickNavPage));
    expect(box.querySelectorAll('[data-quick-nav^="proxy/account/account:"]')).toHaveLength(QUICK_NAV_ACCOUNTS);
    expect(row("proxy/account/all")!.textContent).toContain(`"n":${QUICK_NAV_ACCOUNTS + 3}`);
    for (const [accounts, id] of [[[], "new"], [null, "retry"]] as const) {
      act(() => root.unmount());
      root = createRoot(box);
      fx.accounts = accounts as string[] | null;
      await show(h(QuickNavPage));
      expect(row(`proxy/account/${id}`), id).not.toBeNull();
    }
  });
});

describe("why a row is greyed", () => {
  const reason = (id: string) => row(id)!.getAttribute("data-disabled-reason");
  const without = () => DOCS.filter((d) => d.page !== "storage");

  it("the module is off: named, and a press leads to its switch", async () => {
    fx.docs = without();
    fx.statuses = new Map([["storage", { state: { kind: "disabled" } }]]);
    await show(h(QuickNavPage));
    expect(reason("disk")).toBe(t("quickNav.off.module", { module: "module.storage" }));
    await press("disk");
    expect(openSettings).toHaveBeenCalledWith("modules");
    expect(fx.reveal).toHaveBeenCalledWith("module-storage");
  });

  it("the host is not read yet, its settings are its owner's, or it is too old — in that order", async () => {
    fx.docs = without();
    Object.assign(fx, { known: false, owner: false });
    const texts: (string | null)[] = [];
    for (const change of [{}, { known: true }, { owner: true }]) {
      Object.assign(fx, change);
      act(() => root.unmount());
      root = createRoot(box);
      await show(h(QuickNavPage));
      texts.push(reason("disk"));
    }
    expect(texts).toEqual(["quickNav.off.waiting", "users.access.notOwnerSettings", "quickNav.off.unsupported"].map((k) => t(k, { host: "EVA" })));
    await press("disk");
    expect(openSettings).not.toHaveBeenCalled();
  });

  it("the card's own reason from the search index is passed on", async () => {
    fx.docs = [...without(), doc("storage", "存储"), doc("storage", "存储", "storage-cleanup", "清理", "需要升级 cutex")];
    await show(h(QuickNavPage));
    expect(reason("disk")).toBe("需要升级 cutex");
  });

  it("an answer whose card this desktop app cannot show is greyed and goes nowhere", async () => {
    fx.docs = DOCS.map((d) => (d.anchor === "browser-egress" ? { ...d, disabled: "当前桌面应用不支持固定出口" } : d));
    await show(h(QuickNavPage));
    await press("proxy");
    expect(reason("proxy/browser")).toBe("当前桌面应用不支持固定出口");
    await press("proxy/browser");
    expect(openSettings).not.toHaveBeenCalled();
    expect(reason("proxy/host")).toBeNull();
  });
});

describe("settings search", () => {
  let input: HTMLInputElement;
  const search = async (query: string) => {
    const ref = createRef<HTMLInputElement>();
    await show(h("div", null, h("input", { ref }), h(SettingsSearchResults, { query, input: ref, current: "general" })));
    input = box.querySelector("input")!;
  };
  const key = async (k: string) => act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
  const options = () => [...box.querySelectorAll<HTMLElement>("[role=option]")];
  const active = () => options().findIndex((o) => o.getAttribute("aria-selected") === "true");

  it("things to do come first; ↓ goes on into the settings and Enter opens the selected one", async () => {
    await search("代理");
    const things = box.querySelectorAll("[data-quick-nav-matches] [role=option]").length;
    expect(things).toBeGreaterThan(0);
    expect(options().length).toBeGreaterThan(things);
    for (let i = 0; i < things; i++) await key("ArrowDown");
    // 「代理」 may be an exact setting name: whichever row it starts on, ↓ reaches the settings and never leaves the list.
    expect(active()).toBeGreaterThanOrEqual(things);
    await key("Enter");
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it("Enter expands a question, ↓ walks its answers, Enter opens one", async () => {
    await search("挂梯子才能上网怎么办");
    expect(active()).toBe(0);
    await key("Enter");
    expect(options()[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(openSettings).not.toHaveBeenCalled();
    await key("ArrowDown");
    expect(active()).toBe(1);
    await key("Enter");
    expect(openSettings.mock.calls[0]![0]).toBe("proxy");
    expect(fx.reveal).toHaveBeenCalledWith("proxy.host");
  });

  it("↓ passes over a greyed answer that nothing here can put right", async () => {
    fx.docs = DOCS.filter((d) => d.anchor !== "proxy.host");
    await search("挂梯子才能上网怎么办");
    await key("Enter");
    expect(options()[1]!.getAttribute("aria-disabled")).toBe("true");
    await key("ArrowDown");
    expect(active()).toBe(2);
  });

  it("a new query folds the question", async () => {
    await search("挂梯子才能上网怎么办");
    await key("Enter");
    await search("硬盘满了");
    expect(options().some((o) => o.getAttribute("aria-expanded") === "true")).toBe(false);
    await key("Enter");
    expect(fx.reveal).toHaveBeenCalledWith("storage-cleanup");
  });
});
