// @vitest-environment jsdom
// ChatGPT's Shelf page (owner 2026-12-06): every tab switch reloaded the page. Its tabs lived only in the shell's few
// off-screen places (sideKeepHidden, ★4, shared by every hidden card of the window); past them the card unmounted, main
// let the guest go (close { unmount }) and the next sight loaded the page again. A 站点锁定 tab now holds itself mounted
// through the view cache (modules/browser/viewCache.ts) in a class of its own — 后台页面保留's 网站专页 allowance
// (lib/keepAlivePolicy; 宽松 on a 96 GiB machine here); a page the cache let go says 「已重新载入」 for a moment when it is back.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostsState } from "../src/shared/hosts";

const fakes = vi.hoisted(() => {
  const pending = () => new Promise<never>(() => {});
  const hostApi = { open: vi.fn(pending), close: vi.fn(async () => {}), list: vi.fn(async () => []), navigate: vi.fn(pending), back: vi.fn(pending), forward: vi.fn(pending),
    reload: vi.fn(pending), stop: vi.fn(pending), holdReady: vi.fn(async () => {}), releaseLease: vi.fn(async () => {}), setZoom: vi.fn(async () => {}),
    rememberView: vi.fn(async () => {}), restoreView: vi.fn(async () => {}), viewMemory: vi.fn(async () => ({ pid: null, privateMB: null, pressure: false })) };
  const browser = { setEnabled: vi.fn(async () => {}), forHost: vi.fn((_host: string) => hostApi), subscribe: vi.fn(() => () => {}) };
  return { hostApi, browser, state: { hosts: null as HostsState | null }, bridge: { browser: browser as typeof browser | undefined, api: { openExternal: vi.fn() } } };
});
vi.mock("../src/renderer/src/bridge", () => ({ bridge: fakes.bridge }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/modules/react", () => ({ useModulePref: (_id: string, _key: string, fallback: unknown) => [fallback, vi.fn()] }));
vi.mock("../src/renderer/src/store", () => ({
  sidebarOf: () => null,
  useApp: Object.assign((select: (state: typeof fakes.state) => unknown) => select(fakes.state), { getState: () => fakes.state, subscribe: () => () => {} }),
}));

import { browserCache } from "../src/renderer/src/modules/browser/browserCache";
import { browserActivation } from "../src/renderer/src/modules/browser/activation";
import { BrowserBody } from "../src/renderer/src/modules/browser/BrowserBody";
import { SERVICE_TAB, SITE_TAB, type BrowserState } from "../src/renderer/src/modules/browser/browserState";
import { registerViewCache, viewCacheTesting } from "../src/renderer/src/modules/browser/viewCache";
import { KEEP_TIERS } from "../src/renderer/src/lib/keepAlivePolicy";
import { keepAliveTesting } from "../src/renderer/src/lib/keepAliveState";
import { keepFavouritesTesting } from "../src/renderer/src/lib/keepFavourites";

const LOOSE = KEEP_TIERS.loose;
const VIEW_CACHE_LIMITS = LOOSE.classes;
import type { SideBodyProps } from "../src/renderer/src/modules/slots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const hosts = (): HostsState => ({ active: "local", hosts: [{ id: "local", conn: { epoch: "epoch-a" } }] }) as never;

interface Card { root: Root; el: HTMLDivElement; tabKey: string; holds: boolean[]; render(visible: boolean): void; unmount(): void }
const cards: Card[] = [];
let clock = 1_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  viewCacheTesting.reset();
  keepFavouritesTesting.reset();
  keepAliveTesting.set({ totalMB: 96 * 1024, freeMB: 60 * 1024, pressure: false, away: false });
  viewCacheTesting.setNow(() => clock);
  fakes.state = { hosts: hosts() };
  browserCache.clear();
  browserActivation.complete(browserActivation.begin());
});
afterEach(() => { for (const c of cards.splice(0)) c.unmount(); viewCacheTesting.reset(); vi.useRealTimers(); });
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

/** One tab card as the shell mounts it: `holds` records its keepMounted calls (the shell grants them). */
function card(kind: string, url: string, tabKey: string = crypto.randomUUID()): Card {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const holds: boolean[] = [];
  const keepMounted = (hold: boolean) => (holds.push(hold), hold);
  const props = (visible: boolean): SideBodyProps<BrowserState> => ({ hostId: "local", sessionId: null, instance: { id: `side-${tabKey}`, kind, binding: { kind: "host", hostId: "local" },
    state: { url, title: "", tabKey, ...(kind === SITE_TAB ? { site: "chatgpt" as const } : {}) }, pinned: true }, setState: vi.fn(), visible, active: visible, mode: "normal",
    where: "card", revealed: 0, close: vi.fn(), open: vi.fn(), keepMounted, held: false, keep: vi.fn() }) as never;
  let mounted = true;
  const c: Card = { root, el, tabKey, holds, render: (visible) => act(() => root.render(h(BrowserBody, props(visible)))), unmount: () => { if (mounted) { mounted = false; act(() => root.unmount()); el.remove(); } } };
  cards.push(c);
  return c;
}
/** The tab is shown, then the owner switches to another one. */
async function seen(c: Card): Promise<void> {
  clock += 1000; c.render(true); await flush();
  clock += 1000; c.render(false); await flush();
}
const held = (c: Card) => c.holds.at(-1) === true;

describe("a ChatGPT tab off screen", () => {
  it("holds itself mounted (the view cache), so a switch away and back neither unmounts nor closes the page", async () => {
    const a = card(SITE_TAB, "https://chatgpt.com/c/abc");
    await seen(a);
    expect(held(a)).toBe(true);
    expect(viewCacheTesting.held()).toEqual([`local\u0000${a.tabKey}`]);
    a.render(true); await flush();
    expect(fakes.hostApi.close).not.toHaveBeenCalled();
    expect(fakes.hostApi.open).toHaveBeenCalledTimes(1);
  });

  it(`keeps the ${VIEW_CACHE_LIMITS.site.pages} most recently seen hidden tabs; the oldest goes past them`, async () => {
    const tabs = Array.from({ length: VIEW_CACHE_LIMITS.site.pages + 1 }, (_, i) => card(SITE_TAB, `https://chatgpt.com/c/t${i}`));
    for (const c of tabs) await seen(c);
    expect(held(tabs[0]!)).toBe(false);
    expect(tabs.slice(1).every(held)).toBe(true);
    // Let go, the page's place is asked first (main keeps it for service pages; a no-op otherwise).
    expect(fakes.hostApi.rememberView).toHaveBeenCalledWith(tabs[0]!.tabKey);
  });

  it("site tabs and service pages have their own places: many hidden ChatGPT tabs do not push a service page out", async () => {
    const service = card(SERVICE_TAB, "cutex:service/demo-app/");
    await seen(service);
    for (let i = 0; i < VIEW_CACHE_LIMITS.site.pages; i++) await seen(card(SITE_TAB, `https://chatgpt.com/c/s${i}`));
    expect(held(service)).toBe(true);
  });

  it("an ordinary 我的浏览器 tab is cached too, in its own class (普通浏览器标签)", async () => {
    const plain = card("browser.tab", "https://example.com/");
    await seen(plain);
    expect(held(plain)).toBe(true);
    for (let i = 0; i < VIEW_CACHE_LIMITS.site.pages; i++) await seen(card(SITE_TAB, `https://chatgpt.com/c/p${i}`));
    expect(held(plain)).toBe(true);
  });

  it("a tab the cache let go says 「已重新载入」 when it is mounted again, for a moment; a tab kept mounted does not", async () => {
    const tabs = Array.from({ length: VIEW_CACHE_LIMITS.site.pages + 1 }, (_, i) => card(SITE_TAB, `https://chatgpt.com/c/r${i}`));
    for (const c of tabs) await seen(c);
    // The shell unmounted the oldest (no hold, past its off-screen places); the owner shows that tab again.
    const first = tabs[0]!;
    first.unmount(); // (main then lets the guest go: guestLifecycle's close { unmount }, after the pending open here)
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const again = card(SITE_TAB, "https://chatgpt.com/c/r0", first.tabKey);
    again.render(true); await flush();
    expect(again.el.querySelector("[data-browser-reloaded]")?.textContent).toBe("browser.reloaded");
    expect(again.el.querySelector("[data-browser-reloaded]")?.getAttribute("data-tip")).toBe("browser.reloadedHint");
    await act(async () => { vi.advanceTimersByTime(4100); });
    expect(again.el.querySelector("[data-browser-reloaded]")).toBeNull();
    // A tab still mounted (never let go) shows nothing when it comes back.
    const kept = tabs.at(-1)!;
    kept.render(true); await flush();
    expect(kept.el.querySelector("[data-browser-reloaded]")).toBeNull();
  });
});

describe("view cache classes", () => {
  beforeEach(() => keepAliveTesting.set({ totalMB: 96 * 1024, freeMB: 60 * 1024, pressure: false, away: false }));
  it("re-held before it unmounted, a page was not reloaded: no 「已重新载入」 on a later mount", () => {
    const apply = vi.fn();
    const limit = VIEW_CACHE_LIMITS.site.pages;
    const regs = Array.from({ length: limit + 1 }, (_, i) => registerViewCache(`local\u0000k${i}`, apply, async () => null, "site"));
    for (const r of regs) { clock += 1000; r.update({ visible: true, gone: false }); clock += 1000; r.update({ visible: false, gone: false }); }
    expect(viewCacheTesting.held()).not.toContain("local\u0000k0");
    // Shown again while still mounted: held again, nothing was reloaded.
    clock += 1000; regs[0]!.update({ visible: true, gone: false });
    regs[0]!.dispose();
    expect(registerViewCache("local\u0000k0", apply, async () => null, "site").reloaded).toBe(false);
  });
  it("宽松's web classes (the design's table): site 10 / 20 min, tabs 14 / 20 min, services 10 / 20 min, 1.5 GiB shared", () => {
    expect(LOOSE.classes.site).toEqual({ pages: 10, idleMin: 20 });
    expect(LOOSE.classes.tab).toEqual({ pages: 14, idleMin: 20 });
    expect(LOOSE.classes.service).toEqual({ pages: 10, idleMin: 20 });
    expect(LOOSE.budgetMB).toBe(1536);
  });
});
