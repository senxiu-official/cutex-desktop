// @vitest-environment jsdom
// Long lists, batch 2 (owner 2026-12-19; list inventory section 2, item 20): 项目页 › 设置 › 可见用户 shows five users by
// name and 「全部（M）›」, which lists every user in place (filter + pages, 返回).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UsersList } from "../src/shared/users";

const fx = vi.hoisted(() => {
  const state = { list: null as unknown, api: {} as object, features: new Set<string>(), load: async () => {} };
  return state;
});
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ locale: "en", t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({ ...(await original<object>()), useTargetApi: () => fx.api, useTargetFeatures: () => fx.features }));
vi.mock("../src/renderer/src/modules/users/hooks", async (original) => ({ ...(await original<object>()), useUsers: () => ({ list: fx.list, unsupported: false, error: null, load: fx.load }) }));

const { ProjectUsersTab } = await import("../src/renderer/src/modules/users/ProjectUsersTab");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AT = "2026-12-01T00:00:00Z";
const user = (i: number) => ({ id: `u${i}`, name: `person-${String(i).padStart(2, "0")}`, color: null, builtin: false, isOwner: false, grant: { projects: i % 2 ? ["desk"] : [], standaloneAgents: [], send: false }, createdAt: AT, updatedAt: AT });
let box: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  localStorage.clear();
  fx.list = { revision: 1, tokens: [], peers: [], settings: { ownerRequiresApproval: true },
    users: [{ id: "owner", name: "Owner", color: null, builtin: true, isOwner: true, grant: null, createdAt: AT, updatedAt: AT }, ...Array.from({ length: 11 }, (_, i) => user(11 - i))] } as unknown as UsersList;
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const openAll = () => act(() => { const all = box.querySelector<HTMLElement>("[data-settings-subpage]")!; (all.querySelector("button") ?? all).click(); });
const names = () => [...new Set(box.textContent!.match(/person-\d\d/g) ?? [])];

it("five users by name and 「全部（11）」 with how many see the project; 全部 lists all eleven; 返回 goes back", async () => {
  await act(async () => root.render(h(ProjectUsersTab, { hostId: "local", projectId: "desk" } as never)));
  expect(names()).toEqual(["person-01", "person-02", "person-03", "person-04", "person-05"]);
  const all = box.querySelector<HTMLElement>("[data-settings-subpage]")!;
  expect(all.textContent).toContain('users.project.summary {"n":11,"on":6}');
  act(() => (all.querySelector("button") ?? all).click());
  expect(names()).toHaveLength(11);
  act(() => [...box.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!.click());
  expect(names()).toHaveLength(5);
});

// Review e86a1cf04 P2-1: a write that failed for a user not shown (back on the preview, filtered out, another page) is
// said above the list with the user's name until dismissed.
it("a failed switch for a user no longer shown: a named notice above the list, until dismissed", async () => {
  fx.api = { patchUser: async () => { throw new Error("offline"); } };
  await act(async () => root.render(h(ProjectUsersTab, { hostId: "local", projectId: "desk" } as never)));
  openAll();
  await act(async () => box.querySelector<HTMLElement>('[data-testid="project-user-u8"] [role="switch"]')!.click());
  expect(box.querySelector('[data-project-user-failed-away]')).toBeNull(); // its row says it
  expect(box.textContent).toContain("users.error.other");
  act(() => [...box.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!.click());
  const away = box.querySelector<HTMLElement>('[data-project-user-failed-away="u8"]');
  expect(away?.textContent).toContain('users.project.failedNamed {"name":"person-08"}');
  expect(away?.textContent).toContain("users.error.other");
  act(() => away!.querySelector("button")!.click());
  expect(box.querySelector("[data-project-user-failed-away]")).toBeNull();
});

// Review e86a1cf04 P2-2: 「在设置中更改」 opens that user in Settings: past the card's five, 用户 › 全部.
it("「在设置中更改」 on a user past the card's five opens 用户 › 全部 at them", async () => {
  const { useApp } = await import("../src/renderer/src/store");
  const { useUserReveal } = await import("../src/renderer/src/modules/users/shared");
  const opened = vi.fn();
  useApp.setState({ openSettings: opened } as never);
  const list = fx.list as UsersList;
  fx.list = { ...list, users: list.users.map((u) => (u.id === "u9" ? { ...u, grant: { ...u.grant!, projects: "all" } } : u)) };
  await act(async () => root.render(h(ProjectUsersTab, { hostId: "local", projectId: "desk" } as never)));
  openAll();
  act(() => box.querySelector<HTMLElement>('[data-testid="project-users-settings"]')!.click());
  expect(opened).toHaveBeenCalledWith("access", { sub: "users" });
  expect(useUserReveal.getState().id).toBe("u9");
});

// Review 5e8bb1fa5 P2-1: the failed row is on this page but its error line is scrolled away (or under the pager): it is
// said above the list too, measured as Maid 的身份 does (readableInList); while the line is readable, only the row says
// it. jsdom has no layout: the line's box is stubbed.
it("a failure on this page whose line is scrolled away: named above the list; readable again: only the row", async () => {
  let lineTop = 100;
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = this.hasAttribute("data-project-user-error") ? lineTop : 0;
    const height = this.hasAttribute("data-project-user-error") ? 20 : 0;
    return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  try {
    fx.api = { patchUser: async () => { throw new Error("offline"); } };
    await act(async () => root.render(h(ProjectUsersTab, { hostId: "local", projectId: "desk" } as never)));
    openAll();
    await act(async () => box.querySelector<HTMLElement>('[data-testid="project-user-u1"] [role="switch"]')!.click());
    expect(box.querySelector("[data-project-user-error=u1]")).not.toBeNull();
    expect(box.querySelector("[data-project-user-failed-away]")).toBeNull(); // readable where it is
    lineTop = -500; // scrolled up out of view
    await act(async () => { window.dispatchEvent(new Event("scroll")); await new Promise(requestAnimationFrame); });
    expect(box.querySelector('[data-list-subpage-notice] [data-project-user-failed-away="u1"]')?.textContent).toContain('users.project.failedNamed {"name":"person-01"}');
    lineTop = 100;
    await act(async () => { window.dispatchEvent(new Event("scroll")); await new Promise(requestAnimationFrame); });
    expect(box.querySelector("[data-project-user-failed-away]")).toBeNull();
  } finally {
    rect.mockRestore();
  }
});

// Review 5d2720432 P2-1: the same on the card of five (not 全部): the note stays at the top of the view (sticky) while
// the card is on screen, closable; readable again, only the row says it.
it("on the card: a failure whose line is scrolled away is named in a sticky note", async () => {
  let lineTop = 100;
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const line = this.hasAttribute("data-project-user-error");
    const top = line ? lineTop : 0;
    return { top, bottom: top + (line ? 20 : 0), height: line ? 20 : 0, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  try {
    fx.api = { patchUser: async () => { throw new Error("offline"); } };
    await act(async () => root.render(h(ProjectUsersTab, { hostId: "local", projectId: "desk" } as never)));
    await act(async () => box.querySelector<HTMLElement>('[data-testid="project-user-u1"] [role="switch"]')!.click());
    expect(box.querySelector("[data-failed-away]")).toBeNull();
    lineTop = -500;
    await act(async () => { window.dispatchEvent(new Event("scroll")); await new Promise(requestAnimationFrame); });
    const note = box.querySelector<HTMLElement>("[data-failed-away]")!;
    expect(note.className).toContain("sticky");
    expect(note.getAttribute("role")).toBe("alert");
    expect(note.querySelector('[data-project-user-failed-away="u1"]')?.textContent).toContain('users.project.failedNamed {"name":"person-01"}');
    lineTop = 100;
    await act(async () => { window.dispatchEvent(new Event("scroll")); await new Promise(requestAnimationFrame); });
    expect(box.querySelector("[data-failed-away]")).toBeNull();
    lineTop = -500;
    await act(async () => { window.dispatchEvent(new Event("scroll")); await new Promise(requestAnimationFrame); });
    act(() => box.querySelector<HTMLElement>("[data-failed-away] button")!.click());
    expect(box.querySelector("[data-failed-away]")).toBeNull();
    expect(box.querySelector("[data-project-user-error=u1]")).toBeNull();
  } finally {
    rect.mockRestore();
  }
});

// Review adabe3fc2 P3: 「全部（45）」 at the card's end opened the list with lab-user-007 as the first full row; the list's
// start (返回, the filter, the first user) goes to the top of the view.
it("全部 opened above the view: the in-place list's start (返回 and the filter) is scrolled to the top", async () => {
  const { stubInPlaceAbove } = await import("./helpers/inPlaceReveal");
  box.style.overflowY = "auto";
  const stub = stubInPlaceAbove();
  try {
    await act(async () => root.render(h(ProjectUsersTab, { hostId: "local", projectId: "desk" } as never)));
    await act(async () => { openAll(); await new Promise((r) => requestAnimationFrame(r)); });
    const start = box.querySelector("#project-users-all")!.closest("[data-in-place-list]");
    expect(start).not.toBeNull();
    expect([...start!.querySelectorAll("button")].some((b) => b.textContent === "settings.back")).toBe(true);
    expect(stub.reveal).toHaveBeenCalledWith(start, { block: "start" });
  } finally {
    stub.restore();
  }
});
