import { describe, expect, it, vi } from "vitest";

// Moving a saved 浏览器 card of the bound WhatsApp tab to WhatsApp's own page (owner 2026-12-04): the tab is claimed while
// the card closes (so the browser module's close leaves the tab alone), then the page opens with the same key.
const KEY = "0a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
const state = vi.hoisted(() => ({ instances: {} as Record<string, { kind: string; binding: { kind: string; hostId: string }; state: unknown }>, claimedAtClose: [] as boolean[] }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/sideLayoutStore", () => ({
  findInstanceAnywhere: (test: (inst: unknown, id: string) => boolean) => Object.entries(state.instances).find(([id, inst]) => test(inst, id))?.[0] ?? null,
  instanceAnywhere: (id: string) => state.instances[id],
  useSide: { subscribe: () => () => {} },
}));
vi.mock("../src/renderer/src/lib/shelves", () => ({ collapseShelfNow: () => {} }));
vi.mock("../src/renderer/src/lib/sideServices", async () => {
  const { siteTabClaimed } = await import("../src/renderer/src/lib/sitePages");
  return { closeSideInstances: async (ids: string[]) => { for (const id of ids) { state.claimedAtClose.push(siteTabClaimed("local", KEY)); delete state.instances[id]; } } };
});

describe("moveWhatsAppBrowserCard", () => {
  it("closes the 浏览器 card while the tab is claimed, then opens WhatsApp's page with the key (no reveal)", async () => {
    const { moveWhatsAppBrowserCard, useWhatsApp } = await import("../src/renderer/src/modules/whatsapp/whatsapp");
    const { siteTabClaimed } = await import("../src/renderer/src/lib/sitePages");
    vi.useFakeTimers();
    state.instances = {
      a: { kind: "browser.tab", binding: { kind: "host", hostId: "local" }, state: { url: "https://web.whatsapp.com/", title: "WhatsApp", tabKey: KEY } },
      b: { kind: "browser.tab", binding: { kind: "host", hostId: "local" }, state: { url: "https://example.org/", title: "x", tabKey: "1a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d" } },
    };
    useWhatsApp.setState({ watch: { tabKey: KEY, enabled: true, preview: false, status: "ready", linked: true } });
    const open = vi.fn(() => ({ status: "opened" as const, instanceId: "w", where: "card" as const, pageId: "p", reused: false }));
    const done = moveWhatsAppBrowserCard({ open });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await done).toBe(true);
    expect(state.claimedAtClose).toEqual([true]);
    expect(Object.keys(state.instances)).toEqual(["b"]);
    expect(siteTabClaimed("local", KEY)).toBe(false);
    expect(open).toHaveBeenCalledExactlyOnceWith("whatsapp.web", { tabKey: KEY }, { binding: { kind: "host", hostId: "local" }, reveal: false, focus: false });
    // Nothing left to move: no second page open.
    expect(await moveWhatsAppBrowserCard({ open })).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  }, 30_000);
});
