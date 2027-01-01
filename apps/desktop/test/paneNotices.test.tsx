// @vitest-environment jsdom
// 窗格提示条 (UI audit P1-10, components/PaneNotices): one look for a pane's notices, and at most two at once — the rest
// fold into 「另有 N 条提示」 and stay mounted. A browser tab could stack up to ten lines under its address row.
import { act, createElement as h, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserOwnerNoticeView, BrowserTabView } from "../src/shared/browser";
import type { HostsState } from "../src/shared/hosts";

const fakes = vi.hoisted(() => {
  const pending = () => new Promise<never>(() => {});
  const hostApi = { open: vi.fn(pending), close: vi.fn(async () => {}), list: vi.fn(async () => []), navigate: vi.fn(pending), back: vi.fn(pending), forward: vi.fn(pending),
    reload: vi.fn(pending), stop: vi.fn(pending), holdReady: vi.fn(async () => {}), releaseLease: vi.fn(async () => {}), setZoom: vi.fn(async () => {}),
    openBlockedNavigation: vi.fn(async (_tabKey: string, _id: string) => {}), openOwnerNotice: vi.fn(async (_tabKey: string, _id: string) => {}) };
  const browser = { setEnabled: vi.fn(async () => {}), forHost: vi.fn((_host: string) => hostApi), subscribe: vi.fn(() => () => {}) };
  return { hostApi, browser, state: { hosts: null as HostsState | null }, bridge: { browser: browser as typeof browser | undefined, api: { openExternal: vi.fn() } } };
});
vi.mock("../src/renderer/src/bridge", () => ({ bridge: fakes.bridge }));
vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: string, vars?: Record<string, unknown>) => vars ? `${key}(${Object.values(vars).join(",")})` : key;
  return { useI18n: () => ({ t }), translate: t };
});
vi.mock("../src/renderer/src/modules/react", () => ({ useModulePref: (_id: string, _key: string, fallback: unknown) => [fallback, vi.fn()] }));
vi.mock("../src/renderer/src/store", () => ({
  sidebarOf: () => null,
  useApp: Object.assign((select: (state: typeof fakes.state) => unknown) => select(fakes.state), { getState: () => fakes.state, subscribe: () => () => {} }),
}));


(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const view = (over: Partial<BrowserTabView> = {}): BrowserTabView => ({ hostId: "local", guestId: "guest-1", tabKey: "instance-1", pageGeneration: 1, url: "https://10.0.0.1/",
  title: "Page", loading: false, canGoBack: false, canGoForward: false, status: "attached", ...over });
const props = (): SideBodyProps<BrowserState> => ({ hostId: "local", sessionId: null, instance: { id: "scope-local-id", kind: BROWSER_TAB, binding: { kind: "host", hostId: "local" },
  state: { url: "https://10.0.0.1/", title: "Page", tabKey: "instance-1" }, pinned: false }, setState: vi.fn(), visible: true, active: true, mode: "normal", where: "card", revealed: 0,
  close: vi.fn(), open: vi.fn(), keepMounted: vi.fn(() => false), held: false, keep: vi.fn() } as never);
const hosts = (): HostsState => ({ active: "local", hosts: [{ id: "local", conn: { epoch: "epoch" } }] }) as never;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  fakes.state = { hosts: hosts() };
  browserCache.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
const q = (selector: string) => container.querySelector<HTMLElement>(selector);


import { browserCache } from "../src/renderer/src/modules/browser/browserCache";
import { browserActivation } from "../src/renderer/src/modules/browser/activation";
import { BrowserBody } from "../src/renderer/src/modules/browser/BrowserBody";
import { BROWSER_TAB, type BrowserState } from "../src/renderer/src/modules/browser/browserState";
import type { SideBodyProps } from "../src/renderer/src/modules/slots";
import { PaneNotice, PaneNoticePin, PaneNotices, PANE_NOTICES_SHOWN } from "../src/renderer/src/components/PaneNotices";

const el = (type: unknown, props: object | null, ...children: ReactNode[]) => h(type as (p: object) => ReactNode, props, ...children);
const shown = () => [...container.querySelectorAll<HTMLElement>("[data-pane-notice]")].filter((el) => !el.closest("[data-pane-notice-folded]"));

/** A notice with its own state: the count survives folding (it stays mounted). */
function Counter({ id }: { id: string }) {
  const [n, setN] = useState(0);
  return el(PaneNotice, { "data-counter": id, actions: h("button", { type: "button", "data-bump": id, onClick: () => setN(n + 1) }, "+") }, `${id}:${n}`);
}

describe("PaneNotices", () => {
  it("shows two, folds the rest into one row that unfolds and folds again, keeping their state", () => {
    expect(PANE_NOTICES_SHOWN).toBe(2);
    act(() => root.render(h(PaneNotices, null, h(Counter, { key: "a", id: "a" }), null, false, h(Counter, { key: "b", id: "b" }), h(Counter, { key: "c", id: "c" }), h(Counter, { key: "d", id: "d" }))));
    expect(shown().map((el) => el.dataset.counter)).toEqual(["a", "b"]);
    const more = q("[data-pane-notices-more]")!;
    expect(more.textContent).toBe("paneNotices.more(2)");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    act(() => more.click());
    expect(shown().map((el) => el.dataset.counter)).toEqual(["a", "b", "c", "d"]);
    expect(more.textContent).toBe("paneNotices.less");
    act(() => q("[data-bump=c]")!.click());
    act(() => more.click());
    expect(shown().map((el) => el.dataset.counter)).toEqual(["a", "b"]);
    act(() => more.click());
    expect(q("[data-counter=c]")!.textContent).toContain("c:1");
  });
  it("no fold row for two or fewer; nothing at all for none", () => {
    act(() => root.render(h(PaneNotices, null, h(Counter, { key: "a", id: "a" }), h(Counter, { key: "b", id: "b" }))));
    expect(shown()).toHaveLength(2);
    expect(q("[data-pane-notices-more]")).toBeNull();
    act(() => root.render(h(PaneNotices, null, null, false)));
    expect(q("[data-pane-notices]")).toBeNull();
  });
  it("× is an app tip, not a native title; the tone picks the text role", () => {
    const dismiss = vi.fn();
    act(() => root.render(el(PaneNotice, { tone: "danger", onDismiss: dismiss, dismissAttrs: { "data-mine": "" } }, "x")));
    const close = q("[data-pane-notice-dismiss]")!;
    expect(close.hasAttribute("title")).toBe(false);
    expect(close.dataset.tip).toBe("common.close");
    expect(close.hasAttribute("data-mine")).toBe(true);
    expect(q("[data-pane-notice]")!.className).toContain("text-danger-text");
    act(() => close.click());
    expect(dismiss).toHaveBeenCalledOnce();
  });
});

describe("PaneNotices priority and focus (review P1-10 8a2652700)", () => {
  /** A notice with a button and an optional failure line. */
  const N = ({ id, error }: { id: string; error?: string }) => el(PaneNotice, { "data-counter": id, error, actions: h("button", { type: "button", "data-act": id }, "go") }, id);
  const folded = (id: string) => !!q(`[data-counter=${id}]`)!.closest("[data-pane-notice-folded]");

  it("pinned notices always show, first, and take no place of their own in the fold; information fills up to two", () => {
    act(() => root.render(h(PaneNotices, null, el(N, { key: "a", id: "a" }), el(N, { key: "b", id: "b" }), el(PaneNoticePin, { key: "p" }, el(N, { id: "p" })))));
    expect(shown().map((e) => e.dataset.counter)).toEqual(["p", "a"]);
    expect(folded("b")).toBe(true);
    act(() => root.render(h(PaneNotices, null, el(N, { key: "a", id: "a" }), el(PaneNoticePin, { key: "p" }, el(N, { id: "p" })), el(PaneNoticePin, { key: "r" }, el(N, { id: "r" })))));
    expect(shown().map((e) => e.dataset.counter)).toEqual(["p", "r"]);
    expect(q("[data-pane-notices-more]")!.textContent).toBe("paneNotices.more(1)");
  });
  it("a folded notice whose action fails comes out of the fold", () => {
    const list = (error?: string) => h(PaneNotices, null, el(N, { key: "a", id: "a" }), el(N, { key: "b", id: "b" }), el(N, { key: "c", id: "c", error }));
    act(() => root.render(list()));
    expect(folded("c")).toBe(true);
    act(() => root.render(list("打开失败")));
    expect(folded("c")).toBe(false);
    expect(q("[data-counter=c] [data-pane-notice-error]")!.textContent).toBe("打开失败");
  });
  it("the focused notice keeps its line when a pinned one arrives in front", () => {
    const list = (pin: boolean) => h(PaneNotices, null, pin && el(PaneNoticePin, { key: "p" }, el(N, { id: "p" })), el(N, { key: "a", id: "a" }), el(N, { key: "b", id: "b" }));
    act(() => root.render(list(false)));
    const button = q("[data-act=b]") as HTMLButtonElement;
    act(() => button.focus());
    act(() => root.render(list(true)));
    expect(folded("b")).toBe(false);
    expect(document.activeElement).toBe(button);
  });
  it("unfolded notices come after the toggle (Tab goes on into them); the toggle going away hands the focus to the stack", () => {
    const list = (n: number) => h(PaneNotices, null, ...["a", "b", "c", "d"].slice(0, n).map((id) => el(N, { key: id, id })));
    act(() => root.render(list(4)));
    const more = q("[data-pane-notices-more]") as HTMLButtonElement;
    act(() => more.focus());
    act(() => more.click());
    const order = [...container.querySelectorAll("[data-pane-notices-more], [data-counter]")].map((e) => (e as HTMLElement).dataset.counter ?? "more");
    expect(order).toEqual(["a", "b", "more", "c", "d"]);
    act(() => root.render(list(2)));
    expect(q("[data-pane-notices-more]")).toBeNull();
    expect(document.activeElement).toBe(q("[data-pane-notices]"));
  });
});

describe("a browser tab's notices", () => {
  const notices: BrowserOwnerNoticeView[] = [
    { id: "cert-1", kind: "certificate", url: "https://10.0.0.1/", detail: "AB:CD" },
    { id: "dl-1", kind: "download", url: "https://10.0.0.1/file.zip", detail: "file.zip" },
    { id: "pop-1", kind: "popup", url: "https://10.0.0.1/popup" },
    { id: "show-1", kind: "show", url: "https://10.0.0.1/", detail: "Reader" },
  ];
  // Review P1-10 r2 P2 (reviewer's cases): a notice moving between the shown and the folded group is moved, not
  // remounted — its pending action stays busy (no second request) and its own failure shows.
  it.each([false, true])("keeps a pending popup and shows its failure, dismiss first = %s", async (dismissFirst) => {
    let reject!: (error: Error) => void;
    fakes.hostApi.openOwnerNotice.mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; }));
    browserActivation.complete(browserActivation.begin());
    browserCache.update(view({ ownerNotices: notices.slice(0, 3) }));
    act(() => root.render(h(BrowserBody, props())));
    const popup = () => q('[data-browser-owner-notice-id="pop-1"] [data-browser-owner-notice-open]') as HTMLButtonElement;
    const more = () => q("[data-pane-notices-more]")!;
    act(() => more().click());
    const original = popup();
    act(() => original.click());
    expect(original.disabled).toBe(true);
    act(() => more().click());
    if (dismissFirst) {
      act(() => q('[data-browser-owner-notice-id="cert-1"] [data-browser-owner-notice-dismiss]')!.click());
      expect.soft(popup() === original).toBe(true);
      expect.soft(popup().disabled).toBe(true);
      act(() => popup().click());
    }
    await act(async () => { reject(new Error("stale_browser")); });
    expect.soft(fakes.hostApi.openOwnerNotice).toHaveBeenCalledTimes(1);
    expect.soft(popup() === original).toBe(true);
    const error = q('[data-browser-owner-notice-id="pop-1"] [data-browser-owner-notice-error]');
    expect(error).not.toBeNull();
    expect(error!.closest("[data-pane-notice-folded]")).toBeNull();
  });
  it("a replaced notice takes its stack callback along (review P1-10 r2 P3)", () => {
    browserActivation.complete(browserActivation.begin());
    const deleted = vi.spyOn(Map.prototype, "delete");
    browserCache.update(view({ ownerNotices: [{ id: "pop-0", kind: "popup", url: "https://10.0.0.1/p" }] }));
    act(() => root.render(h(BrowserBody, props())));
    for (let i = 1; i <= 5; i++) act(() => browserCache.update(view({ pageGeneration: i + 1, ownerNotices: [{ id: `pop-${i}`, kind: "popup", url: "https://10.0.0.1/p" }] })));
    const all = deleted.mock.calls.map(([key]) => String(key));
    // React escapes ":" in a key as "=2" (Children.toArray).
    const gone = all.filter((key) => /pop-[0-4]$/.test(key));
    deleted.mockRestore();
    expect(new Set(gone.map((key) => key.match(/pop-\d$/)![0]))).toEqual(new Set(["pop-0", "pop-1", "pop-2", "pop-3", "pop-4"]));
  });

  it("five notices: two show under the address row, the other three fold; × on a shown one brings the next up", () => {
    browserActivation.complete(browserActivation.begin());
    browserCache.update(view({ ownerNotices: notices, blockedNavigation: { id: "refusal-1", url: "http://10.0.0.20:8123/", canOpen: true } }));
    act(() => root.render(h(BrowserBody, props())));
    expect(q("[data-pane-notices]")!.dataset.paneNotices).toBe("5");
    expect(shown()).toHaveLength(2);
    expect(shown()[0]!.hasAttribute("data-browser-blocked-navigation")).toBe(true);
    expect(q("[data-pane-notices-more]")!.textContent).toBe("paneNotices.more(3)");
    act(() => q("[data-browser-blocked-navigation-dismiss]")!.click());
    expect(q("[data-pane-notices]")!.dataset.paneNotices).toBe("4");
    expect(shown().map((el) => el.dataset.browserOwnerNoticeId)).toEqual(["cert-1", "dl-1"]);
    expect(q("[data-pane-notices-more]")!.textContent).toBe("paneNotices.more(2)");
  });
  it("the login identity warning and a permission refusal stay in view beside a download and a popup", () => {
    browserActivation.complete(browserActivation.begin());
    browserCache.update(view({ pool: "agent", loginOrigin: "https://10.0.0.1", ownerNotices: notices.slice(1, 3),
      sitePermission: { state: "timeout", origin: "https://10.0.0.1", permissions: [] } }));
    act(() => root.render(h(BrowserBody, props())));
    const login = q("[data-browser-login-warning]")!;
    expect(login.closest("[data-pane-notice-folded]")).toBeNull();
    expect(q("[data-browser-site-permission]")!.closest("[data-pane-notice-folded]")).toBeNull();
    expect(q("[data-browser-owner-notice=download]")!.closest("[data-pane-notice-folded]")).not.toBeNull();
    expect(q("[data-pane-notices-more]")!.textContent).toBe("paneNotices.more(2)");
  });
  it("the address row's buttons are the bar's icon buttons with app tips", () => {
    browserActivation.complete(browserActivation.begin());
    browserCache.update(view());
    act(() => root.render(h(BrowserBody, props())));
    const row = q("[data-browser-address-row]")!;
    const titled = [...row.querySelectorAll("[title]")].map((el) => el.outerHTML.slice(0, 80));
    expect(titled).toEqual([]);
    const back = row.querySelector<HTMLElement>("button[aria-label=\"browser.back\"]")!;
    expect(back.dataset.tip).toBe("browser.back");
    expect(back.className).toContain("size-7");
    expect(row.querySelector<HTMLElement>("[data-browser-go]")!.className).toContain("size-6");
  });
});
