// @vitest-environment jsdom
// 项目可用 Profile (owner 2026-12-15), renderer side: 项目 › 设置 › 可用 Profile (module profile-scope) edits the list and the
// default and saves the whole setting with its revision; the save waits with its reason (nothing changed, a default
// that is not ticked); an ID the host no longer has stays by its ID and can be removed; a conflict reads again. The tags:
// 「项目默认」 / 「范围外」 beside a Profile choice, 「不在项目可用范围」 on a member. Nothing without the capability.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  features: new Set(["project-profile-scope-v1"]),
  value: { revision: 3, allowedProfileIds: ["gamma", "old-relay"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: ["alden"] } as Record<string, unknown>,
  reads: 0,
  readResult: null as unknown,
  noList: false,
  writes: [] as unknown[],
  writeResult: null as unknown,
  toasts: [] as string[],
  sidebar: { active: [{ cutexSessionId: "alden", displayName: "Alden" }], retired: [], hostRows: { alden: { projectId: "desktop" } } },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m, bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => ({
    projectProfileScope: async () => (fx.reads++, fx.readResult ?? { ok: true, value: structuredClone(fx.value) }),
    setProjectProfileScope: async (_p: string, write: unknown) => (fx.writes.push(write), fx.writeResult ?? { ok: true, value: { ...(write as object), revision: 4, outOfScopeMemberSessionIds: [] } }),
  }),
}));
const profiles = [
  { id: "gamma", name: "gamma", cliKind: "codex" },
  { id: "pro", name: "pro", cliKind: "codex" },
];
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({
  ...(await original<object>()),
  cachedProfileList: () => (fx.noList ? null : { defaultProfile: "gamma", profiles }),
  loadProfileList: async () => {
    if (fx.noList) throw new Error("profile_list_refused: GET /v2/profiles failed");
    return { defaultProfile: "gamma", profiles };
  },
  onProfileListChange: () => () => {},
}));
vi.mock("../src/renderer/src/components/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({ ...(await original<object>()), useHostData: () => ({ daemon: { kind: "connected" } }) }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: (m: string) => fx.toasts.push(m) }));
vi.mock("../src/renderer/src/store", async (original) => ({
  ...(await original<object>()),
  featuresOf: () => fx.features,
  sidebarOf: () => fx.sidebar,
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProfileScopeEditor } = await import("../src/renderer/src/modules/profile-scope/Editor");
const { ProfileScopeTag, MemberScopeTag } = await import("../src/renderer/src/components/ProfileScopeTag");
const { useProfileScopes, loadProfileScope } = await import("../src/renderer/src/lib/profileScope");

let root: Root | null = null;
let host: HTMLDivElement;
const q = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });

beforeEach(() => {
  fx.features = new Set(["project-profile-scope-v1"]);
  fx.value = { revision: 3, allowedProfileIds: ["gamma", "old-relay"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: ["alden"] };
  fx.reads = 0;
  fx.readResult = null;
  fx.noList = false;
  fx.sidebar = { active: [{ cutexSessionId: "alden", displayName: "Alden" }], retired: [], hostRows: { alden: { projectId: "desktop" } } };
  fx.writes = [];
  fx.writeResult = null;
  fx.toasts = [];
  useProfileScopes.setState({ reads: {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const renderEditor = async () => {
  act(() => root!.render(h(ProfileScopeEditor, { hostId: "local", projectId: "desktop" } as never)));
  await flush();
};
const box = (id: string) => q(`[data-profile-scope-item="${id}"] [role="checkbox"], [data-profile-scope-item="${id}"] input[type="checkbox"], [data-profile-scope-item="${id}"] button`)!;
const save = () => q<HTMLButtonElement>("[data-profile-scope-save]")!;

describe("项目 › 设置 › 可用 Profile", () => {
  it("shows the host's Profiles ticked by the list, a deleted ID by its ID, the default, and the members outside", async () => {
    await renderEditor();
    expect(q('[data-profile-scope-item="gamma"]')!.hasAttribute("data-profile-scope-on")).toBe(true);
    expect(q('[data-profile-scope-item="pro"]')!.hasAttribute("data-profile-scope-on")).toBe(false);
    const gone = q('[data-profile-scope-item="old-relay"]')!;
    expect(gone.hasAttribute("data-profile-scope-gone")).toBe(true);
    expect(gone.textContent).toContain("old-relay");
    expect(gone.textContent).toContain("profile-scope.deleted");
    expect(q('[data-profile-scope-item="gamma"]')!.textContent).toContain("profileScope.tag.default");
    expect(q("[data-profile-scope-out]")!.textContent).toContain("Alden");
    // Nothing changed yet: the save says why it waits (stays focusable, aria-disabled).
    expect(save().getAttribute("aria-disabled")).toBe("true");
    expect(save().getAttribute("data-disabled-reason")).toBe("profile-scope.reason.unchanged");
  });

  it("ticking off the default: the save waits with the reason; removing a deleted ID and saving writes the whole setting with the revision", async () => {
    await renderEditor();
    act(() => box("gamma").click());
    expect(save().getAttribute("data-disabled-reason")).toMatch(/^profile-scope\.reason\.default/);
    act(() => save().click());
    expect(fx.writes).toEqual([]);
    act(() => box("gamma").click());
    act(() => box("pro").click());
    act(() => q<HTMLButtonElement>('[data-profile-scope-item="old-relay"] button[aria-label^="profile-scope.remove"]')!.click());
    expect(q('[data-profile-scope-item="old-relay"]')).toBeNull();
    expect(save().getAttribute("aria-disabled")).not.toBe("true");
    act(() => save().click());
    await flush();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma", "pro"], defaultProfileId: "gamma" }]);
    expect(fx.toasts).toEqual(["profile-scope.saved"]);
  });

  it("a conflict says so with its code and reads the setting again", async () => {
    await renderEditor();
    fx.writeResult = { ok: false, code: "project_profile_scope_revision_conflict", message: "changed elsewhere" };
    act(() => box("pro").click());
    const before = fx.reads;
    act(() => save().click());
    await flush();
    expect(fx.toasts[0]).toContain("project_profile_scope_revision_conflict");
    expect(fx.reads).toBe(before + 1);
  });
});

describe("a newer setting while editing (review of 88b3e60d, P1)", () => {
  const otherDevice = { revision: 4, allowedProfileIds: ["pro"], defaultProfileId: "pro", outOfScopeMemberSessionIds: [] };

  it("a conflict shows what is saved now; the old draft is not sent with the new revision until the owner keeps it", async () => {
    await renderEditor();
    act(() => box("pro").click());
    fx.writeResult = { ok: false, code: "project_profile_scope_revision_conflict", message: "changed elsewhere" };
    fx.value = otherDevice;
    act(() => save().click());
    await flush();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma", "old-relay", "pro"], defaultProfileId: "gamma" }]);
    expect(q("[data-profile-scope-stale]")!.textContent).toContain("profile-scope.staleNow");
    expect(save().getAttribute("data-disabled-reason")).toBe("profile-scope.reason.stale");
    act(() => save().click());
    await flush();
    expect(fx.writes).toHaveLength(1);
    // Kept on top of revision 4 after seeing it: the next save goes with 4.
    fx.writeResult = null;
    act(() => q<HTMLButtonElement>("[data-profile-scope-keep-mine]")!.click());
    expect(q("[data-profile-scope-stale]")).toBeNull();
    act(() => save().click());
    await flush();
    expect(fx.writes[1]).toEqual({ expectedRevision: 4, allowedProfileIds: ["gamma", "old-relay", "pro"], defaultProfileId: "gamma" });
  });

  it("a refresh elsewhere while editing (no conflict yet) waits the same way; 载入最新设置 shows the new setting", async () => {
    await renderEditor();
    act(() => box("pro").click());
    fx.value = otherDevice;
    await act(async () => loadProfileScope("local", "desktop"));
    await flush();
    expect(q("[data-profile-scope-stale]")).not.toBeNull();
    act(() => save().click());
    await flush();
    expect(fx.writes).toEqual([]);
    act(() => q<HTMLButtonElement>("[data-profile-scope-load-latest]")!.click());
    expect(q('[data-profile-scope-item="pro"]')!.hasAttribute("data-profile-scope-on")).toBe(true);
    expect(q('[data-profile-scope-item="gamma"]')!.hasAttribute("data-profile-scope-on")).toBe(false);
    expect(save().getAttribute("data-disabled-reason")).toBe("profile-scope.reason.unchanged");
  });
});

describe("read failures (review of 88b3e60d, P3)", () => {
  it("a failed Profile list shows its code with a retry instead of reading forever", async () => {
    fx.noList = true;
    await renderEditor();
    expect(q('[data-profile-scope-state="loading"]')).toBeNull();
    expect(q('[data-profile-scope-state="profiles-failed"]')!.textContent).toContain("profile_list_refused");
    fx.noList = false;
    act(() => q<HTMLButtonElement>('[data-profile-scope-state="profiles-failed"] button')!.click());
    await flush();
    expect(q("[data-profile-scope-list]")).not.toBeNull();
  });

  it("a later refused read keeps the last value, marked, with the code and a retry", async () => {
    await renderEditor();
    fx.readResult = { ok: false, code: "some_new_code", message: "refused" };
    await act(async () => loadProfileScope("local", "desktop"));
    await flush();
    expect(q('[data-profile-scope-state="read-stale"]')!.textContent).toContain("some_new_code");
    expect(q("[data-profile-scope-list]")).not.toBeNull();
    fx.readResult = null;
    const before = fx.reads;
    act(() => q<HTMLButtonElement>('[data-profile-scope-state="read-stale"] button')!.click());
    await flush();
    expect(fx.reads).toBe(before + 1);
    expect(q('[data-profile-scope-state="read-stale"]')).toBeNull();
  });
});

describe("the tags", () => {
  const scope = { revision: 1, allowedProfileIds: ["gamma"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: [] };
  it("「项目默认」 for the default, 「范围外」 (with its tip) outside a list; nothing without a list", () => {
    act(() => root!.render(h("div", null, h(ProfileScopeTag, { scope, profileId: "gamma" }), h(ProfileScopeTag, { scope, profileId: "pro" }), h(ProfileScopeTag, { scope: { ...scope, allowedProfileIds: [], defaultProfileId: null }, profileId: "pro" }))));
    expect([...host.querySelectorAll("[data-profile-scope-tag]")].map((e) => e.getAttribute("data-profile-scope-tag"))).toEqual(["default", "out"]);
    expect(q('[data-profile-scope-tag="out"]')!.getAttribute("data-tip")).toBe("profileScope.tag.outTip");
  });

  it("a member's Profile changing on the roster (a switch after the turn) reads its project again, once", async () => {
    fx.sidebar = { active: [{ cutexSessionId: "alden", displayName: "Alden", profile: "relay" }, { cutexSessionId: "bo", displayName: "Bo", profile: "relay" }], retired: [], hostRows: { alden: { projectId: "desktop" }, bo: { projectId: "desktop" } } } as never;
    const tags = () => h("div", null, h(MemberScopeTag, { hostId: "local", projectId: "desktop", sessionId: "alden" }), h(MemberScopeTag, { hostId: "local", projectId: "desktop", sessionId: "bo" }));
    act(() => root!.render(tags()));
    await flush();
    expect(q("[data-member-scope-out]")).not.toBeNull();
    const before = fx.reads;
    fx.value = { ...fx.value, outOfScopeMemberSessionIds: [] };
    fx.sidebar = { ...fx.sidebar, active: [{ cutexSessionId: "alden", displayName: "Alden", profile: "gamma" }, { cutexSessionId: "bo", displayName: "Bo", profile: "relay" }] } as never;
    act(() => root!.render(tags()));
    await flush();
    expect(fx.reads).toBe(before + 1);
    expect(q("[data-member-scope-out]")).toBeNull();
  });

  it("a member outside its project's list; none on a host without the capability", async () => {
    act(() => root!.render(h(MemberScopeTag, { hostId: "local", projectId: "desktop", sessionId: "alden" })));
    await flush();
    expect(q("[data-member-scope-out]")!.textContent).toBe("profileScope.member.out");
    act(() => root!.unmount());
    root = createRoot(host);
    useProfileScopes.setState({ reads: {} });
    fx.features = new Set();
    const reads = fx.reads;
    act(() => root!.render(h(MemberScopeTag, { hostId: "local", projectId: "desktop", sessionId: "alden" })));
    await flush();
    expect(q("[data-member-scope-out]")).toBeNull();
    expect(fx.reads).toBe(reads);
  });
});

// Long lists batch 2 (owner 2026-12-19): five accounts on the card and 「全部（M）›」, which lists every account in place;
// a tick there is part of the same draft that 保存 writes.
describe("many accounts", () => {
  const extra = Array.from({ length: 7 }, (_, i) => ({ id: `acct-${i + 1}`, name: `acct-${i + 1}`, cliKind: "codex" }));
  beforeEach(() => { profiles.push(...extra); });
  afterEach(() => { profiles.splice(2); });
  const listed = () => host.querySelectorAll("[data-profile-scope-list] [data-profile-scope-item]").length;

  it("five on the card; 全部 lists all nine, a tick there is saved with 保存", async () => {
    await renderEditor();
    expect(listed()).toBe(5);
    act(() => q<HTMLElement>("[data-settings-subpage]")!.click());
    expect(listed()).toBe(9);
    act(() => box("acct-7").click());
    await act(async () => save().click());
    await flush();
    expect((fx.writes.at(-1) as { allowedProfileIds: string[] }).allowedProfileIds).toContain("acct-7");
  });

  // Review e86a1cf04 P3: 「按账号页的顺序」 is the 账号 page's: the default first, then the order dragged there.
  it("the five are the 账号 page's first five: the default first, then the owner's order", async () => {
    const { setProfileOrder } = await import("../src/renderer/src/lib/profileOrder");
    setProfileOrder("local", ["acct-7", "acct-6", "gamma"]);
    await renderEditor();
    const ids = [...host.querySelectorAll("[data-profile-scope-list] [data-profile-scope-item]")].map((el) => el.getAttribute("data-profile-scope-item"));
    expect(ids).toEqual(["acct-7", "acct-6", "gamma", "pro", "acct-1"]);
    setProfileOrder("local", []);
  });
});
