// @vitest-environment jsdom
// 权限 → 额度读取 (owner 2026-12-30, cutex personal-assistants-profile-access-all-v1): every account is ticked by default;
// unticking one saves `{kind:"profileAccessAll", excludedProfileIds}` at once. An older explicit list stays explicit
// (ticks edit `profileAccess`, at most 32) until 改为全部账号. A host without the feature shows nothing.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaView } from "../src/shared/personalAssistants";

vi.mock("../src/renderer/src/i18n", async () => {
  const pa = await import("../src/renderer/src/modules/personal-assistants/i18n");
  const all = (pa as unknown as { zhCN: Record<string, string> }).zhCN;
  const t = (key: string, params: Record<string, string | number> = {}) => (all[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`));
  return { useI18n: () => ({ locale: "zh-CN", t }) };
});
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ title, children }: { title: string; children: unknown }) => h("section", { "data-title": title }, children as never),
  SettingRow: ({ label, hint, children }: { label: string; hint?: string; children?: unknown }) => h("div", { "data-label": label, "data-hint": hint }, children as never),
  Checkbox: ({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label?: string; onChange(v: boolean): void }) =>
    h("button", { role: "checkbox", "aria-checked": String(checked), "aria-label": label, disabled, onClick: () => onChange(!checked) }),
  Button: ({ children, disabled, onClick }: { children: unknown; disabled?: boolean; onClick(): void }) => h("button", { "data-button": "", disabled, onClick }, children as never),
}));
vi.mock("../src/renderer/src/components/settings/InPlaceList", () => ({
  InPlaceList: ({ items, row, summary }: { items: unknown[]; row(x: unknown): unknown; summary: string }) => h("div", { "data-summary": summary }, items.slice(0, 5).map(row) as never),
}));
vi.mock("../src/renderer/src/components/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
const profiles = vi.hoisted(() => ({ list: [] as { id: string; name: string }[] }));
vi.mock("../src/renderer/src/lib/profileScope", () => ({ useHostProfilesRead: () => ({ list: profiles.list, error: null, retry: () => {} }) }));
vi.mock("../src/renderer/src/lib/profileCards", () => ({ orderProfiles: (l: { profiles: unknown[] }) => l.profiles }));
vi.mock("../src/renderer/src/lib/profileOrder", () => ({ useOrderedProfiles: (x: unknown) => x }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null }));
const update = vi.hoisted(() => vi.fn(async () => ({})));
const refresh = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({ updateAssistant: update, refreshAssistant: refresh }));

const { QuotaScopeCard } = await import("../src/renderer/src/modules/personal-assistants/QuotaScopeCard");
const { canRead, profileAccessOf, tickChange, EVERY_ACCOUNT } = await import("../src/renderer/src/modules/personal-assistants/quotaScope");
const { PA_PROFILE_ACCESS_ALL_FEATURE, paChange } = await import("../src/shared/personalAssistants");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { update.mockClear(); refresh.mockClear(); div = document.createElement("div"); document.body.append(div); root = createRoot(div); });
afterEach(() => { act(() => root.unmount()); div.remove(); });

const view = (more: Record<string, unknown> = {}) => ({ assistant: { id: "pa", revision: 3, config: { name: "小爱" }, grants: {}, enabled: true, sessionId: "kai", ...more }, capabilities: {} }) as unknown as PaView;
const host = (features: string[] = [PA_PROFILE_ACCESS_ALL_FEATURE]) => ({ hostId: "local", label: "EVA", online: true, featureSet: new Set(features) }) as never;
const draw = (v: PaView, h0 = host(), readOnly = false) => act(async () => root.render(h(QuotaScopeCard, { hostId: "local", view: v, host: h0, readOnly })));
const boxes = () => [...div.querySelectorAll<HTMLButtonElement>("[role=checkbox]")];

describe("quota scope model", () => {
  const all = profileAccessOf({});
  it("omitted is every account; ticks edit the exclusions and drop accounts the host no longer has", () => {
    expect(all).toEqual({ mode: "all", excludedProfileIds: [] });
    expect(canRead(all, "p1")).toBe(true);
    expect(tickChange(all, "p2", false, ["p1", "p2"])).toEqual({ kind: "profileAccessAll", excludedProfileIds: ["p2"] });
    expect(tickChange({ mode: "all", excludedProfileIds: ["p2", "gone"] }, "p2", true, ["p1", "p2"])).toEqual({ kind: "profileAccessAll", excludedProfileIds: ["gone"] });
    expect(paChange(EVERY_ACCOUNT)).toEqual({ kind: "profileAccessAll", excludedProfileIds: [] });
  });
  it("an exclusion the cached list doesn't know yet survives any tick; only past 512 do unknown ones go, oldest first", () => {
    // Added and unticked elsewhere; this desktop's cached list predates it (review-quota-card P3).
    const fresh = { mode: "all" as const, excludedProfileIds: ["new-elsewhere"] };
    expect(tickChange(fresh, "p1", false, ["p1", "p2"])).toEqual({ kind: "profileAccessAll", excludedProfileIds: ["new-elsewhere", "p1"] });
    expect(tickChange({ mode: "all", excludedProfileIds: ["new-elsewhere", "p1"] }, "p1", true, ["p1", "p2"])).toEqual({ kind: "profileAccessAll", excludedProfileIds: ["new-elsewhere"] });
    const unknown = Array.from({ length: 511 }, (_, i) => `gone${i}`);
    const full = tickChange({ mode: "all", excludedProfileIds: [...unknown, "p2"] }, "p1", false, ["p1", "p2"]);
    expect(full).toEqual({ kind: "profileAccessAll", excludedProfileIds: [...unknown.slice(1), "p2", "p1"] });
    expect(() => paChange(full!)).not.toThrow();
  });

  it("an explicit list stays explicit and stops at 32", () => {
    const sel = { mode: "selected" as const, profileIds: ["p1"] };
    expect(canRead(sel, "p2")).toBe(false);
    expect(tickChange(sel, "p2", true, ["p1", "p2"])).toEqual({ kind: "profileAccess", policy: { profileIds: ["p1", "p2"] } });
    expect(tickChange(sel, "p1", false, ["p1", "p2"])).toEqual({ kind: "profileAccess", policy: { profileIds: [] } });
    const ids = Array.from({ length: 32 }, (_, i) => `p${i}`);
    expect(tickChange({ mode: "selected", profileIds: ids }, "x", true, [...ids, "x"])).toBeNull();
  });
});

describe("the card", () => {
  beforeEach(() => { profiles.list = [{ id: "p1", name: "Amber" }, { id: "p2", name: "Sable" }, { id: "p3", name: "Wolf" }]; });

  it("hidden on a host without the feature", async () => {
    await draw(view(), host([]));
    expect(div.innerHTML).toBe("");
  });

  it("a failed conflict read reports the error, then retries only the read before another explicit edit", async () => {
    update.mockRejectedValueOnce(new Error("revision_conflict: changed elsewhere"));
    refresh.mockRejectedValueOnce(new Error("detail unavailable")).mockRejectedValueOnce(new Error("requests unavailable"));
    await draw(view());
    await act(async () => boxes()[1]!.click());
    const note = () => div.querySelector<HTMLElement>("[data-pa-quota-note]")!;
    const retry = () => note().querySelector<HTMLButtonElement>("button")!;
    expect(note().textContent).toContain("detail unavailable");
    expect(note().textContent).not.toContain("已读取最新内容");
    expect(boxes()[1]!.disabled).toBe(true);
    expect(refresh).toHaveBeenCalledExactlyOnceWith("local", "pa");
    await act(async () => retry().click());
    expect(note().textContent).toContain("requests unavailable");
    expect(note().textContent).not.toContain("已读取最新内容");
    await act(async () => retry().click());
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(update).toHaveBeenCalledOnce();
    expect(note().textContent).toContain("已读取最新内容");
    expect(retry()).toBeNull();
    await draw(view({ revision: 4 }));
    await act(async () => boxes()[0]!.click());
    expect(update).toHaveBeenLastCalledWith("local", expect.objectContaining({ revision: 4 }), { kind: "profileAccessAll", excludedProfileIds: ["p1"] });
  });

  it("does not refresh or show a retry for a regular refusal", async () => {
    update.mockRejectedValueOnce(new Error("save declined"));
    await draw(view());
    await act(async () => boxes()[0]!.click());
    expect(div.querySelector("[data-pa-quota-note]")?.textContent).toContain("save declined");
    expect(div.querySelector("[data-pa-quota-note] button")).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    expect(boxes()[0]!.disabled).toBe(false);
  });

  it("every account ticked by default; unticking one saves the exclusion at once", async () => {
    await draw(view());
    expect(div.querySelector("[data-pa-quota-scope]")!.getAttribute("data-pa-quota-scope")).toBe("all");
    expect(boxes().map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "true", "true"]);
    expect(div.querySelector("[data-summary]")!.getAttribute("data-summary")).toBe("3 / 3 个账号可读");
    expect(div.querySelector("[data-button]")).toBeNull();
    await act(async () => boxes()[1]!.click());
    expect(update).toHaveBeenCalledWith("local", expect.objectContaining({ id: "pa", revision: 3 }), { kind: "profileAccessAll", excludedProfileIds: ["p2"] });
  });

  it("an older explicit list: only its accounts ticked, and 改为全部账号 goes back to every account", async () => {
    await draw(view({ profileAccess: { mode: "selected", profileIds: ["p1"] } }));
    expect(boxes().map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(div.querySelector("[data-label]")!.getAttribute("data-hint")).toContain("旧设置");
    await act(async () => boxes()[2]!.click());
    expect(update).toHaveBeenLastCalledWith("local", expect.anything(), { kind: "profileAccess", policy: { profileIds: ["p1", "p3"] } });
    await act(async () => div.querySelector<HTMLButtonElement>("[data-button]")!.click());
    expect(update).toHaveBeenLastCalledWith("local", expect.anything(), { kind: "profileAccessAll", excludedProfileIds: [] });
  });

  it("read-only (host offline for writes): boxes disabled", async () => {
    await draw(view({ profileAccess: { mode: "all", excludedProfileIds: ["p3"] } }), host(), true);
    expect(boxes().map((b) => [b.getAttribute("aria-checked"), b.disabled])).toEqual([["true", true], ["true", true], ["false", true]]);
    expect(div.querySelector("[data-summary]")!.getAttribute("data-summary")).toBe("2 / 3 个账号可读");
  });
});
