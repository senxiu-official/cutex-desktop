import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// WhatsApp's own Shelf page (owner 2026-12-04: 「希望 whatsapp 这种可以获得独立 shelf，而不是依托于那个我的浏览器」): a side
// component of the whatsapp module on a fixed page 「WhatsApp」 that shows the bound owner browser tab with slim chrome,
// drawn by the browser module through lib/sitePages (no module imports another; nothing new reaches main).
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const SRC = join(__dirname, "../src/renderer/src");
const KEY = "0a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
// The registry pulls in every module (~20 s cold): loaded with the file, like moduleCatalog / sessionSearchShelf, so a
// loaded full run cannot push it past the test timeout.
const { MODULES } = await import("../src/renderer/src/modules/registry");

describe("WhatsApp's page component", () => {
  it("is the whatsapp module's own fixed page: singleton, host-bound, kept alive, its own Rail icon", async () => {
    const { ICONS } = await import("@cutex-desktop/ui-icons");
    const item = MODULES.find((m) => m.id === "whatsapp")!.contributes?.["side.component"]?.[0];
    expect(item).toMatchObject({ id: "whatsapp.web", instances: "singleton", defaultBinding: "host", keepAlive: "hidden",
      placement: { home: "whatsapp", fixedPage: { titleKey: "whatsapp.title", icon: "chat" } } });
    expect(item!.icon).toBe(ICONS.chatApp);
    // Not one of the browser module's kinds: 「我的浏览器」 and the generic browser lists never show it.
    const browser = MODULES.find((m) => m.id === "browser")!.contributes?.["side.component"] ?? [];
    expect(browser.map((c) => c.placement.home)).not.toContain("whatsapp");
    const { PAGE_ICON_COMPONENTS } = await import("../src/renderer/src/lib/shelfIcons");
    expect(PAGE_ICON_COMPONENTS.chat).toBe(ICONS.chatApp);
  }, 30_000);

  it("params / state: only an owner tab key; restore keeps the key and always the WhatsApp address", async () => {
    const { parseWhatsAppParams, initWhatsApp, restoreWhatsApp } = await import("../src/renderer/src/modules/whatsapp/WhatsAppSite");
    expect(parseWhatsAppParams({ tabKey: KEY })).toEqual({ tabKey: KEY });
    expect(parseWhatsAppParams({})).toEqual({});
    expect(parseWhatsAppParams(null)).toEqual({});
    expect(parseWhatsAppParams({ tabKey: "not-a-key" })).toBeNull();
    expect(parseWhatsAppParams({ tabKey: KEY, url: "https://evil.example/" })).toEqual({ tabKey: KEY });
    expect(initWhatsApp({ tabKey: KEY }, null)).toEqual({ url: "https://web.whatsapp.com/", title: "", tabKey: KEY });
    expect(initWhatsApp({}, null).tabKey).toBe("");
    // The page's own (bound) tab wins over another key.
    expect(initWhatsApp({ tabKey: "1a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d" }, { url: "x", title: "t", tabKey: KEY }).tabKey).toBe(KEY);
    expect(restoreWhatsApp({ url: "https://evil.example/", title: "(2) WhatsApp", tabKey: KEY }, 1)).toEqual({ url: "https://web.whatsapp.com/", title: "(2) WhatsApp", tabKey: KEY });
    expect(restoreWhatsApp({ tabKey: "bad" }, 1)?.tabKey).toBe("");
    expect(restoreWhatsApp({}, 2)).toBeNull();
  });

  it("the Rail badge is the unread count WhatsApp puts in its title", async () => {
    const { titleCount } = await import("../src/renderer/src/lib/sitePages");
    expect(titleCount("(3) WhatsApp")).toBe(3);
    expect(titleCount("(128) WhatsApp")).toBe(128);
    expect(titleCount("WhatsApp")).toBe(0);
    expect(titleCount("Chat (3)")).toBe(0);
    expect(titleCount(undefined)).toBe(0);
  });
});

describe("lib/sitePages", () => {
  it("a claimed tab is the site page's: claims count, release once", async () => {
    const { claimSiteTab, siteTabClaimed } = await import("../src/renderer/src/lib/sitePages");
    const a = claimSiteTab("local", KEY), b = claimSiteTab("local", KEY);
    expect(siteTabClaimed("local", KEY)).toBe(true);
    expect(siteTabClaimed("other", KEY)).toBe(false);
    a(); a();
    expect(siteTabClaimed("local", KEY)).toBe(true);
    b();
    expect(siteTabClaimed("local", KEY)).toBe(false);
  });
  it("the browser module: closing a browser card of a claimed key leaves the tab; it registers the provider while it runs", () => {
    const index = readFileSync(join(SRC, "modules/browser/index.ts"), "utf8");
    expect(index).toContain("onClose: (instance) => (claimedSiteTab(instance.binding.hostId, instance.state.tabKey) ? true : closeBrowser(");
    expect(index).toContain("startSitePages(context.signal);");
  });
  it("site chrome: no address row or agent row; a page off the site offers 在浏览器中打开 / 回到首页", async () => {
    const { onSite } = await import("../src/renderer/src/modules/browser/BrowserSiteRow");
    const site = { origin: "https://web.whatsapp.com", home: "https://web.whatsapp.com/" };
    expect(onSite("https://web.whatsapp.com/", site)).toBe(true);
    expect(onSite("about:blank", site)).toBe(true);
    expect(onSite("https://example.org/", site)).toBe(false);
    expect(onSite("https://web.whatsapp.com.evil.example/", site)).toBe(false);
    const body = readFileSync(join(SRC, "modules/browser/BrowserBody.tsx"), "utf8");
    expect(body).toContain("{!site && <><BrowserMaidRow");
    expect(body).toContain("const newTabPage = !site && ");
  });
});

describe("moving a saved 浏览器 card of the bound tab", () => {
  it("claims the tab before closing the card, then opens WhatsApp's page with the same key", () => {
    const src = readFileSync(join(SRC, "modules/whatsapp/whatsapp.ts"), "utf8");
    const move = src.slice(src.indexOf("export async function moveWhatsAppBrowserCard"));
    expect(move.indexOf("claimSiteTab(LOCAL_HOST_ID, key)")).toBeLessThan(move.indexOf("closeSideInstances([id])"));
    expect(move).toContain("side.open(WHATSAPP_PAGE_KIND, { tabKey: key }, pageOptions(show));");
    // 打开 WhatsApp opens the page, never a 浏览器 card.
    const open = src.slice(src.indexOf("export async function openWhatsApp"));
    expect(open).toContain("side.open(WHATSAPP_PAGE_KIND, { tabKey }, pageOptions(true))");
    expect(open).not.toContain("side.open(BROWSER_TAB");
  });
});
