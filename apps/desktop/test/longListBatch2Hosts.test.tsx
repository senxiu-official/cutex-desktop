// @vitest-environment jsdom
// Long lists, batch 2 (owner 2026-12-19, docs/ui/long-list.md §0; list inventory section 2, items 5–7): 访问 → 你的设备,
// 远程访问 → 已配对设备 and 主机 → 分组 show five rows and 「全部（M）›」 on their page; the sub-page lists them all, paged.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  api: {} as Record<string, unknown>,
  features: new Set<string>(),
  scopeHosts: [] as { id: string; label: string; color: string | null; indicator: { status: string } }[],
  save: async (_drafts: unknown) => true,
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ locale: "en", t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...(await original<object>()),
  useTargetApi: () => fx.api,
  useTargetFeatures: () => fx.features,
  useTargetHostId: () => "local",
  useTargetHostLabel: () => "EVA",
}));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({
  ...(await original<object>()),
  useHostScope: () => ({ hosts: fx.scopeHosts, host: (id: string) => fx.scopeHosts.find((x) => x.id === id), scope: { kind: "all" } }),
  useHostData: () => ({ daemon: { kind: "connected", baseUrl: "http://127.0.0.1:1", hostId: "local" } }),
  saveHostGroups: (drafts: unknown) => fx.save(drafts),
}));
vi.mock("../src/renderer/src/lib/hostAccess", async (original) => ({ ...(await original<object>()), useHostAccess: () => ({ token: null }) }));

const { ON_PAGE } = await import("../src/renderer/src/lib/listPages");
const { useApp } = await import("../src/renderer/src/store");
const { accessHostOrder } = await import("../src/renderer/src/lib/meAccess");
const { groupOnCard, revealHostGroup } = await import("../src/renderer/src/lib/hostGroupReveal");
const { USER_OWN_DEVICES_FEATURE } = await import("../src/shared/users");
const { OwnDevicesSection } = await import("../src/renderer/src/components/settings/MeOnHost");
const { PairingSection, PairedSubPage } = await import("../src/renderer/src/components/settings/RemoteAccess");
const { HostGroupsSection, HostGroupsSubPage, hostGroupRowId } = await import("../src/renderer/src/components/settings/HostGroupsSection");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let box: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
const flush = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); });
async function mount(node: React.ReactNode) {
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  act(() => root!.render(node));
  await flush();
}
const names = (prefix: string, within = "") => {
  const scope = within ? box!.querySelector(within) : box;
  return (scope?.textContent ?? "").match(new RegExp(`${prefix}-\\d+`, "g")) ?? [];
};
const type = (value: string) => {
  const input = box!.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
// Group names sit in their rename inputs.
const groupNames = (within = "") => [...(within ? box!.querySelector(within)! : box!).querySelectorAll("input")].map((i) => i.value).filter((v) => v.startsWith("group-"));
const distinct = (xs: string[]) => [...new Set(xs)];
let open: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  localStorage.clear();
  open = vi.spyOn(useApp.getState(), "openSettings").mockImplementation(() => {});
});
afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  box = root = null;
  open.mockRestore();
});
const at = (i: number) => new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString();

describe("访问 › 你的设备", () => {
  // Device 0 is this desktop; the rest were used later the higher their number.
  const devices = Array.from({ length: 12 }, (_, i) => ({
    tokenId: `t${i}`, label: `mine-${i}`, deviceName: `mine-${i}`, kind: "device", platform: "android", createdAt: at(0), lastUsedAt: at(i), current: i === 0,
  }));
  beforeEach(() => {
    fx.features = new Set([USER_OWN_DEVICES_FEATURE]);
    fx.api = { usersMeDevices: async () => ({ ok: true, value: { devices } }) };
  });

  it("the card: this computer, then the most recent four, and 「全部（12）」 to the sub-page", async () => {
    await mount(h(OwnDevicesSection, { hostId: "local" }));
    expect(distinct(names("mine", "[data-list-preview]"))).toEqual(["mine-0", "mine-11", "mine-10", "mine-9", "mine-8"]);
    expect(box!.querySelector("[data-list-basis]")!.textContent).toBe("list.basis.thisComputerRecent");
    const all = box!.querySelector<HTMLElement>("[data-settings-subpage]")!;
    expect(all.textContent).toContain('list.all {"n":12}');
    act(() => (all.querySelector("button") ?? all).click());
    expect(open).toHaveBeenCalledWith("access", { sub: "own-devices" });
  });

  it("the sub-page: all twelve, filtered by name", async () => {
    await mount(h(OwnDevicesSection, { hostId: "local", all: true }));
    expect(distinct(names("mine"))).toHaveLength(12);
    type("mine-7");
    expect(distinct(names("mine"))).toEqual(["mine-7"]);
  });
});

describe("远程访问 › 已配对设备", () => {
  const tokens = Array.from({ length: 9 }, (_, i) => ({ tokenId: `p${i}`, label: `phone-${i}`, deviceName: `phone-${i}`, createdAt: at(i), lastUsedAt: null, kind: "device" }));
  beforeEach(() => {
    fx.features = new Set();
    fx.api = { clientTokens: async () => tokens };
  });

  it("the card: five, newest first, and 「全部（9）」 to the sub-page", async () => {
    await mount(h(PairingSection));
    const rows = distinct(names("phone", "[data-list-preview]"));
    expect(rows).toHaveLength(ON_PAGE);
    expect(rows[0]).toBe("phone-8");
    const all = box!.querySelector<HTMLElement>("[data-settings-subpage]")!;
    expect(all.textContent).toContain('list.all {"n":9}');
    act(() => (all.querySelector("button") ?? all).click());
    expect(open).toHaveBeenCalledWith("access", { sub: "paired" });
  });

  it("the sub-page: all nine with the pager", async () => {
    await mount(h(PairedSubPage));
    expect(distinct(names("phone"))).toHaveLength(9);
    type("phone-3");
    expect(distinct(names("phone"))).toEqual(["phone-3"]);
  });
});

describe("你 › 你在各主机上: order", () => {
  const hosts = ["host 10", "Alpha", "host 2", "here"].map((label) => ({ id: label === "here" ? "local" : label, label }));
  it("this computer first, then by name (numbers by value)", () => {
    expect(accessHostOrder(hosts).map((x) => x.label)).toEqual(["here", "Alpha", "host 2", "host 10"]);
  });
  it("a desktop-only computer is left out", () => {
    expect(accessHostOrder(hosts, true).map((x) => x.label)).toEqual(["Alpha", "host 2", "host 10"]);
  });
});

describe("主机 › 分组", () => {
  const groups = Array.from({ length: 7 }, (_, i) => ({ id: `g${i}`, name: `group-${i}`, hosts: [] }));
  let before: unknown;
  beforeEach(() => {
    before = useApp.getState().hosts;
    useApp.setState({ hosts: { ...(useApp.getState().hosts ?? {}), hosts: [], groups } as never });
  });
  afterEach(() => { useApp.setState({ hosts: before as never }); });

  it("the card: the first five in your order and 「全部（7）」", async () => {
    await mount(h(HostGroupsSection));
    expect(groupNames("[data-list-preview]")).toEqual(["group-0", "group-1", "group-2", "group-3", "group-4"]);
    expect(box!.querySelector("[data-list-basis]")!.textContent).toBe("list.basis.yourOrder");
    const all = box!.querySelector<HTMLElement>("[data-settings-subpage]")!;
    act(() => (all.querySelector("button") ?? all).click());
    expect(open).toHaveBeenCalledWith("hosts", { sub: "groups" });
  });

  it("a group's member chips: the members first, five chips, then 「+3」 shows the rest", async () => {
    fx.scopeHosts = Array.from({ length: 8 }, (_, i) => ({ id: `h${i + 1}`, label: `host-${i + 1}`, color: null, indicator: { status: "online" } }));
    useApp.setState({ hosts: { ...(useApp.getState().hosts ?? {}), hosts: [], groups: [{ id: "g", name: "group-x", hosts: ["h7"] }] } as never });
    await mount(h(HostGroupsSection));
    const chips = () => [...box!.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].map((b) => b.textContent).filter((x) => x?.startsWith("host-"));
    expect(chips()).toEqual(["host-7", "host-1", "host-2", "host-3", "host-4"]);
    const more = box!.querySelector<HTMLButtonElement>("[data-group-members-more]")!;
    expect(more.textContent).toBe('list.moreN {"n":3}');
    act(() => more.click());
    expect(chips()).toHaveLength(8);
    fx.scopeHosts = [];
  });

  it("a link to a group past the card's five: 全部 turns to its page and the row is there", async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ id: `m${i}`, name: `group-${i}`, hosts: [] }));
    useApp.setState({ hosts: { ...(useApp.getState().hosts ?? {}), hosts: [], groups: many } as never });
    expect(groupOnCard(4)).toBe(true);
    expect(groupOnCard(5)).toBe(false);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled; // jsdom has none
    revealHostGroup("m22");
    await mount(h(HostGroupsSubPage));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect((scrolled.mock.contexts[0] as Element).id).toBe(hostGroupRowId("m22"));
    expect(groupNames()).toContain("group-22");
    expect(box!.querySelector(`#${CSS.escape(hostGroupRowId("m22"))}`)).not.toBeNull();
    expect(box!.querySelector("[data-list-page][aria-current=page]")?.textContent).toBe("2");
  });

  // Review e86a1cf04 P3: a new group goes last in your order; past the card's five, 全部 opens at it.
  it("a group created with seven already: 全部 opens at the new group", async () => {
    const valid = groups.map((g, i) => ({ ...g, id: `grp-000${i}` })); // ids as main assigns them
    useApp.setState({ hosts: { ...(useApp.getState().hosts ?? {}), groups: valid } as never });
    fx.save = async (drafts) => {
      const list = drafts as { name: string; hosts: string[] }[];
      useApp.setState({ hosts: { ...(useApp.getState().hosts ?? {}), groups: list.map((d, i) => ({ id: i < valid.length ? valid[i]!.id : "grp-new", name: d.name, hosts: d.hosts })) } as never });
      return true;
    };
    await mount(h(HostGroupsSection));
    act(() => [...box!.querySelectorAll("button")].find((b) => b.textContent === "hostGroups.new")!.click());
    await act(async () => [...box!.querySelectorAll("button")].find((b) => b.textContent === "hostGroups.create")!.click());
    await flush();
    expect(open).toHaveBeenCalledWith("hosts", { sub: "groups" });
    const { useHostGroupReveal } = await import("../src/renderer/src/lib/hostGroupReveal");
    expect(useHostGroupReveal.getState().id).toBe("grp-new");
    useHostGroupReveal.setState({ id: null });
    fx.save = async () => true;
  });

  it("the sub-page: all seven in your order", async () => {
    await mount(h(HostGroupsSubPage));
    expect(groupNames()).toEqual(groups.map((g) => g.name));
  });
});
