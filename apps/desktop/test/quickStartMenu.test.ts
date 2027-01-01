// 快速启动's right-click menu (owner 2026-12-16: a menu never waits on a load): it opens at once on the last account
// list and asks again behind it; never listed, it opens with 加载中… and fills in while it is still the open menu.
import { beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  cached: null as null | { defaultProfile: string | null; profiles: { id: string; name: string; model?: string }[] },
  load: null as null | Promise<unknown>,
  opened: [] as { labels: string[]; toggle?: boolean }[],
  stillOpen: true,
}));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ features: new Set(["human-create-session"]), newQuickChat: vi.fn() }) } }));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (k: string, v?: Record<string, unknown>) => (v ? `${k}(${Object.values(v).join(",")})` : k) }));
vi.mock("../src/renderer/src/components/EntityIcon", () => ({ EntityIcon: () => null }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ modelName: (m: string) => m }));
vi.mock("../src/renderer/src/lib/profileOrder", () => ({ applyProfileOrder: <T>(list: T[]) => list, profileOrderOf: () => [] }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => fx.cached, loadProfileList: () => fx.load }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({
  openMenuFrom: (_el: unknown, entries: ({ label: string } | "separator")[], options: { toggle?: boolean }) =>
    void fx.opened.push({ labels: entries.map((e) => (e === "separator" ? "-" : e.label)), toggle: options.toggle }),
  menuOpenFrom: () => fx.stillOpen,
}));
const { openQuickStartMenu } = await import("../src/renderer/src/lib/quickStartMenu");
const anchor = {} as HTMLElement;
const list = { defaultProfile: "Sol", profiles: [{ id: "sol", name: "Sol" }, { id: "kai", name: "Kai", model: "m1" }] };

beforeEach(() => {
  fx.cached = null;
  fx.opened = [];
  fx.stillOpen = true;
});

it("the last list: opens at once with it, asks again behind it without reopening", async () => {
  fx.cached = list;
  fx.load = Promise.resolve(list);
  openQuickStartMenu(anchor);
  expect(fx.opened).toEqual([{ labels: ["quick-chats.nav", "-", "Sol", "Kai"], toggle: undefined }]);
  await fx.load;
  await Promise.resolve();
  expect(fx.opened.length).toBe(1);
});

it("never listed: opens at once with 加载中…, then fills in the menu that is still open", async () => {
  let release!: (value: unknown) => void;
  fx.load = new Promise((resolve) => (release = resolve));
  openQuickStartMenu(anchor);
  expect(fx.opened).toEqual([{ labels: ["quick-chats.nav", "-", "common.loading"], toggle: undefined }]);
  release(list);
  await vi.waitFor(() => expect(fx.opened.length).toBe(2));
  expect(fx.opened[1]).toEqual({ labels: ["quick-chats.nav", "-", "Sol", "Kai"], toggle: false });
});

it("a failed list says why in the open menu; a closed menu is not reopened", async () => {
  fx.load = Promise.reject(new Error("down"));
  openQuickStartMenu(anchor);
  await vi.waitFor(() => expect(fx.opened.length).toBe(2));
  expect(fx.opened[1]!.labels).toEqual(["quick-chats.nav", "-", "quick-chats.profilesFailed(down)"]);
  fx.opened = [];
  fx.stillOpen = false;
  fx.load = Promise.resolve(list);
  openQuickStartMenu(anchor);
  await fx.load;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fx.opened.length).toBe(1);
});
