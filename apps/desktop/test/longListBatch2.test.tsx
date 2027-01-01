// @vitest-environment jsdom
// Long lists, batch 2 (owner 2026-12-19, docs/ui/long-list.md §0/§3; list inventory section 2): lists that grew in
// place on a settings page show five rows and 「全部（M）›」 to a sub-page that is paged; a page that is the list itself
// gets the pager; a row of tags folds past five into 「+N」.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key) }), translate: (key: string) => key }));

const { ON_PAGE } = await import("../src/renderer/src/lib/listPages");
const { useApp } = await import("../src/renderer/src/store");
const { useBrowserIdentities } = await import("../src/renderer/src/modules/browser/identities");
const { BrowserIdentitySyncSection, BrowserSyncSubPage, syncCardHosts } = await import("../src/renderer/src/modules/browser/IdentitySyncSettings");
const { IdentityAccessSection } = await import("../src/renderer/src/modules/browser/IdentityAccess");
const { mockBrowserIdentities } = await import("../src/renderer/src/modules/browser/mock");
type SyncHost = import("../src/shared/browserIdentity").BrowserIdentitySyncHost;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
}
const $$ = (s: string) => [...host!.querySelectorAll<HTMLElement>(s)];
beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = root = null;
});

describe("浏览器 › 跨主机同步", () => {
  const hosts = (n: number): SyncHost[] => Array.from({ length: n }, (_, i) => ({ hostId: `h${i + 1}`, state: i === 6 ? "error" : i === 11 ? "limit" : "synced", lastSyncAt: null }));
  beforeEach(() => { useBrowserIdentities.setState({ sync: { hosts: hosts(30), cleanups: [] } }); });
  afterEach(() => { useBrowserIdentities.setState({ sync: null }); });

  it("the card's five: hosts needing attention first, then by name (numbers by value)", () => {
    expect(syncCardHosts(hosts(30)).map((x) => x.hostId)).toEqual(["h7", "h12", "h1", "h2", "h3"]);
    expect(syncCardHosts(hosts(3)).map((x) => x.hostId)).toEqual(["h1", "h2", "h3"]);
  });

  it("the card: five rows, the basis, 「全部（30）」 with the attention count, opening the sub-page", () => {
    const open = vi.spyOn(useApp.getState(), "openSettings").mockImplementation(() => {});
    mount(h(BrowserIdentitySyncSection));
    expect($$("[data-list-preview] [data-browser-sync-host]")).toHaveLength(ON_PAGE);
    expect(host!.querySelector("[data-list-basis]")!.textContent).toBe("list.basis.attentionThenName");
    const all = host!.querySelector<HTMLElement>("[data-settings-subpage]")!;
    expect(all.textContent).toContain('list.all {"n":30}');
    expect(all.textContent).toContain('browser.sync.summaryAttention {"n":30,"bad":2}');
    act(() => (all.querySelector("button") ?? all).click());
    expect(open).toHaveBeenCalledWith("browser", { sub: "sync" });
    open.mockRestore();
  });

  it("no 「全部」 when every host is on the card", () => {
    useBrowserIdentities.setState({ sync: { hosts: hosts(4), cleanups: [] } });
    mount(h(BrowserIdentitySyncSection));
    expect($$("[data-browser-sync-host]")).toHaveLength(4);
    expect(host!.querySelector("[data-settings-subpage]")).toBeNull();
  });

  it("the sub-page: by name, 20 a page, the filter matches the state word", () => {
    mount(h(BrowserSyncSubPage));
    const ids = () => $$("[data-browser-sync-host]").map((r) => r.getAttribute("data-browser-sync-host"));
    expect(ids()).toHaveLength(20);
    expect(ids().slice(0, 3)).toEqual(["h1", "h2", "h3"]);
    expect(host!.querySelector("[data-list-pager-range]")!.textContent).toBe('list.pager.range {"from":1,"to":20,"total":30}');
    const input = host!.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "browser.sync.state.error");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(ids()).toEqual(["h7"]);
  });
});

describe("浏览器 › 身份 › 指定的助理: five chips, then 「+N」", () => {
  beforeEach(() => { (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = mockBrowserIdentities(); });
  afterEach(() => { delete (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities; });

  it("eight chosen: five chips and +3; +3 shows all eight and folds back", async () => {
    const chosen = Array.from({ length: 8 }, (_, i) => ({ hostId: "local", assistantId: `assistant-${i + 1}` }));
    const identity = { id: "5e6f7a8b", name: "学校", color: "blue", initial: "学", isDefault: false, revision: 1, openTabs: 0, legacy: false,
      access: { assistants: "chosen", chosen, directors: false, confirmSends: true } } as never;
    mount(h(IdentityAccessSection, { identity }));
    await flush();
    const chips = () => $$("[data-identity-access-assistant]");
    expect(chips()).toHaveLength(ON_PAGE);
    const more = host!.querySelector<HTMLButtonElement>("[data-identity-access-more]")!;
    expect(more.textContent).toBe('list.moreN {"n":3}');
    act(() => more.click());
    expect(chips()).toHaveLength(8);
    expect(more.textContent).toBe("list.fold");
    act(() => more.click());
    expect(chips()).toHaveLength(ON_PAGE);
  });
});
