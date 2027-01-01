// @vitest-environment jsdom
// The settings nav's groups after the owner's moves (2026-11-11): 你 on its own at the top, 键盘与手势 under 应用,
// 帮助 / 新功能 / 关于 as individual rows at the bottom; one 主人通知 (the four owner_notify levels in its card, not a band
// of 事件分级). Old deep links keep landing on the same pages (the grouping is display only).
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { stubServices } from "./serviceStub";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { MODULES } = await import("../src/renderer/src/modules/registry");
const { createModuleHost } = await import("../src/renderer/src/modules/host");
const { SLOT_SPECS } = await import("../src/renderer/src/modules/slots");
const { MOCK_NEW_FEATURES } = await import("../src/renderer/src/dev/mockFeatures");
const { movedSettingsRoute, NAV_PAGE_GROUPS, NAV_TAB_SETS, SETTINGS_NAV_UNTITLED, navGroupOf, navTabSetOf, settingsNavGroups, settingsNavPage, settingsNavRows, settingsTab, subPageOfAnchor } = await import("../src/renderer/src/lib/settingsNav");
const { OwnerNotifyLevelsContext, useOwnerNotifyLevelsLink } = await import("../src/renderer/src/lib/ownerNotifyLevels");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

async function pages() {
  const host = createModuleHost({ modules: MODULES, slots: SLOT_SPECS, host: { id: "local", kind: "local", features: new Set(MOCK_NEW_FEATURES) }, storage: memoryStorage(), services: () => stubServices(), log: () => {} });
  await host.idle();
  return host.snapshot("settings.page").filter((e) => e.mode === "show");
}

describe("settings nav groups", () => {
  const rowsOf = (groups: ReturnType<typeof settingsNavGroups>) => groups.map((g) => [g.group, settingsNavRows(g.entries).map((r) => (r.kind === "set" ? r.set.id : r.entry.item.page))] as const);
  it("你, 应用, {{智能体}}, 工具, 主机与数据, 更新与帮助: 29 rows, three of them sets of tabs", async () => {
    const groups = settingsNavGroups(await pages());
    expect(rowsOf(groups)).toEqual([
      ["you", ["quicknav", "me"]],
      ["app", ["general", "appearance", "conversation", "layout", "notifications", "shortcuts", "modules"]],
      ["agents", ["profiles", "runtime", "defaults", "instructions", "owner-variables", "collab"]],
      ["tools", ["mcp", "skills", "plugins", "hooks", "browser"]],
      ["hostData", ["hosts", "proxy", "usage", "archive", "storage"]],
      ["updates", ["updates", "help", "whats-new", "about"]],
    ]);
    expect(rowsOf(groups).flatMap(([, r]) => r)).toHaveLength(29);
    // 自定义桌面 is part of the guide (module start), not a page of its own (owner 2026-11-26).
    expect(groups.flatMap((g) => g.entries.map((e) => e.item.page))).not.toContain("customize-desktop");
  });

  it("window layout, MCP and updates group pages into tabs", async () => {
    const groups = settingsNavGroups(await pages());
    const sets = Object.fromEntries(groups.flatMap((g) => settingsNavRows(g.entries)).flatMap((r) => (r.kind === "set" ? [[r.set.id, r.entries.map((e) => e.item.page)]] : [])));
    expect(sets).toEqual({
      layout: ["sidebar", "sides", "tray", "desktop"],
      mcp: ["mcp", "registered-mcp"],
      updates: ["updates", "backend"],
    });
    const tools = groups.find((g) => g.group === "tools")!.entries;
    expect(tools.some((entry) => entry.item.page === "runtime-config")).toBe(false);
    const host = tools.find((entry) => entry.item.page === "mcp")!.item;
    expect(host.keywords).toEqual(expect.arrayContaining(["runtimeConfig.nav", "runtimeConfig.oldName"]));
    expect(host.sections?.some((section) => section.anchor === "sync")).toBe(true);
    expect([zhCN["runtimeConfig.nav"], en["runtimeConfig.nav"]]).toEqual(["MCP 与技能", "MCP & skills"]);
    for (const set of NAV_TAB_SETS) expect(zhCN[set.titleKey as keyof typeof zhCN], set.id).toBeTruthy();
  });

  it("a set with one page left is that page's own row (精简, a module off); detail pages still mark their parent", async () => {
    const all = await pages();
    const fewer = all.filter((e) => e.item.page !== "backend");
    const rows = settingsNavGroups(fewer).flatMap((g) => settingsNavRows(g.entries)).map((r) => (r.kind === "set" ? `set:${r.set.id}` : r.entry.item.page));
    expect(rows).toContain("updates");
    expect(rows).toContain("modules");
    expect(rows).not.toContain("set:updates");
    expect(navTabSetOf(all, "registered-mcp")).toBe(navTabSetOf(all, "mcp"));
    expect(settingsNavPage(all, "mcp")).toBe("mcp");
    expect(navTabSetOf([{ item: { page: "desk-pet", navParent: "modules" } }], "desk-pet")).toBeUndefined();
    expect(settingsNavPage(all, "next-up-states")).toBe("help");
    expect(navTabSetOf(all, "general")).toBeUndefined();
  });

  it("a display grouping: the modules still declare their old group; only 你 has no heading", async () => {
    const all = await pages();
    const declared = (p: string) => all.find((e) => e.item.page === p)!.item.group;
    expect(declared("me")).toBe("connection");
    expect(declared("mcp")).toBe("agents");
    expect(declared("modules")).toBe("system");
    expect(declared("shortcuts")).toBe("system");
    expect(declared("about")).toBe("system");
    for (const [page, group] of Object.entries(NAV_PAGE_GROUPS)) expect(navGroupOf({ page, group: declared(page) })).toBe(group);
    expect(SETTINGS_NAV_UNTITLED).toEqual(["you"]);
    expect([zhCN["settings.group.help"], zhCN["settings.group.you"]]).toEqual(["帮助与关于", "你"]);
    expect([en["settings.group.help"], en["settings.group.you"]]).toEqual(["Help & about", "You"]);
  });

  it("old deep links land on the same pages, and the nav marks them in their new group", async () => {
    const all = await pages();
    for (const tab of ["hosts", "proxy", "runtime"]) expect(navTabSetOf(all, tab)).toBeUndefined();
    for (const tab of ["hosts", "proxy", "runtime", "me", "shortcuts", "about", "whats-new", "help", "notifications", "modules"]) {
      expect(settingsTab({ tab })).toBe(tab);
      expect(settingsNavPage(all, tab)).toBe(tab);
      expect(all.some((e) => e.item.page === tab)).toBe(true);
    }
    expect(settingsTab({ tab: "runtime-config" })).toBe("mcp");
    expect(movedSettingsRoute("runtime-config", { anchor: "sync" })).toMatchObject({ tab: "mcp", focus: { anchor: "sync" } });
    expect(settingsTab({ tab: "features" })).toBe("modules");
    expect(movedSettingsRoute("features", { anchor: "module-browser" })).toMatchObject({ tab: "modules", focus: { anchor: "module-browser" } });
    for (const [anchor, tab] of [["artifacts.settings", "notifications"], ["artifacts.pageData", "storage"],
      ["remote-copies.settings", "storage"], ["workspace.viewerSettings", "conversation"]] as const) {
      expect(movedSettingsRoute("sides", { anchor })).toEqual({ tab, focus: { anchor } });
    }
    // Pages with a nav parent still mark the parent; anchors on moved pages stay on their page (no sub-page).
    for (const e of all.filter((x) => x.item.navParent)) expect(settingsNavPage(all, e.item.page)).toBe(e.item.navParent);
    const me = all.find((e) => e.item.page === "me")!.item;
    expect(subPageOfAnchor(me, "devices")).toBeUndefined();
  });

  it("settings search lists every page once, in the new nav order (details included)", async () => {
    const all = await pages();
    const ordered = settingsNavGroups(all, true).flatMap((g) => g.entries.map((e) => e.item.page));
    expect(new Set(ordered).size).toBe(all.length);
    expect(ordered.slice(0, 2)).toEqual(["quicknav", "me"]);
    expect(ordered.slice(ordered.indexOf("help"), ordered.indexOf("help") + 3)).toEqual(["help", "whats-new", "about"]);
  });
});

describe("主人通知's levels row (lib/ownerNotifyLevels)", () => {
  const render = async (node: ReactNode) => {
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(node));
    return { box, unmount: () => act(() => root.unmount()) };
  };
  function Card({ show }: { show: boolean }) {
    return h("div", { "data-card": "" }, useOwnerNotifyLevelsLink(show));
  }

  it("the card shows the notifications module's row while it shows its settings", async () => {
    const { box, unmount } = await render(h(OwnerNotifyLevelsContext, { value: { link: h("span", { "data-link": "" }, "preset") } }, h(Card, { show: true })));
    expect(box.querySelector("[data-card] [data-link]")).not.toBeNull();
    unmount();
  });

  it("no row (host without levels, no provider) or the card not showing its settings: nothing", async () => {
    const none = await render(h(OwnerNotifyLevelsContext, { value: { link: null } }, h(Card, { show: true })));
    const off = await render(h(OwnerNotifyLevelsContext, { value: { link: h("span", {}, "x") } }, h(Card, { show: false })));
    const bare = await render(h(Card, { show: true }));
    expect([none.box.textContent, off.box.textContent, bare.box.textContent]).toEqual(["", "", ""]);
    none.unmount();
    off.unmount();
    bare.unmount();
  });
});
