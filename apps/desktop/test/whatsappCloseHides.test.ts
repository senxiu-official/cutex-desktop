import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Closing WhatsApp's Shelf page only hides it (owner 2026-12-04): while main reads the bound tab, the page stays (its
// Shelf folds away), the tab keeps running, and after a restart the page is mounted in the background. 停止读取 /
// 解除绑定 (another or no bound tab) close it as before.
const KEY = "0a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
const OTHER = "1a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
type Inst = { kind: string; binding: { kind: string; hostId: string }; state: unknown };
const state = vi.hoisted(() => ({
  instances: {} as Record<string, Inst>,
  layout: { open: true, pages: [] as unknown[], shelves: [] as unknown[] } as Record<string, unknown>,
  collapsed: [] as string[],
  closedTabs: [] as string[],
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
  bridge: { browser: { forHost: () => ({ whatsAppWatch: async () => null, setWhatsAppWatch: async () => null, reserveOwnerTab: async () => ({ tabKey: KEY }), list: async () => [] }) } },
}));
vi.mock("../src/renderer/src/lib/sideLayoutStore", () => ({
  findInstanceAnywhere: (test: (inst: unknown, id: string) => boolean) => Object.entries(state.instances).find(([id, inst]) => test(inst, id))?.[0] ?? null,
  instanceAnywhere: (id: string) => state.instances[id],
  useSide: { subscribe: () => () => {}, getState: () => ({ layout: state.layout }) },
}));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ closeSideInstances: async () => {} }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ collapseShelfNow: (id: string) => state.collapsed.push(id) }));
vi.mock("../src/renderer/src/lib/sitePages", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/sitePages")>()),
  closeSitePageTab: async (_host: string, key: string) => { state.closedTabs.push(key); },
}));

const page = (id: string, tabKey: string) => ({ id, binding: { kind: "host", hostId: "local" }, state: { url: "https://web.whatsapp.com/", title: "", tabKey } });
const layoutWith = (shelf: { collapsed?: boolean; active: string }, open = true) => ({
  open,
  pages: [{ id: "pw", shelf: "s1", groups: [], cards: [{ id: "c1", tabs: ["w"], active: "w" }] }, { id: "px", shelf: "s1", groups: [], cards: [] }],
  shelves: [{ id: "s1", side: "right", options: { allowMixing: true, railPlacement: "outer" }, ...shelf }],
  activePage: shelf.active,
  instances: {},
});
const openedHeld = (reused: boolean) => vi.fn(() => ({ status: "opened" as const, instanceId: "w", pageId: "pw", reused, hold: { scope: "host:local", instanceId: "w", token: "t" } }));

beforeEach(async () => {
  state.instances = {};
  state.collapsed = [];
  state.closedTabs = [];
  const { resetSideHolds } = await import("../src/renderer/src/lib/sideKeep");
  resetSideHolds();
});

describe("closing WhatsApp's page", () => {
  it("while the tab is read: × hides it (hideOnClose true), its Shelf folds away when it was in view, the tab is not closed", async () => {
    const { closeWhatsAppPage, hideWhatsAppOnClose, useWhatsApp } = await import("../src/renderer/src/modules/whatsapp/whatsapp");
    useWhatsApp.setState({ watch: { tabKey: KEY, enabled: true, preview: false, status: "ready", linked: true } });
    state.instances = { w: { kind: "whatsapp.web", ...page("w", KEY) } as Inst };
    state.layout = layoutWith({ active: "pw" });
    expect(hideWhatsAppOnClose(page("w", KEY))).toBe(true);
    expect(state.collapsed).toEqual(["s1"]);
    // Not in view (another page of its Shelf, or the Shelf folded already): nothing moves.
    state.layout = layoutWith({ active: "px" });
    expect(hideWhatsAppOnClose(page("w", KEY))).toBe(true);
    state.layout = layoutWith({ active: "pw", collapsed: true });
    expect(hideWhatsAppOnClose(page("w", KEY))).toBe(true);
    // Its clean-up (should it run) never closes the tab and never counts as failed.
    expect(await closeWhatsAppPage(page("w", KEY))).toBe(true);
    expect(state.collapsed).toEqual(["s1"]);
    expect(state.closedTabs).toEqual([]);
  });

  it("停止读取 / 解除绑定 (not read, or another tab bound): closes the tab as before", async () => {
    const { closeWhatsAppPage, hideWhatsAppOnClose, useWhatsApp } = await import("../src/renderer/src/modules/whatsapp/whatsapp");
    state.instances = { w: { kind: "whatsapp.web", ...page("w", KEY) } as Inst };
    state.layout = layoutWith({ active: "pw" });
    useWhatsApp.setState({ watch: { tabKey: KEY, enabled: false, preview: false, status: "ready", linked: true } });
    expect(hideWhatsAppOnClose(page("w", KEY))).toBe(false);
    expect(await closeWhatsAppPage(page("w", KEY))).toBe(true);
    useWhatsApp.setState({ watch: { tabKey: OTHER, enabled: true, preview: false, status: "ready", linked: true } });
    expect(await closeWhatsAppPage(page("w", KEY))).toBe(true);
    useWhatsApp.setState({ watch: { tabKey: null, enabled: true, preview: false, status: "ready", linked: false } });
    expect(await closeWhatsAppPage(page("w", KEY))).toBe(true);
    expect(await closeWhatsAppPage(page("w", ""))).toBe(true);
    expect(state.closedTabs).toEqual([KEY, KEY, KEY]);
    expect(state.collapsed).toEqual([]);
  });

  it("taken away with its page (删除这一页, after the undo) while read: the page comes back in the background, the tab stays", async () => {
    const { closeWhatsAppPage, hideWhatsAppOnClose, wakeWhatsApp, useWhatsApp } = await import("../src/renderer/src/modules/whatsapp/whatsapp");
    useWhatsApp.setState({ watch: { tabKey: KEY, enabled: true, preview: false, status: "ready", linked: true } });
    const openHeld = openedHeld(false);
    expect(wakeWhatsApp({ openHeld }, false)).toBe("no"); // no page, and not allowed to make one: nothing
    state.instances = {};
    expect(hideWhatsAppOnClose(page("w", KEY))).toBe(false);
    expect(await closeWhatsAppPage(page("w", KEY))).toBe(true);
    expect(openHeld).toHaveBeenCalledExactlyOnceWith("whatsapp.web", { tabKey: KEY }, { binding: { kind: "host", hostId: "local" } });
    expect(state.closedTabs).toEqual([]);
  });
});

describe("wakeWhatsApp (the tab read in the background after a restart)", () => {
  it("opens the restored page held (never revealed); makes one only when allowed; nothing when held or not read", async () => {
    const { wakeWhatsApp, useWhatsApp } = await import("../src/renderer/src/modules/whatsapp/whatsapp");
    const { applyHold } = await import("../src/renderer/src/lib/sideKeep");
    const { useSideKeep } = await import("../src/renderer/src/lib/sideKeep");
    useWhatsApp.setState({ watch: { tabKey: KEY, enabled: false, preview: false, status: "ready", linked: true } });
    const reuse = openedHeld(true);
    expect(wakeWhatsApp({ openHeld: reuse }, true)).toBe("no");
    expect(reuse).not.toHaveBeenCalled();
    useWhatsApp.setState({ watch: { tabKey: KEY, enabled: true, preview: false, status: "ready", linked: true } });
    // A restored page: reused and held, wherever it is.
    state.instances = { w: { kind: "whatsapp.web", ...page("w", KEY) } as Inst };
    expect(wakeWhatsApp({ openHeld: reuse }, false)).toBe("held");
    expect(reuse).toHaveBeenCalledExactlyOnceWith("whatsapp.web", { tabKey: KEY }, { binding: { kind: "host", hostId: "local" } });
    // Held already (its Body's own hold): nothing more.
    const inst = { kind: "whatsapp.web", binding: { kind: "host" as const, hostId: "local" }, state: { tabKey: KEY }, v: 1, pinned: false } as never;
    useSideKeep.setState({ holds: applyHold({}, { scope: "host:local", id: "w", inst, keepAlive: "hidden", epoch: null, uncapped: true }, true).holds });
    expect(wakeWhatsApp({ openHeld: reuse }, true)).toBe("held");
    expect(reuse).toHaveBeenCalledTimes(1);
    // None restored: made anew in the background once allowed.
    useSideKeep.setState({ holds: {} });
    state.instances = {};
    const make = openedHeld(false);
    expect(wakeWhatsApp({ openHeld: make }, true)).toBe("created");
    // A refusal (Shelf / host not ready): tried again later.
    const refuse = vi.fn(() => ({ status: "unavailable" as const, reason: "scope-unsupported" as const }));
    expect(wakeWhatsApp({ openHeld: refuse }, true)).toBe("no");
  });
  it("a layout change from its own openHeld (the module wakes on those) never opens it again", async () => {
    const { wakeWhatsApp, useWhatsApp } = await import("../src/renderer/src/modules/whatsapp/whatsapp");
    useWhatsApp.setState({ watch: { tabKey: KEY, enabled: true, preview: false, status: "ready", linked: true } });
    const inner: string[] = [];
    const openHeld = vi.fn(() => {
      state.instances = { w: { kind: "whatsapp.web", ...page("w", KEY) } as Inst };
      inner.push(wakeWhatsApp({ openHeld }, true));
      return { status: "opened" as const, instanceId: "w", pageId: "pw", reused: false, hold: { scope: "host:local", instanceId: "w", token: "t" } };
    });
    expect(wakeWhatsApp({ openHeld }, true)).toBe("created");
    expect(openHeld).toHaveBeenCalledTimes(1);
    expect(inner).toEqual(["no"]);
  });
});

describe("the page holds itself mounted while its tab is read", () => {
  const SRC = join(__dirname, "../src/renderer/src/modules/whatsapp");
  it("an uncapped keepMounted hold; the browser body's own holds share it and never drop it", () => {
    const body = readFileSync(join(SRC, "WhatsAppSite.tsx"), "utf8");
    expect(body).toContain("const reading = useWhatsApp((s) => !!tabKey && !!s.watch?.enabled && s.watch.tabKey === tabKey);");
    expect(body.indexOf("markUncappedHold(id, true);")).toBeLessThan(body.indexOf("keepRef.current(true);"));
    expect(body).toContain("return keepRef.current(hold || wants.current.page);");
    expect(body).toContain("<SitePageBody {...props} keepMounted={keepMounted} site={WHATSAPP_SITE} />");
  });
  it("the module: × hides (declared, hideOnClose), wake on start / Shelf / host changes; nothing reaches main", () => {
    const index = readFileSync(join(SRC, "index.ts"), "utf8");
    expect(index).toContain("hideOnClose: hideWhatsAppOnClose,");
    expect(index).toContain("onClose: closeWhatsAppPage,");
    expect(index).not.toContain("closeSitePageTab");
    expect(index).toContain('wakeWhatsApp(ctx.services.side, !made) !== "no"');
  });
});
