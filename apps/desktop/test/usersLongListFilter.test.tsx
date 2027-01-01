// @vitest-environment jsdom
// 长列表 C (docs/ui/long-list.md): Settings → 访问管理's user list and the full device list (全部设备) get a filter once
// long; the host page's first few devices (`limit`) keep their 「全部 N 个」 row and no filter.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UserRecord, UsersList, UserTokenRecord } from "../src/shared/users";

const fx = vi.hoisted(() => ({ list: null as UsersList | null }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/users/hooks", async (original) => ({
  ...(await original<object>()),
  useUsers: () => ({ list: fx.list, unsupported: false, error: null, load: async () => {} }),
  useUsersWrite: () => async () => null,
}));

vi.mock("../src/renderer/src/modules/users/shared", async (original) => ({ ...(await original<object>()), useOwnTokenId: () => "t3" }));
vi.mock("../src/renderer/src/lib/ownerDevices", async (original) => ({ ...(await original<object>()), useOwnerNewDevices: () => ({ devices: [{ tokenId: "t4" }] }) }));
const { UsersPeoplePart, UsersAllPart } = await import("../src/renderer/src/modules/users/UsersPage");
const { DevicesSection } = await import("../src/renderer/src/modules/users/DevicesSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORDS = ["Apple", "Banana", "Cherry", "Damson", "Elder", "Fig", "Grape", "Honeydew", "Kiwi", "Lemon"];
const AT = "2026-12-01T00:00:00Z";
const user = (name: string, i: number): UserRecord => ({
  id: `u${i}`, name, color: null, builtin: false, isOwner: false, grant: { projects: [], standaloneAgents: [], send: false }, createdAt: AT, updatedAt: AT,
});
const owner: UserRecord = { id: "owner", name: "Owner", color: null, builtin: true, isOwner: true, grant: null, createdAt: AT, updatedAt: AT };
const token = (name: string, i: number): UserTokenRecord => ({
  tokenId: `t${i}`, label: `${name}-label`, kind: "device", deviceName: `${name} phone`, platform: "android", createdAt: AT, lastUsedAt: AT, userId: "owner", pending: false,
});
const usersList = (): UsersList => ({
  revision: 1, users: [owner, ...WORDS.map(user)], tokens: WORDS.map(token), peers: [], settings: { ownerRequiresApproval: true },
});

let root: Root | undefined;
let box: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; box?.remove(); fx.list = null; });
const render = (node: ReturnType<typeof h>) => {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  act(() => root!.render(node));
  return box;
};
const setInput = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const filterInput = (out: HTMLElement) => out.querySelector("[data-settings-list-filter] input") as HTMLInputElement | null;
const shown = (out: HTMLElement, suffix = "") => WORDS.filter((w) => out.textContent!.includes(`${w}${suffix}`));

// Long lists batch 2 (owner 2026-12-19): the card shows the owner and four more with 「全部（M）›」 and no filter; the
// filter moved to the sub-page (UsersAllPart).
describe("用户 list: card of five, filter on the sub-page", () => {
  it("the card shows the owner then the first four by name, and no filter", () => {
    fx.list = usersList();
    const out = render(h(UsersPeoplePart));
    expect(shown(out)).toEqual(["Apple", "Banana", "Cherry", "Damson"]);
    expect(out.textContent).toContain("Owner");
    expect(out.querySelector("[data-list-preview]")?.getAttribute("data-list-preview")).toBe("11");
    expect(filterInput(out)).toBeNull();
  });
  it("the sub-page lists every user; a user's name narrows the rows", () => {
    fx.list = usersList();
    const out = render(h(UsersAllPart));
    expect(shown(out)).toHaveLength(10);
    const input = filterInput(out);
    expect(input).not.toBeNull();
    setInput(input!, "honey");
    expect(shown(out)).toEqual(["Honeydew"]);
    expect(out.textContent).not.toContain("Owner");
    setInput(input!, "zucchini");
    expect(shown(out)).toHaveLength(0);
  });
});

describe("用户: a link to a user past the card's five", () => {
  it("opens their editor in 全部", async () => {
    fx.list = usersList();
    const { revealUser, userOnCard } = await import("../src/renderer/src/modules/users/shared");
    expect(userOnCard(fx.list.users, "u2")).toBe(true); // Owner, Apple, Banana, Cherry, Damson
    expect(userOnCard(fx.list.users, "u9")).toBe(false); // Lemon
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled; // jsdom has none
    revealUser("u9");
    const out = render(h(UsersAllPart));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect((scrolled.mock.contexts.at(-1) as Element).getAttribute("data-user-row")).toBe("u9");
    const row = out.querySelector('[data-user-row="u9"]')!;
    expect(row).not.toBeNull();
    expect(out.querySelectorAll('button[aria-label="users.collapse"]')).toHaveLength(1);
  });
});

describe("设备 list: 长列表 C filter", () => {
  const write = async () => null;
  it("the full list (no limit) offers a filter; a device's name narrows the rows", () => {
    const list = usersList();
    const out = render(h(DevicesSection, { list, write, filter: { kind: "all" }, onFilter: () => {} }));
    expect(shown(out, " phone")).toHaveLength(10);
    const input = filterInput(out);
    expect(input).not.toBeNull();
    setInput(input!, "KIWI");
    expect(shown(out, " phone")).toEqual(["Kiwi"]);
    setInput(input!, "zucchini");
    expect(shown(out, " phone")).toHaveLength(0);
    expect(out.querySelector("[data-list-filter-none]")).not.toBeNull();
  });
  it("the host page's first few (a limit) get no filter", () => {
    const list = usersList();
    const out = render(h(DevicesSection, { list, write, filter: { kind: "all" }, onFilter: () => {}, limit: 8 }));
    expect(filterInput(out)).toBeNull();
    expect(out.querySelector("[data-long-list-bar]")).toBeNull();
  });
  // Review baad8760d: the chips a row shows (本机, 新设备) find it too.
  it("matches a device by the chips its row shows: this computer and new", () => {
    const out = render(h(DevicesSection, { list: usersList(), write, filter: { kind: "all" }, onFilter: () => {} }));
    setInput(filterInput(out)!, "users.person.thisDesktop");
    expect(shown(out, " phone")).toEqual(["Damson"]);
    setInput(filterInput(out)!, "ownerDev.newChip");
    expect(shown(out, " phone")).toEqual(["Elder"]);
  });
});
