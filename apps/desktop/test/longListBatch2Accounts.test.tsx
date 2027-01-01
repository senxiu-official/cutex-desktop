// @vitest-environment jsdom
// Long lists, batch 2 (owner 2026-12-19, docs/ui/long-list.md §3 rule 4; list inventory section 2, items 9–10): the 账号
// page is its list — 20 cards a page, dragging stays within the page, a card moved by keyboard keeps its page in view;
// a Profile's delete refused for agents still on it lists five and 「全部（M）›」 opens all of them in place.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const names = Array.from({ length: 25 }, (_, i) => `acct-${String(i + 1).padStart(2, "0")}`);
const fx = vi.hoisted(() => ({
  hostId: "list-host",
  list: null as unknown,
  api: { listProfiles: vi.fn(), patchProfile: vi.fn(), patchSettings: vi.fn(), deleteProfile: vi.fn() },
  loadQuota: vi.fn(),
  features: new Set<string>(),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => fx.api, bridge: { on: () => () => {} }, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({ ...(await importOriginal<object>()),
  useTargetApi: () => fx.api, useTargetHostId: () => fx.hostId, useTargetFeatures: () => fx.features, useTargetLoadQuota: () => fx.loadQuota,
  useTargetSidebar: () => ({ active: [], retired: [] }),
}));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({
  cachedProfileList: () => fx.list, cachedProfile: () => null, rememberProfileList: () => {}, updateCachedProfile: () => {},
}));
vi.mock("../src/renderer/src/modules/Outlet", () => ({ SettingsSections: () => null }));
vi.mock("../src/renderer/src/lib/useTransferTargets", () => ({ useTransferTargets: () => [] }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ useModelName: () => (name: string) => name }));
vi.mock("../src/renderer/src/lib/newAgentReturn", () => ({ noteNewAgentProfile: () => {}, useKeptNewAgentDraft: () => null }));
vi.mock("../src/renderer/src/components/settings/ProfileCard", () => ({ ProfileCard: ({ item }: { item: { name: string } }) => h("div", { role: "button", tabIndex: 0 }, item.name) }));
vi.mock("../src/renderer/src/components/settings/ProfileEditor", () => ({ ProfileEditor: () => null }));
vi.mock("../src/renderer/src/components/settings/NewProfileForm", () => ({ NewProfileForm: () => null }));
vi.mock("../src/renderer/src/components/settings/CopyProfileToHostDialog", () => ({ CopyProfileToHostDialog: () => null }));
const { useSettingsShelf } = await import("../src/renderer/src/lib/settingsShelf");
const { ProfilesPage } = await import("../src/renderer/src/components/settings/ProfilesSettings");
const { ProfileInUse } = await import("../src/renderer/src/components/settings/ProfileInUse");
const { stubInPlaceAbove } = await import("./helpers/inPlaceReveal");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  fx.hostId = "list-host";
  fx.features = new Set();
  fx.list = { defaultProfile: names[0], profiles: names.map((name) => ({ id: name, name, cliKind: "codex", source: "api-key" })) };
  fx.api.listProfiles.mockResolvedValue(fx.list);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  useSettingsShelf.setState({ open: true, params: { tab: "profiles" } });
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const cards = () => [...host.querySelectorAll<HTMLElement>("[data-profile-card]")].map((el) => el.getAttribute("data-profile-card"));
const flush = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); });

it.each(["success", "rejected", "null"])("review: conflict preserves group draft after profile refresh: %s", async result => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) { this.open = true; },
    close(this: HTMLDialogElement) { this.open = false; },
  });
  fx.features.add("same-service-profile-switch-v1");
  const group = { id: "gpt", name: "GPT", profileIds: [names[0]] };
  const groupsRead = vi.fn().mockResolvedValueOnce({ ok: true, value: { revision: 2, groups: [group] } })
    .mockResolvedValue({ ok: true, value: { revision: 3, groups: [group] } });
  const save = vi.fn().mockResolvedValue({ ok: false, code: "revision_conflict", message: "" });
  Object.assign(fx.api, { profileSwitchGroups: groupsRead, changeProfileSwitchGroup: save });
  await act(async () => root.render(h(ProfilesPage)));
  await flush();
  const click = async (button: HTMLElement) => act(async () => button.click());
  const label = (key: string) => [...document.querySelectorAll("button")].find(button => button.textContent === key)!;
  const second = () => document.querySelector<HTMLElement>(`[role=checkbox][aria-label="${names[1]}"]`);
  await click(host.querySelector<HTMLElement>("[data-switch-groups]")!);
  await click(label("sameService.edit"));
  await click(second()!);
  expect(second()?.getAttribute("aria-checked")).toBe("true");
  if (result === "rejected") fx.api.listProfiles.mockRejectedValueOnce(new Error("profile refresh interrupted"));
  if (result === "null") fx.api.listProfiles.mockResolvedValueOnce(null);
  await click(label("sameService.save"));
  await flush();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 2, operation: { kind: "update", ...group, profileIds: names.slice(0, 2) } }));
  expect(groupsRead).toHaveBeenCalledTimes(2);
  expect(document.querySelector("[data-switch-groups-dialog]")).not.toBeNull();
  expect(second()?.getAttribute("aria-checked")).toBe("true");
  expect(document.body.textContent).toContain("sameService.latest");
  if (result !== "success") {
    expect(document.body.textContent).toContain("sameService.directoryStale");
    expect(label("sameService.save").dataset.tip).toBe("sameService.directoryStale");
    await click(label("sameService.save"));
    expect(save).toHaveBeenCalledOnce();
    fx.api.listProfiles.mockResolvedValueOnce({
      defaultProfile: names[0], profiles: [{ id: names[0], name: names[0], cliKind: "codex", source: "api-key" }],
    });
    await click(label("hostAction.retry"));
    await flush();
    expect(document.body.textContent).not.toContain("sameService.directoryStale");
    expect(document.body.textContent).toContain(`sameService.missing {"name":"${names[1]}"}`);
    expect(label("sameService.save").dataset.tip).toBe("sameService.error.profile_not_found");
  } else {
    expect(label("sameService.save").dataset.tip).toBeUndefined();
  }
  fx.hostId = "other-host";
  fx.list = undefined;
  fx.api.listProfiles.mockRejectedValueOnce(new Error("other host unavailable"));
  await act(async () => root.render(h(ProfilesPage)));
  expect(document.querySelector("[data-switch-groups-dialog]")).toBeNull();
  expect(host.querySelector("[data-switch-groups]")).toBeNull();
});

describe("账号: the page is the list", () => {
  it("20 cards a page and the pager; page 2 has the other five", async () => {
    await act(async () => root.render(h(ProfilesPage)));
    await flush();
    expect(cards()).toHaveLength(20);
    expect(host.querySelector("[data-list-pager-range]")!.textContent).toBe('list.pager.range {"from":1,"to":20,"total":25}');
    act(() => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
    expect(cards()).toEqual(names.slice(20));
  });

  it("a card moved down by keyboard past the page's end: its page turns with it", async () => {
    await act(async () => root.render(h(ProfilesPage)));
    await flush();
    const last = host.querySelector<HTMLElement>('[data-profile-card="acct-20"]')!;
    act(() => { last.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true })); });
    await flush();
    // The order is now … 19, 21, 20, 22 …: page 2 starts with the moved card.
    expect(cards()).toEqual(["acct-20", "acct-22", "acct-23", "acct-24", "acct-25"]);
  });
});

// Review e86a1cf04 P2-4: another page or page size starts at the list's first card; a card moved by keyboard is brought
// where it is read even though it already had focus. Layout is stubbed (jsdom has none): the list scrolled 1000px past
// its top; a card 2000px down a 768px window.
describe("账号: where the page is scrolled", () => {
  const box = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  let scrolled: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled as never;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.hasAttribute("data-list-top")) return box(-1000, 4000);
      if (this.hasAttribute("data-profile-card")) return box(2000, 100);
      return box(0, 0);
    });
  });
  afterEach(() => vi.restoreAllMocks());
  const scrolledTo = () => scrolled.mock.contexts.map((el) => (el as Element).hasAttribute("data-list-top") ? "top" : (el as Element).getAttribute("data-profile-card"));

  it("the next page from the bottom of the list: back to its first card", async () => {
    await act(async () => root.render(h(ProfilesPage)));
    await flush();
    act(() => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
    expect(scrolledTo()).toEqual(["top"]);
  });
  // Review 5e8bb1fa5 P2-4: from page 2, 50 a page: the list's start is scrolled to once the 25 cards are drawn (scrolling
  // before, the browser's scroll anchoring kept the old rows in view); the size select keeps focus.
  it("another page size from page 2: back to the first card once the new rows are drawn; focus stays", async () => {
    await act(async () => root.render(h(ProfilesPage)));
    await flush();
    act(() => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
    const seen: number[] = [];
    scrolled.mockReset();
    scrolled.mockImplementation(() => { seen.push(cards().length); });
    const size = host.querySelector<HTMLSelectElement>("[data-list-page-size]")!;
    size.focus();
    act(() => { size.value = "50"; size.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(scrolledTo().length).toBeGreaterThan(0);
    expect(new Set(scrolledTo())).toEqual(new Set(["top"]));
    expect(seen.every((n) => n === 25)).toBe(true);
    expect(host.ownerDocument.activeElement).toBe(host.querySelector("[data-list-page-size]"));
    act(() => { size.value = "20"; size.dispatchEvent(new Event("change", { bubbles: true })); }); // remembered per list
  });
  it("a focused card moved by keyboard onto another page is scrolled to", async () => {
    await act(async () => root.render(h(ProfilesPage)));
    await flush();
    act(() => host.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
    scrolled.mockClear();
    // Page 2's first card (the order an earlier test saved stays: it is remembered per host) moves up onto page 1.
    const id = cards()[0]!;
    act(() => { host.querySelector<HTMLElement>(`[data-profile-card="${id}"]`)!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true })); });
    await flush();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(cards()).toHaveLength(20); // page 1
    expect(cards()).toContain(id);
    expect(scrolledTo()).toContain(id);
  });
});

describe("账号 › 删除时用到它的智能体", () => {
  const refusal = { code: "profile_in_use", message: "in use", sessions: Array.from({ length: 12 }, (_, i) => ({ cutexSessionId: `s${i}`, displayName: `agent-${String(i + 1).padStart(2, "0")}`, lifecycle: i < 3 ? ("retired" as const) : ("active" as const) })) };
  const shown = () => (host.textContent!.match(/agent-\d\d/g) ?? []);

  it("five here and 「全部（12）」; 全部 lists all twelve in place, 返回 goes back", async () => {
    await act(async () => root.render(h(ProfileInUse, { refusal: refusal as never, profile: "relay", onDeleteProfile: async () => {} })));
    expect(new Set(shown()).size).toBe(5);
    const all = host.querySelector<HTMLElement>("[data-settings-subpage]")!;
    expect(all.textContent).toContain('list.all {"n":12}');
    act(() => (all.querySelector("button") ?? all).click());
    expect(new Set(shown()).size).toBe(12);
    expect(host.querySelector("[data-settings-list-filter] input")).not.toBeNull();
    const back = [...host.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!;
    act(() => back.click());
    expect(new Set(shown()).size).toBe(5);
  });
});

// Review adabe3fc2 P2: 「全部」 near the top of the view turned the card into the whole list and the browser kept what was
// under it in place, so the view showed the list's end (y = −1928 to 299) and no row's delete. Opened in place, the
// list's start (its 返回 and filter) goes to the top of the view. jsdom has no layout: boxes are stubbed.
describe("账号 › 删除时用到它的智能体: 全部 shows the list's start (review adabe3fc2 P2)", () => {
  const refusal = { code: "profile_in_use", message: "in use", sessions: Array.from({ length: 32 }, (_, i) => ({ cutexSessionId: `s${i}`, displayName: `agent-${String(i + 1).padStart(2, "0")}`, lifecycle: "retired" as const })) };
  it("opened in place above the view: its start (返回 and the filter) is scrolled to the top", async () => {
    host.style.overflowY = "auto";
    const stub = stubInPlaceAbove();
    try {
      await act(async () => root.render(h(ProfileInUse, { refusal: refusal as never, profile: "relay", onDeleteProfile: async () => {} })));
      expect(stub.reveal).not.toHaveBeenCalled();
      const all = host.querySelector<HTMLElement>("[data-settings-subpage]")!;
      await act(async () => { (all.querySelector("button") ?? all).click(); await new Promise((r) => requestAnimationFrame(r)); });
      const start = host.querySelector("#profile-in-use-all")!.closest("[data-in-place-list]");
      expect(start).not.toBeNull();
      expect(start!.querySelector("[data-settings-list-filter]")).not.toBeNull();
      expect([...start!.querySelectorAll("button")].some((b) => b.textContent === "settings.back")).toBe(true);
      expect(stub.reveal).toHaveBeenCalledWith(start, { block: "start" });
    } finally {
      stub.restore();
    }
  });
});

// The config lists (MCP, skills, hooks, plugins, CORS, rewrite templates) share InPlaceList.
describe("InPlaceList", () => {
  it("five rows and 「全部（12）」; 全部 lists all twelve in place with a filter; 返回 goes back", async () => {
    const { InPlaceList } = await import("../src/renderer/src/components/settings/InPlaceList");
    const items = Array.from({ length: 12 }, (_, i) => `item-${String(i + 1).padStart(2, "0")}`);
    await act(async () => root.render(h(InPlaceList<string>, { id: "test.list", items, text: (x: string) => [x], basis: "basis", none: "none", row: (x: string) => h("p", { key: x }, x) })));
    const shown = () => host.textContent!.match(/item-\d\d/g) ?? [];
    expect(shown()).toEqual(items.slice(0, 5));
    act(() => host.querySelector<HTMLButtonElement>("[data-settings-subpage]")!.click());
    expect(shown()).toHaveLength(12);
    const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "item-11");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(shown()).toEqual(["item-11"]);
    act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!.click());
    expect(shown()).toEqual(items.slice(0, 5));
  });
});

// Review adabe3fc2 P3: the English 「删除账号并保留已归档成员」 ("Delete account 'GLM' and keep archived members") ran past
// the card's left edge: the actions under the list wrap their label inside the row instead of keeping one line.
describe("账号 › 删除时用到它的智能体: long action labels wrap (review adabe3fc2 P3)", () => {
  it("删除并保留已归档成员 and 删除这 N 个已归档的 may wrap and never grow past the row", async () => {
    const { PROFILE_DETACH_ARCHIVED_FEATURE } = await import("../src/renderer/src/lib/profileRefs");
    const { SESSION_FEATURES } = await import("../src/renderer/src/lib/menus");
    fx.features = new Set([PROFILE_DETACH_ARCHIVED_FEATURE, SESSION_FEATURES.delete]);
    const refusal = { code: "profile_in_use", message: "in use", sessions: Array.from({ length: 3 }, (_, i) => ({ cutexSessionId: `s${i}`, displayName: `agent-${i}`, lifecycle: "retired" as const })) };
    await act(async () => root.render(h(ProfileInUse, { refusal: refusal as never, profile: "GLM", onDeleteProfile: async () => {} })));
    const button = (key: string) => [...host.querySelectorAll("button")].find((b) => b.textContent!.includes(key))!;
    for (const key of ["settings.profile.refs.detachDelete", "settings.profile.refs.deleteArchived"]) {
      const classes = button(key).className.split(/\s+/);
      expect(classes, key).not.toContain("whitespace-nowrap");
      expect(classes, key).not.toContain("shrink-0");
      expect(classes, key).not.toContain("h-7");
      expect(classes, key).toEqual(expect.arrayContaining(["max-w-full", "min-w-0", "min-h-7"]));
    }
    // Armed (click once), the red face keeps to the row as well.
    act(() => button("settings.profile.refs.detachDelete").click());
    expect(button("settings.profile.refs.detachDeleteArmed").className.split(/\s+/)).toContain("max-w-full");
  });
});
