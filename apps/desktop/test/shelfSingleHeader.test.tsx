// @vitest-environment jsdom
// One header row for a site's Shelf page (owner 2026-12-05): ChatGPT `[icon] ‹ ⟳ │ tabs │ ＋ … − ×`, WhatsApp
// `[icon] WhatsApp … ⟳ − ×`; no second row unless the page left its site. The pane header takes a component's
// leading controls (side.component HeadLead, built-in only) beside its trailing Actions; on a narrow Shelf the tabs give
// way first and 「⌄ N」, ＋ and the window controls are never pushed off.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { Globe } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SideComponentItem } from "../src/renderer/src/modules/slots";

const SRC = join(__dirname, "../src/renderer/src");
const env = vi.hoisted(() => ({ registry: new Map<string, { moduleId: string; item: Partial<SideComponentItem> }>(), snapshot: [] as unknown[], none: [] as unknown[] }));

vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: () => ({ status: "opened" }), toggleSideColumn: () => {} }));
vi.mock("../src/renderer/src/lib/sideComponents", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sideRegistry: () => env.registry,
}));
vi.mock("../src/renderer/src/modules/app", () => ({
  appModules: () => ({ subscribe: () => () => {}, snapshot: (slot: string) => (slot === "side.component" ? env.snapshot : env.none), statuses: () => new Map(), modules: [] }),
}));

const { SideCardView } = await import("../src/renderer/src/components/side/SideCard");
const { useSide } = await import("../src/renderer/src/lib/sideLayoutStore");
const { emptyLayout } = await import("../src/renderer/src/lib/sideLayout");
const { SiteHeadControls } = await import("../src/renderer/src/modules/browser/SiteHeadControls");
const { publishSiteChrome, useSiteChrome } = await import("../src/renderer/src/modules/browser/siteChrome");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOST = { kind: "host" as const, hostId: "local" };
const Lead = () => h("span", { "data-test-lead": "" }, "lead");
const Trail = () => h("span", { "data-test-trail": "" }, "trail");

function item(extra: Partial<SideComponentItem> = {}): SideComponentItem {
  return {
    titleKey: "browser.title",
    icon: Globe,
    instances: "multi",
    defaultBinding: "host",
    placement: { home: "chatgpt" },
    parseParams: (p) => p,
    init: (p) => p,
    useTab: () => ({ title: "" }),
    Body: () => null,
    launcher: { order: 700, pin: "default", params: () => ({ url: "https://chatgpt.com/" }) },
    ...extra,
  } as SideComponentItem;
}

/** The registry and the module host's slot snapshot (stable between renders, as the host's is). */
function setRegistry(entry: SideComponentItem): void {
  env.registry = new Map([["browser.site", { moduleId: "browser", item: entry }]]);
  env.snapshot = [{ mode: "show", moduleId: "browser", item: { ...entry, id: "browser.site" } }];
}

function render(entry: SideComponentItem, tabs: string[]): HTMLDivElement {
  const layout = emptyLayout();
  layout.open = true;
  layout.activePage = "p1";
  layout.pages = [{ id: "p1", groups: ["chatgpt"], cards: [{ id: "c1", kind: "browser.site", tabs, active: tabs[0]!, size: 1, collapsed: false }] }];
  for (const [n, id] of tabs.entries()) layout.instances[id] = { kind: "browser.site", binding: HOST, key: null, state: { url: "https://chatgpt.com/" }, v: 1, pinned: true, lastActiveAt: n };
  setRegistry(entry);
  useSide.setState({ scope: "host:local", layout, mode: null, revealed: {}, tabInfo: Object.fromEntries(tabs.map((id) => [id, { title: `ChatGPT ${id}` }])), flash: null, focusedCard: null });
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  act(() => root.render(h(SideCardView, { page: layout.pages[0]!, card: layout.pages[0]!.cards[0]!, entry: { moduleId: "browser", item: entry } as never,
    tabs, shown: tabs[0]!, height: null, folded: false, single: true, edge: null, target: null, currentWidth: () => 400 })));
  return el;
}

/** The header's elements in document order, as short names. */
function order(el: HTMLElement): string[] {
  const head = el.querySelector("[data-side-card-head]")!;
  return [...head.querySelectorAll("[data-test-lead], [data-side-head-lead], [role=tablist], [data-side-new-tab], [data-test-trail], [data-side-actions], [data-pane-dash]")]
    .map((e) => (e.matches("[data-test-lead]") ? "lead" : e.matches("[data-side-head-lead]") ? "leadSlot" : e.matches("[role=tablist]") ? "tabs" : e.matches("[data-side-new-tab]") ? "plus" : e.matches("[data-test-trail]") ? "trail" : e.matches("[data-side-actions]") ? "actions" : "dash"))
    .filter((n) => n !== "leadSlot" && n !== "actions");
}

function withRowWidth(width: number, run: () => void): void {
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get(this: Element) { return this.hasAttribute("data-side-tab-row") ? width : 0; } });
  try { run(); } finally { Object.defineProperty(Element.prototype, "clientWidth", desc); }
}

beforeEach(() => {
  document.body.innerHTML = "";
  useSiteChrome.setState({}, true);
});

describe("the pane header's leading controls (HeadLead)", () => {
  it("tab form: after the icon, a hairline, then the tabs and ＋; the trailing Actions before the window controls", () => {
    const el = render(item({ tabRow: "always", HeadLead: Lead, Actions: Trail }), ["i1", "i2", "i3"]);
    expect(order(el)).toEqual(["lead", "tabs", "plus", "trail", "dash"]);
    const lead = el.querySelector("[data-side-head-lead]")!;
    expect(lead.hasAttribute("data-side-nodrag")).toBe(true);
    expect(lead.hasAttribute("data-side-actions")).toBe(false); // not measured as the folding Actions
    expect(lead.nextElementSibling!.getAttribute("aria-hidden")).toBe("true"); // the hairline
    expect(el.querySelectorAll("[role=tab]")).toHaveLength(3);
  });

  it("title form (one instance, no tab row): the lead before the title, no hairline", () => {
    const el = render(item({ HeadLead: Lead }), ["i1"]);
    const lead = el.querySelector("[data-side-head-lead]")!;
    expect(el.querySelector("[role=tablist]")).toBeNull();
    expect(lead.nextElementSibling!.textContent).toContain("ChatGPT i1");
  });

  it("a folded card draws no lead (nothing to go back in)", () => {
    const entry = item({ tabRow: "always", HeadLead: Lead });
    const layout = emptyLayout();
    layout.pages = [{ id: "p1", groups: ["chatgpt"], cards: [{ id: "c1", kind: "browser.site", tabs: ["i1"], active: "i1", size: 1, collapsed: true }] }];
    layout.instances.i1 = { kind: "browser.site", binding: HOST, key: null, state: {}, v: 1, pinned: true, lastActiveAt: 1 };
    setRegistry(entry);
    useSide.setState({ scope: "host:local", layout, tabInfo: {} });
    const el = document.createElement("div");
    document.body.append(el);
    act(() => createRoot(el).render(h(SideCardView, { page: layout.pages[0]!, card: layout.pages[0]!.cards[0]!, entry: { moduleId: "browser", item: entry } as never,
      tabs: ["i1"], shown: "i1", height: null, folded: true, single: false, edge: null, target: null, currentWidth: () => 400 })));
    expect(el.querySelector("[data-test-lead]")).toBeNull();
  });
});

describe("narrow: the tabs give way, the controls stay", () => {
  it("a lone tab short of its minimum squeezes to the room left, its × hidden (middle click still closes it)", () => {
    withRowWidth(110, () => {
      const el = render(item({ tabRow: "always", HeadLead: Lead }), ["i1", "i2", "i3"]);
      const tabs = el.querySelectorAll<HTMLElement>("[role=tab]");
      expect(tabs).toHaveLength(1);
      expect(tabs[0]!.style.minWidth).toBe("40px"); // 110 − ＋ 26 − 「⌄ N」 44
      expect(tabs[0]!.querySelector('button[aria-label="side.close"]')).toBeNull();
      expect(el.querySelector("[data-side-tab-more]")!.getAttribute("data-side-tab-more")).toBe("2");
      expect(el.querySelector("[data-side-new-tab]")).not.toBeNull();
    });
  });

  it("less room than a squeezed tab: every tab in 「⌄ N」, ＋ still there", () => {
    withRowWidth(80, () => {
      const el = render(item({ tabRow: "always", HeadLead: Lead }), ["i1", "i2", "i3"]);
      expect(el.querySelectorAll("[role=tab]")).toHaveLength(0);
      expect(el.querySelector("[data-side-tab-more]")!.getAttribute("data-side-tab-more")).toBe("3");
      expect(el.querySelector("[data-side-new-tab]")).not.toBeNull();
      expect(el.querySelector("[data-test-lead]")).not.toBeNull();
    });
  });

  it("room for the lone tab at its minimum: its × stays", () => {
    withRowWidth(200, () => {
      const el = render(item({ tabRow: "always" }), ["i1", "i2", "i3"]);
      const tabs = el.querySelectorAll<HTMLElement>("[role=tab]");
      expect(tabs).toHaveLength(1);
      expect(tabs[0]!.style.minWidth).toBe("120px");
      expect(tabs[0]!.querySelector('button[aria-label="side.close"]')).not.toBeNull();
    });
  });
});

describe("a site page's back / reload (SiteHeadControls)", () => {
  function controls(id = "i1"): HTMLDivElement {
    const el = document.createElement("div");
    document.body.append(el);
    act(() => createRoot(el).render(h(SiteHeadControls, { instanceId: id })));
    return el;
  }
  const chrome = (over: Partial<Parameters<typeof publishSiteChrome>[1] & object> = {}) => ({ canGoBack: false, disabled: false, loading: false, offerBack: true, back: vi.fn(), reload: vi.fn(), ...over });

  it("back is off with no history and on with it; both are buttons that call through", () => {
    const el = controls();
    const c = chrome();
    act(() => publishSiteChrome("i1", c));
    const back = el.querySelector<HTMLButtonElement>("[data-site-head-back]")!;
    const reload = el.querySelector<HTMLButtonElement>("[data-site-head-reload]")!;
    expect(back.disabled).toBe(true);
    expect(reload.disabled).toBe(false);
    expect(back.tagName).toBe("BUTTON"); // Tab reaches it, Enter / Space press it
    expect(back.getAttribute("aria-label")).toBe("browser.back");
    expect(reload.getAttribute("aria-label")).toBe("browser.reload");
    act(() => reload.click());
    expect(c.reload).toHaveBeenCalledTimes(1);
    const c2 = chrome({ canGoBack: true });
    act(() => publishSiteChrome("i1", c2));
    expect(back.disabled).toBe(false);
    act(() => back.click());
    expect(c2.back).toHaveBeenCalledTimes(1);
  });

  it("no back where the site does not offer it (WhatsApp on its own page); the reload icon spins while loading", () => {
    const el = controls();
    act(() => publishSiteChrome("i1", chrome({ offerBack: false, loading: true })));
    expect(el.querySelector("[data-site-head-back]")).toBeNull();
    expect(el.querySelector("[data-site-head-reload]")!.getAttribute("aria-busy")).toBe("true");
    expect(el.querySelector("[data-site-head-reload] svg")!.getAttribute("class")).toContain("animate-spin");
  });

  it("off while the page cannot act (no host, not ready) and before the body published anything", () => {
    const el = controls();
    expect(el.querySelector<HTMLButtonElement>("[data-site-head-reload]")!.disabled).toBe(true);
    act(() => publishSiteChrome("i1", chrome({ disabled: true, canGoBack: true })));
    expect(el.querySelector<HTMLButtonElement>("[data-site-head-back]")!.disabled).toBe(true);
    expect(el.querySelector<HTMLButtonElement>("[data-site-head-reload]")!.disabled).toBe(true);
    act(() => publishSiteChrome("i1", null));
    expect(useSiteChrome.getState().i1).toBeUndefined();
  });

  it("publishing the same chrome again changes nothing (no re-render loop)", () => {
    const c = chrome();
    publishSiteChrome("i1", c);
    const before = useSiteChrome.getState();
    publishSiteChrome("i1", { ...c });
    expect(useSiteChrome.getState()).toBe(before);
  });
});

describe("wiring", () => {
  const read = (p: string) => readFileSync(join(SRC, p), "utf8");
  it("ChatGPT's tab leads with ‹ ⟳; WhatsApp's page has ⟳ in its Actions; 我的浏览器 has neither", () => {
    const browser = read("modules/browser/index.ts");
    expect(browser).toContain("HeadLead: SiteHeadLead");
    expect(browser.match(/HeadLead:/g)).toHaveLength(1); // only the site tab, not 浏览器
    expect(read("modules/whatsapp/index.ts")).toContain("Actions: WhatsAppHeadActions");
    expect(read("modules/whatsapp/WhatsAppSite.tsx")).toContain("<SitePageControls instanceId={props.instance.id} />");
  });
  it("the site row only when the page left its site; the body feeds the header", () => {
    const body = read("modules/browser/BrowserBody.tsx");
    expect(body).toContain("{site && siteAway && <BrowserSiteRow");
    expect(body).toContain("publishSiteChrome(instance.id, null)");
  });
});
