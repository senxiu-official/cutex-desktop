// @vitest-environment jsdom
// 浏览器身份 look in the renderer (owner 2026-12-02): the dialog offers 14 colours and 自定义 (#RRGGBB), a mark of 首字 /
// 图标 / 图片 (main's native picker; the dialog only previews), and saves only what changed. The same mark is drawn by the
// browser module and by 个人助理 → 浏览器身份. Against the browser module's in-memory mock bridge.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }), translate: (key: string) => key }));

const { mockBrowserIdentities } = await import("../src/renderer/src/modules/browser/mock");
const { IdentityEditDialog } = await import("../src/renderer/src/modules/browser/IdentityEditDialog");
const { watchBrowserIdentities, useBrowserIdentities } = await import("../src/renderer/src/modules/browser/identities");
const { BrowserIdentityMark } = await import("../src/renderer/src/components/BrowserIdentityMark");
const { browserIdentityCss } = await import("../src/renderer/src/lib/browserIdentityLook");
const { MARK_ICON_IDS } = await import("../src/shared/markIcons");
const { customIdentityColor, sameLook } = await import("../src/renderer/src/modules/browser/identityLook");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let ids: ReturnType<typeof mockBrowserIdentities>;
let unwatch: () => void;
const flush = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); });
const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel)!;
const click = (sel: string) => act(async () => { q(sel).click(); });
const type = async (sel: string, value: string) => {
  const el = q<HTMLInputElement>(sel);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const segment = (label: string) => act(async () => { [...document.body.querySelectorAll<HTMLButtonElement>("[data-identity-mark] button")].find((b) => b.textContent === label)!.click(); });

beforeEach(async () => {
  ids = mockBrowserIdentities();
  (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = ids;
  unwatch = watchBrowserIdentities();
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  await flush();
});
afterEach(() => { act(() => root.unmount()); div.remove(); unwatch(); delete (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities; });

describe("colour helpers", () => {
  it("a preset is its theme variable; the owner's colour is clamped per theme; typed hex is normalised", () => {
    expect(browserIdentityCss("lime")).toBe("var(--identity-lime)");
    expect(browserIdentityCss("#2a9d8f")).toBe("oklch(from #2a9d8f clamp(var(--identity-l-min), l, var(--identity-l-max)) c h)");
    expect(browserIdentityCss(null)).toBeUndefined();
    expect(customIdentityColor(" 2A9D8F ")).toBe("#2a9d8f");
    expect(customIdentityColor("#2A9D8")).toBeNull();
    expect(sameLook({ kind: "initial" }, undefined)).toBe(true);
    expect(sameLook({ kind: "icon", icon: "star" }, { kind: "icon", icon: "heart" })).toBe(false);
  });
});

describe("the mark", () => {
  it("draws the picture, the icon or the initial", async () => {
    await act(async () => root.render(h("div", null,
      h(BrowserIdentityMark, { color: "blue", look: { kind: "image", src: "data:image/png;base64,AA" }, initial: "W" }),
      h(BrowserIdentityMark, { color: "#2a9d8f", look: { kind: "icon", icon: "graduation-cap" }, initial: "S" }),
      h(BrowserIdentityMark, { color: null, initial: "个" }))));
    const marks = [...div.querySelectorAll<HTMLElement>("[data-identity-look]")];
    expect(marks.map((m) => [m.dataset.identityLook, m.dataset.identityBadge])).toEqual([["image", "blue"], ["icon", "#2a9d8f"], ["initial", "none"]]);
    expect(marks[0]!.getAttribute("src")).toBe("data:image/png;base64,AA");
    expect(marks[1]!.querySelector("svg")).not.toBeNull();
    expect(marks[2]!.textContent).toBe("个");
  });
});

describe("名称和外观", () => {
  const editing = (id: string) => useBrowserIdentities.getState().state!.identities.find((i) => i.id === id)!;

  it("offers 14 colours and 自定义; a typed colour saves as lowercase hex and a bad one blocks 保存", async () => {
    const update = vi.spyOn(ids, "update");
    await act(async () => root.render(h(IdentityEditDialog, { editing: editing("5e6f7a8b"), onClose: () => {} })));
    expect(document.body.querySelectorAll("[data-identity-color]")).toHaveLength(15);
    await click('[data-identity-color="custom"]');
    await type("[data-identity-hex]", "#12345");
    expect(q<HTMLButtonElement>("[data-identity-submit]").disabled).toBe(true);
    await type("[data-identity-hex]", "#2A9D8F");
    expect(q<HTMLButtonElement>("[data-identity-submit]").disabled).toBe(false);
    await click("[data-identity-submit]");
    await flush();
    expect(update).toHaveBeenCalledWith("5e6f7a8b", 1, { color: "#2a9d8f" });
    expect(editing("5e6f7a8b").color).toBe("#2a9d8f");
  });

  it("the default 个人 takes a colour (2026-12-02 bug: it stayed uncoloured)", async () => {
    const update = vi.spyOn(ids, "update");
    await act(async () => root.render(h(IdentityEditDialog, { editing: editing("default"), onClose: () => {} })));
    await click('[data-identity-color="amber"]');
    await click("[data-identity-submit]");
    await flush();
    expect(update).toHaveBeenCalledWith("default", 1, { color: "amber" });
    expect(editing("default").color).toBe("amber");
  });

  it("图标 saves the chosen icon; 首字 goes back to the initial", async () => {
    const update = vi.spyOn(ids, "update");
    await act(async () => root.render(h(IdentityEditDialog, { editing: editing("1a2b3c4d"), onClose: () => {} })));
    await segment("browser.identity.look.icon");
    // The folders' icon set (owner 2026-12-03, one icon set), in groups with a search.
    // The default icon `user` (a first-version name the folders' set lacks) is shown first, while chosen.
    expect(document.body.querySelectorAll("[data-identity-icon]").length).toBe(MARK_ICON_IDS.length + 1);
    expect(document.body.querySelector('[data-icon-group="current"] [data-identity-icon="user"]')).not.toBeNull();
    expect(document.body.querySelectorAll("[data-identity-icons] [data-icon-group]").length).toBeGreaterThan(8);
    await click('[data-identity-icon="briefcase"]');
    await click("[data-identity-submit]");
    await flush();
    expect(update).toHaveBeenLastCalledWith("1a2b3c4d", 1, { look: { kind: "icon", icon: "briefcase" } });
    expect(editing("1a2b3c4d").look).toEqual({ kind: "icon", icon: "briefcase" });
    act(() => root.render(h("div")));
    await act(async () => root.render(h(IdentityEditDialog, { editing: editing("1a2b3c4d"), onClose: () => {} })));
    expect(q("[data-identity-mark]").dataset.identityMark).toBe("icon");
    await segment("browser.identity.look.initial");
    await click("[data-identity-submit]");
    await flush();
    expect(update).toHaveBeenLastCalledWith("1a2b3c4d", 2, { look: { kind: "initial" } });
    expect(editing("1a2b3c4d").look).toBeUndefined();
  });

  it("图片 opens main's picker, previews it, and a new identity is created with that picture's token", async () => {
    const pick = vi.spyOn(ids, "pickImage" as never);
    const create = vi.spyOn(ids, "create");
    const created = vi.fn();
    await act(async () => root.render(h(IdentityEditDialog, { onClose: () => {}, onCreated: created })));
    await type("[data-identity-name]", "Family");
    await segment("browser.identity.look.image");
    await flush();
    expect(pick).toHaveBeenCalledTimes(1);
    expect(q("[data-identity-image]").dataset.identityImage).toBe("picked");
    expect(q("[data-identity-dialog] h2").previousElementSibling!.getAttribute("data-identity-look")).toBe("image");
    await click("[data-identity-submit]");
    await flush();
    const [, , , look] = create.mock.calls[0]!;
    expect(look).toMatchObject({ kind: "image", token: expect.stringMatching(/^[a-f0-9]{32}$/) });
    expect(created.mock.calls[0]![0].look).toMatchObject({ kind: "image" });
  });

  it("an older main without pictures: 图片 says so and 保存 waits", async () => {
    delete (ids as { pickImage?: unknown }).pickImage;
    await act(async () => root.render(h(IdentityEditDialog, { editing: editing("5e6f7a8b"), onClose: () => {} })));
    await segment("browser.identity.look.image");
    expect(q("[data-identity-image]").textContent).toContain("browser.identity.image.unavailable");
    expect(q<HTMLButtonElement>("[data-identity-pick-image]").disabled).toBe(true);
    expect(q<HTMLButtonElement>("[data-identity-submit]").disabled).toBe(true);
  });
});
