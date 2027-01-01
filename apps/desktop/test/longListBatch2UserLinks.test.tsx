// @vitest-environment jsdom
// Long lists batch 2, review e86a1cf04 P2-2 / P2-3: a link to one user (a device's 「打开用户」 from any page, a user just
// created) reaches them on the card when among its five, else on 用户 › 全部 at their page; 全部 keeps each user's
// 「已配对的主机」 link.
import { act, createElement as h, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRecord, UsersList } from "../src/shared/users";
import { PEERS_FEATURE } from "../src/shared/peers";

const fx = vi.hoisted(() => ({ list: null as UsersList | null, api: {} as Record<string, unknown> }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({ ...(await original<object>()), useTargetApi: () => fx.api, useTargetFeatures: () => new Set([PEERS_FEATURE]) }));
vi.mock("../src/renderer/src/modules/users/hooks", async (original) => ({
  ...(await original<object>()),
  useUsers: () => ({ list: fx.list, unsupported: false, error: null, load: async () => {} }),
}));

vi.mock("../src/renderer/src/modules/users/PeersSection", () => ({ PeersSection: ({ userId }: { userId: string | null }) => h("div", { "data-peers-user": userId ?? "" }) }));
const { UsersPeoplePart, UsersAllPart, UsersPeersPart } = await import("../src/renderer/src/modules/users/UsersPage");
const { openUser, useUserReveal, USERS_ANCHOR, PEERS_ANCHOR } = await import("../src/renderer/src/modules/users/shared");
const { useApp } = await import("../src/renderer/src/store");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AT = "2026-12-01T00:00:00Z";
const user = (i: number): UserRecord => ({
  id: `u${i}`, name: `p${String(i).padStart(2, "0")}`, color: null, builtin: false, isOwner: false, grant: { projects: [], standaloneAgents: [], send: false }, createdAt: AT, updatedAt: AT,
});
const owner: UserRecord = { id: "owner", name: "Owner", color: null, builtin: true, isOwner: true, grant: null, createdAt: AT, updatedAt: AT };
const usersList = (n: number, extra: Partial<UsersList> = {}): UsersList => ({
  revision: 1, users: [owner, ...Array.from({ length: n }, (_, i) => user(i + 1))], tokens: [], peers: [], settings: { ownerRequiresApproval: true }, ...extra,
});

let root: Root | undefined;
let box: HTMLDivElement;
let opened: ReturnType<typeof vi.fn>;
let scrolled: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  opened = vi.fn();
  useApp.setState({ openSettings: opened } as never);
  useUserReveal.setState({ id: null, n: 0 });
  scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled as never; // jsdom has none
});
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; box?.remove(); fx.list = null; });
const render = async (node: ReturnType<typeof h>) => {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  await act(async () => root!.render(node));
  return box;
};
const frames = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const lastScrolled = () => (scrolled.mock.contexts.at(-1) as Element | undefined)?.getAttribute("data-user-row");
const expanded = (out: HTMLElement) => out.querySelectorAll('button[aria-label="users.collapse"]').length;

describe("用户: a link to one user from any page (P2-2)", () => {
  it("a user among the card's five: the page with the card opens, and the card opens them", async () => {
    fx.list = usersList(10);
    openUser(fx.list.users, "u2");
    expect(opened).toHaveBeenCalledWith("access", { anchor: USERS_ANCHOR });
    const out = await render(h(UsersPeoplePart));
    await frames();
    expect(lastScrolled()).toBe("u2");
    expect(expanded(out)).toBe(1);
    expect(useUserReveal.getState().id).toBeNull();
  });
  it("a user past the five: 用户 › 全部", () => {
    fx.list = usersList(10);
    openUser(fx.list.users, "u9");
    expect(opened).toHaveBeenCalledWith("access", { sub: "users" });
    expect(useUserReveal.getState().id).toBe("u9");
  });
});

describe("用户: a user just created (P2-2)", () => {
  const add = async (out: HTMLElement, name: string, created: UserRecord) => {
    fx.api.createUser = vi.fn(async () => {
      fx.list = { ...fx.list!, users: [...fx.list!.users, created] };
      return { ok: true, value: { user: created, revision: 2 } };
    });
    await act(async () => [...out.querySelectorAll("button")].find((b) => b.textContent?.includes("users.add"))!.click());
    const input = out.querySelector<HTMLInputElement>('[data-testid="users-add"] input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => [...out.querySelectorAll("button")].find((b) => b.textContent === "users.addSubmit")!.click());
    await act(async () => root!.render(h(UsersPeoplePart))); // the listing read again after the write (useUsers load)
    await frames();
  };
  it("sorted past the card's five: 全部 opens at them", async () => {
    fx.list = usersList(10);
    const out = await render(h(UsersPeoplePart));
    await add(out, "zed", { ...user(50), name: "zed" });
    expect(opened).toHaveBeenCalledWith("access", { sub: "users" });
    expect(useUserReveal.getState().id).toBe("u50");
  });
  it("among the five: opened on the card", async () => {
    fx.list = usersList(10);
    const out = await render(h(UsersPeoplePart));
    await add(out, "aaa", { ...user(51), name: "aaa" });
    expect(opened).not.toHaveBeenCalledWith("access", { sub: "users" });
    expect(lastScrolled()).toBe("u51");
    expect(expanded(out)).toBe(1);
  });
});

describe("用户 › 全部: 「已配对的主机」 (P2-3)", () => {
  it("a user on page 2 with paired hosts keeps the link; it opens 互联主机 for that user", async () => {
    fx.list = usersList(25, { peers: [{ userId: "u23", peerHostId: "h1" }, { userId: "u23", peerHostId: "h2" }] as never });
    const out = await render(h(UsersAllPart));
    await act(async () => out.querySelector<HTMLElement>("[data-list-page-next]")!.click());
    expect(out.querySelector('[data-user-row="u23"]')).not.toBeNull();
    const links = [...out.querySelectorAll("button")].filter((b) => b.textContent === "users.summary.peers");
    expect(links).toHaveLength(1); // u23's: the only user with paired hosts
    await act(async () => links[0]!.click());
    expect(opened).toHaveBeenCalledWith("access", { anchor: PEERS_ANCHOR });
  });
});

// Review 5e8bb1fa5 P3: the user a 「已配对的主机」 link names stays the filter of 互联主机 when React mounts it twice
// (development StrictMode), and is taken once.
it("互联主机 keeps the linked user's filter through a double mount", async () => {
  fx.list = usersList(25, { peers: [{ userId: "u23", peerHostId: "h1" }] as never });
  const out = await render(h(UsersAllPart));
  await act(async () => out.querySelector<HTMLElement>("[data-list-page-next]")!.click());
  await act(async () => [...out.querySelectorAll("button")].find((b) => b.textContent === "users.summary.peers")!.click());
  await act(async () => root!.render(h(StrictMode, null, h(UsersPeersPart))));
  expect(box.querySelector("[data-peers-user]")?.getAttribute("data-peers-user")).toBe("u23");
});
