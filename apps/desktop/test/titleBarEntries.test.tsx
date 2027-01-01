// @vitest-environment jsdom
// Sidebar v5 (design 040 §4.1, owner 2026-10-23): the `nav.primary` top entries are flat icons in the window bar,
// right of the host picker — a divider, the pinned entries (by default every entry, owner 2026-12-09: 新建智能体, 快速启动,
// 项目, …; lib/navPins) with a CountBadge for a number, 显示桌面 (owner 2026-10-23: moved here from the right-hand group, last before ⋯), 「⋯ 更多」 with today's
// menu; narrow, the first stays and the rest (显示桌面 too) fold into one ⋯ carrying their total.
// The roster sidebar shows only search + roster (the restore notice stays).
import { readFileSync } from "node:fs";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({ navPins: null as string[] | null, set: [] as [string, unknown][], rows: [] as { label: string; onSelect?: () => void }[], entries: [] as unknown[], width: 1500, panes: 1, menus: [] as { owner?: string; labels: string[] }[], runs: [] as string[], opened: [] as string[] }));
vi.mock("../src/renderer/src/modules/react", () => ({ useSlot: () => data.entries }));
vi.mock("../src/renderer/src/modules/Outlet", () => ({ ItemBoundary: ({ children }: { children: unknown }) => children }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key) }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({
  contextMenu: (build: () => { label: string; onSelect?: () => void }[]) => (e: Event) => {
    e.preventDefault();
    const rows = build();
    data.rows = rows;
    data.menus.push({ owner: "context", labels: rows.map((r) => r.label) });
  },
  openMenuFrom: (_el: unknown, entries: (string | { label: string })[], o?: { owner?: string }) => data.menus.push({ owner: o?.owner, labels: entries.map((r) => (typeof r === "string" ? r : r.label)) }),
  useMenuOwner: () => null,
}));
// The bar runs its entries through runBarEntry (Settings in front leaves first: test/pagesOwnPane.test.tsx).
vi.mock("../src/renderer/src/lib/navEntries", () => ({ runBarEntry: (item: { id: string }) => data.runs.push(item.id), useNavActive: () => false, shelfOpenOf: () => null }));
vi.mock("../src/renderer/src/lib/publicZone", () => ({ openInZoneEntry: (open: () => unknown) => ({ label: "shelf.zone.open", onSelect: open }) }));
vi.mock("../src/renderer/src/lib/openSettings", () => ({ leaveCoveringSettings: (go: () => void) => go() }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ navPins: data.navPins }), getUiPrefs: () => ({ navPins: data.navPins }), setUiPref: (k: string, v: unknown) => data.set.push([k, v]) }));
vi.mock("../src/renderer/src/lib/workspaces", () => ({ watchWindow: () => {}, useWsUi: (sel: (s: unknown) => unknown) => sel({ windowWidth: data.width }) }));
vi.mock("../src/renderer/src/lib/paneStore", () => ({ usePanes: () => data.panes }));
vi.mock("../src/renderer/src/lib/paneLayout", () => ({ conversationPanes: () => [] }));
vi.mock("../src/renderer/src/components/ShowDesktopButton", () => ({
  ShowDesktopButton: () => h("button", { "data-titlebar-entry": "show-desktop" }),
  useShowDesktopRow: () => ({ label: "pane.desktop", onSelect: () => data.runs.push("show-desktop") }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { TitleBarEntries, entriesCompact, inlineEntryLimit, badgeCount, unavailableWhy } = await import("../src/renderer/src/components/SidebarNav");

const Icon = () => h("svg");
const entry = (id: string, extra: Record<string, unknown> = {}) => ({ moduleId: id.split(".")[0], mode: "show", missing: [], waiting: false, item: { id, icon: Icon, titleKey: id, target: { page: `${id}.page` }, ...extra } });
const ENTRIES = [
  entry("home.nav", { lead: true }),
  entry("quick-chats.nav", { menu: { open: (el: HTMLElement) => data.opened.push(`quick:${el.dataset.titlebarEntry}`), hintKey: "quick-chats.menuHint" } }),
  entry("agent-config.newAgent", { menu: { open: (el: HTMLElement) => data.opened.push(`new:${el.dataset.titlebarEntry}`), hintKey: "agent-config.newAgentMenuHint" } }),
  entry("projects.nav"),
  entry("delegations.nav", { useBadge: () => ({ text: "⚠ 7", attention: true }) }),
  entry("approvals.nav", { useBadge: () => ({ text: "⚠ 10", attention: true }) }),
  entry("shell.settings", { area: "footer" }),
];

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const icons = () => [...host.querySelectorAll<HTMLElement>("[data-titlebar-entry]")].map((b) => b.dataset.titlebarEntry);
function mount() {
  act(() => root!.render(h(TitleBarEntries, { btn: "ICON" })));
}

beforeEach(() => {
  Object.assign(data, { navPins: null, set: [], entries: ENTRIES, width: 1500, panes: 1, menus: [], runs: [], opened: [] });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});

describe("pure", () => {
  it("folds under 900 px, or with two workspaces under 1280 px", () => {
    expect(entriesCompact({ windowWidth: 1500, workspaces: 1 })).toBe(false);
    expect(entriesCompact({ windowWidth: 899, workspaces: 1 })).toBe(true);
    expect(entriesCompact({ windowWidth: 1200, workspaces: 1 })).toBe(false);
    expect(entriesCompact({ windowWidth: 1200, workspaces: 2 })).toBe(true);
  });
  it("room for entries: every entry of today's set at 1280 / 1600 px, fewer just above the compact width", () => {
    expect(inlineEntryLimit(1600)).toBe(32);
    expect(inlineEntryLimit(1280)).toBe(21);
    expect(inlineEntryLimit(960)).toBe(10);
    expect(inlineEntryLimit(900)).toBe(8);
    expect(inlineEntryLimit(100)).toBe(1);
  });
  it("the number in a badge", () => {
    expect(badgeCount({ text: "⚠ 7", attention: true })).toBe(7);
    expect(badgeCount({ dot: true })).toBeNull();
    expect(badgeCount(null)).toBeNull();
  });
});

describe("wide window bar", () => {
  it("a divider, by default every entry (新建, 快速启动 first, then 项目 and the rest in slot order; no lead 桌面, no footer entries), 显示桌面, ⋯ last", () => {
    mount();
    expect(q('[data-window-bar="entries"]')!.getAttribute("role")).toBe("toolbar");
    expect(q("[data-titlebar-divider]")).not.toBeNull();
    expect(icons()).toEqual(["agent-config.newAgent", "quick-chats.nav", "projects.nav", "delegations.nav", "approvals.nav", "show-desktop", "more"]);
  });

  it("pins the owner changed stay as they are: the others wait in ⋯", () => {
    data.navPins = ["personal-assistants.nav", "agent-config.newAgent", "quick-chats.nav", "delegations.nav", "approvals.nav"];
    mount();
    expect(icons()).toEqual(["agent-config.newAgent", "quick-chats.nav", "delegations.nav", "approvals.nav", "show-desktop", "more"]);
  });

  it("unpinning one entry from the defaults keeps the others (right-click and the ⋯ toggle)", () => {
    mount();
    const right = (id: string) => act(() => void q(`[data-titlebar-entry="${id}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    right("projects.nav");
    expect(data.menus.at(-1)!.labels).toEqual(["navMore.unpin"]);
    act(() => data.rows[0]!.onSelect!());
    // From the defaults: the lead (个人助理 kept for a host that has it) and every entry but 项目.
    expect(data.set).toEqual([["navPins", ["personal-assistants.nav", "agent-config.newAgent", "quick-chats.nav", "delegations.nav", "approvals.nav"]]]);
  });

  it("no entries (every module off): 显示桌面 stays, alone after the divider", () => {
    data.entries = [];
    mount();
    expect(icons()).toEqual(["show-desktop"]);
  });

  it("委托 / 审批 carry a CountBadge and say 「N 件等你」", () => {
    mount();
    const deleg = q('[data-titlebar-entry="delegations.nav"]')!;
    expect(deleg.querySelector("[data-count-badge]")!.textContent).toBe("7");
    expect(deleg.getAttribute("aria-label")).toContain('"n":7');
    expect(q('[data-titlebar-entry="approvals.nav"] [data-count-badge]')!.textContent).toBe("10");
    expect(q('[data-titlebar-entry="quick-chats.nav"] [data-count-badge]')).toBeNull();
  });

  it("click opens the entry; right-click on 新建 / 快速启动 opens their menu below the icon, on others pin / unpin", () => {
    mount();
    act(() => q('[data-titlebar-entry="delegations.nav"]')!.click());
    expect(data.runs).toEqual(["delegations.nav"]);
    const right = (id: string) => act(() => void q(`[data-titlebar-entry="${id}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    right("agent-config.newAgent");
    right("quick-chats.nav");
    expect(data.opened).toEqual(["new:agent-config.newAgent", "quick:quick-chats.nav"]);
    expect(q('[data-titlebar-entry="agent-config.newAgent"]')!.getAttribute("data-tip")).toContain("agent-config.newAgentMenuHint");
    right("approvals.nav");
    expect(data.menus.at(-1)!.labels).toEqual(["navMore.unpin"]);
  });

  it("⋯ is today's 更多 menu: every entry, pinned first", () => {
    mount();
    act(() => q('[data-titlebar-entry="more"]')!.click());
    // Every entry is pinned by default: no separator, no unpinned part.
    expect(data.menus.at(-1)).toEqual({ owner: "titlebar.navMore", labels: ["agent-config.newAgent", "quick-chats.nav", "projects.nav", "delegations.nav", "approvals.nav"] });
    data.navPins = ["agent-config.newAgent", "approvals.nav"];
    mount();
    act(() => q('[data-titlebar-entry="more"]')!.click());
    expect(data.menus.at(-1)).toEqual({ owner: "titlebar.navMore", labels: ["agent-config.newAgent", "approvals.nav", "separator", "quick-chats.nav", "projects.nav", "delegations.nav"] });
  });
});

// Owner 2026-11-18: never a silent no-op — a greyed-out entry says why (tooltip, menu row title).
describe("an unavailable entry", () => {
  it("waiting for the host: disabled, its tooltip says it works once the host is connected; a click does nothing", () => {
    data.entries = ENTRIES.map((e) => (e.item.id === "approvals.nav" ? { ...e, mode: "disable", waiting: true, missing: ["approvals"] } : e));
    mount();
    const b = q('[data-titlebar-entry="approvals.nav"]') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.dataset.tip).toBe("approvals.nav\nmodules.waitingHost");
    expect(b.querySelector("[data-count-badge]")).toBeNull();
    act(() => b.click());
    expect(data.runs).toEqual([]);
  });

  it("missing a capability: the tooltip names it", () => {
    data.entries = ENTRIES.map((e) => (e.item.id === "delegations.nav" ? { ...e, mode: "disable", missing: ["cap.x"] } : e));
    mount();
    expect(q('[data-titlebar-entry="delegations.nav"]')!.dataset.tip).toBe('delegations.nav\nmodules.needsCapability:{"list":"cap.x"}');
    expect(unavailableWhy((k) => k, { waiting: true, missing: [] })).toBe("modules.waitingHost");
  });
});

describe("narrow window bar", () => {
  it("keeps 新建, folds the rest into one ⋯ with the 委托 + 审批 total; its list is flat (显示桌面 after the entries), 「更多 ›」 last", () => {
    data.width = 860;
    mount();
    expect(icons()).toEqual(["agent-config.newAgent", "fold"]);
    const fold = q('[data-titlebar-entry="fold"]')!;
    expect(fold.querySelector("[data-count-badge]")!.textContent).toBe("17");
    act(() => fold.click());
    expect(data.menus.at(-1)).toEqual({ owner: "titlebar.navFold", labels: ["quick-chats.nav", "projects.nav", "delegations.nav", "approvals.nav", "pane.desktop", "separator", "titlebar.entries.more"] });
  });

  it("wide but short of room for every entry: the ones that fit, then one ⋯ with the rest (their total) in place of 「更多」; 显示桌面 stays in the bar", () => {
    data.entries = [...ENTRIES, ...["a", "b", "c", "d", "e", "f"].map((x) => entry(`plugin.${x}`))];
    data.width = 1600;
    mount();
    expect(icons()).toContain("plugin.f");
    expect(icons().at(-1)).toBe("more");
    act(() => root!.unmount());
    root = createRoot(host);
    data.width = 940; // room for 10
    mount();
    expect(icons()).toEqual(["agent-config.newAgent", "quick-chats.nav", "projects.nav", "delegations.nav", "approvals.nav", "plugin.a", "plugin.b", "plugin.c", "plugin.d", "plugin.e", "show-desktop", "fold"]);
    const fold = q('[data-titlebar-entry="fold"]')!;
    expect(fold.querySelector("[data-count-badge]")).toBeNull();
    act(() => fold.click());
    expect(data.menus.at(-1)).toEqual({ owner: "titlebar.navFold", labels: ["plugin.f", "separator", "titlebar.entries.more"] });
  });

  it("two workspaces side by side fold it too", () => {
    data.width = 1200;
    data.panes = 2;
    mount();
    expect(icons()).toEqual(["agent-config.newAgent", "fold"]);
  });
});

describe("wiring (source)", () => {
  const src = (rel: string) => readFileSync(`src/renderer/src/${rel}`, "utf8");
  it("the bar's buttons press visibly (owner 2026-11-18): the shared icon-button shape (focus ring, disabled), a deeper pressed fill and a press-in, no-drag", () => {
    const bar = src("components/TitleBar.tsx");
    const line = bar.split("\n").find((l) => l.startsWith("const ICON_BTN = "))!;
    expect(line).toContain("${NO_DRAG} ${ICON_GHOST}");
    // The shared bar icon button: the Button shape (focus ring, disabled) with the press-icon utility (styles.css).
    expect(src("components/Button.tsx")).toContain("export const ICON_GHOST = `${btnShape({ icon: true })} text-muted hover:bg-hover hover:text-foreground ${PRESS_ICON}`;");
    expect(src("components/Button.tsx")).toMatch(/focus-visible:outline-2[^"]*disabled:opacity-40/);
  });
  it("the window bar draws the group right after the host picker", () => {
    expect(src("components/TitleBar.tsx")).toMatch(/<HostSwitcher \/>\s*<TitleBarEntries btn=\{ICON_BTN\} \/>/);
  });
  it("the roster sidebar has no entry list (search, the restore notice, the roster)", () => {
    const sidebar = src("components/Sidebar.tsx");
    expect(sidebar).not.toMatch(/<TopNav /);
    expect(sidebar.indexOf("data-sidebar-search")).toBeLessThan(sidebar.indexOf("<RestoreBanner compact />"));
  });
  it("新建智能体 is 「person +」 (the bow + with maid icons, test/agentIcons) and, like 快速启动, opens 快速启动's menu on right-click", () => {
    expect(src("modules/agent-config/index.ts")).toMatch(/icon: NewAgentIcon[^\n]*menu: \{ open: openQuickStartMenu/);
    expect(src("modules/quick-chats/index.ts")).toMatch(/menu: \{ open: openQuickStartMenu/);
  });
});
