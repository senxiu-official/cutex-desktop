// @vitest-environment jsdom
// Long lists batch 2, review 5d2720432 (every card with row writes): a row's failure whose line is not readable where it
// is — not drawn (past the card's five, another page, filtered out) or drawn but scrolled away — is named above the
// list: sticky at the top of the view on a card, in the bar on 全部. 账号 › 删除时用到它的智能体 and 浏览器 › 跨主机同步.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ features: new Set<string>(), del: vi.fn(), sync: vi.fn() }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ locale: "en", t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...(await original<object>()),
  useTargetFeatures: () => fx.features, useTargetHostId: () => "local", useTargetSidebar: () => ({ active: [], retired: [] }), useTargetSelect: () => () => {},
}));
vi.mock("../src/renderer/src/lib/menus", async (original) => ({ ...(await original<object>()), deleteAgentResult: (...a: unknown[]) => fx.del(...a) }));
vi.mock("../src/renderer/src/lib/contextMenu", async (original) => ({ ...(await original<object>()), confirmPermanentDelete: async () => true }));
vi.mock("../src/renderer/src/modules/browser/identities", async (original) => ({ ...(await original<object>()), setHostSync: (...a: unknown[]) => fx.sync(...a) }));

const { SESSION_FEATURES } = await import("../src/renderer/src/lib/menus");
const { ProfileInUse } = await import("../src/renderer/src/components/settings/ProfileInUse");
const { useBrowserIdentities } = await import("../src/renderer/src/modules/browser/identities");
const { BrowserIdentitySyncSection, BrowserSyncSubPage } = await import("../src/renderer/src/modules/browser/IdentitySyncSettings");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let box: HTMLDivElement;
let unreadable = "";
beforeEach(() => {
  localStorage.clear();
  fx.features = new Set([SESSION_FEATURES.delete]);
  unreadable = "";
  // jsdom has no layout: an element matching \`unreadable\` is 500px above the view, the rest has no box (readable).
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const off = unreadable && this.matches(unreadable);
    const top = off ? -500 : 0, height = off ? 20 : 0;
    return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); vi.restoreAllMocks(); });
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const sticky = () => box.querySelector<HTMLElement>("[data-failed-away]");
const openAll = () => act(() => { const all = [...box.querySelectorAll<HTMLElement>("[data-settings-subpage]")].find((el) => el.textContent!.includes("list.all"))!; (all.querySelector("button") ?? all).click(); });
const back = () => act(() => [...box.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!.click());

describe("账号 › 删除时用到它的智能体", () => {
  const refusal = { code: "profile_in_use", message: "in use", sessions: Array.from({ length: 12 }, (_, i) => ({ cutexSessionId: `s${i + 1}`, displayName: `agent-${String(i + 1).padStart(2, "0")}`, lifecycle: "retired" as const })) };
  beforeEach(() => { fx.del.mockResolvedValue({ ok: false, error: { code: "session_busy", message: "busy" } }); });

  it("a refusal for an agent past the card's five (deleted in 全部): named, sticky, above the card after 返回", async () => {
    await act(async () => root.render(h(ProfileInUse, { refusal: refusal as never, profile: "relay", onDeleteProfile: async () => {} })));
    openAll();
    const buttons = [...box.querySelectorAll<HTMLElement>('button[aria-label="settings.profile.refs.delete"]')];
    expect(buttons).toHaveLength(12);
    await act(async () => buttons[8]!.click()); // agent-09
    await flush();
    expect(box.querySelector("[data-profile-ref-error=s9]")).not.toBeNull();
    expect(box.querySelector("[data-list-subpage-notice] [data-profile-ref-failed-away]")).toBeNull(); // readable where it is
    back();
    expect(sticky()?.className).toContain("sticky");
    expect(sticky()?.querySelector("[data-profile-ref-failed-away=s9]")?.textContent).toContain('list.failedNamed {"name":"agent-09"}');
    act(() => sticky()!.querySelector("button")!.click());
    expect(sticky()).toBeNull();
  });

  it("a refusal on the card whose line is scrolled away: named in the sticky notice", async () => {
    unreadable = "[data-profile-ref-error]";
    await act(async () => root.render(h(ProfileInUse, { refusal: refusal as never, profile: "relay", onDeleteProfile: async () => {} })));
    await act(async () => box.querySelector<HTMLElement>('button[aria-label="settings.profile.refs.delete"]')!.click());
    await flush();
    expect(sticky()?.className).toContain("sticky");
    expect(sticky()?.querySelector("[data-profile-ref-failed-away=s1]")).toBeTruthy();
  });
});

// Review 9585655f1 P2-1: 删除已归档 refused for all 32: the note is one line (the first and 「+N」), not 27 lines over
// 全部 and the pager; opened, every line is in a box of its own height that scrolls.
describe("账号 › 删除时用到它的智能体: many refusals", () => {
  const refusal = { code: "profile_in_use", message: "in use", sessions: Array.from({ length: 32 }, (_, i) => ({ cutexSessionId: `s${i + 1}`, displayName: `agent-${String(i + 1).padStart(2, "0")}`, lifecycle: "retired" as const })) };
  beforeEach(() => { fx.del.mockResolvedValue({ ok: false, error: { code: "session_referenced", message: "referenced" } }); });

  const deleteAll = async () => {
    await act(async () => root.render(h(ProfileInUse, { refusal: refusal as never, profile: "relay", onDeleteProfile: async () => {} })));
    await act(async () => [...box.querySelectorAll("button")].find((b) => b.textContent?.includes("settings.profile.refs.deleteArchived"))!.click());
    await flush();
  };

  it("on the card: one line and 「+26」; opened, the 27 off the card in a scrolling box; 「全部」 stays outside the note", async () => {
    await deleteAll();
    expect(fx.del).toHaveBeenCalledTimes(32);
    const note = sticky()!;
    expect(note.querySelectorAll("[data-profile-ref-failed-away]")).toHaveLength(1);
    const more = note.querySelector<HTMLButtonElement>("[data-failed-away-more]")!;
    expect(more.textContent).toBe('list.moreN {"n":26}'); // 27 past the five (their rows say it), the first named
    expect(note.contains(box.querySelector("[data-list-preview] [data-settings-subpage]"))).toBe(false);
    act(() => more.click());
    const all = note.querySelector<HTMLElement>("[data-failed-away-all]")!;
    expect(all.querySelectorAll("[data-profile-ref-failed-away]")).toHaveLength(27);
    expect(all.className).toContain("max-h-24");
    expect(all.className).toContain("overflow-y-auto");
    act(() => more.click());
    expect(note.querySelectorAll("[data-profile-ref-failed-away]")).toHaveLength(1);
  });

  it("in 全部: the bar holds one line for the 12 not on page 1", async () => {
    await deleteAll();
    openAll();
    const bar = box.querySelector<HTMLElement>("[data-list-subpage-notice]")!;
    expect(bar.querySelectorAll("[data-profile-ref-failed-away]")).toHaveLength(1);
    expect(bar.querySelector("[data-failed-away-more]")?.textContent).toBe('list.moreN {"n":11}'); // 12 not on page 1
  });
});

// Review adeaf698c P2: a long name pushed the reason out of the one line. Folded the note may be cut; a single failure
// opens too, and opened every failure is in full — name and reason wrapped, nothing cut.
describe("a failure note with a long name", () => {
  const LONG = "an-agent-with-a-very-long-name-that-fills-the-whole-line-of-the-note-and-more";
  const refusal = { code: "profile_in_use", message: "in use", sessions: Array.from({ length: 7 }, (_, i) => ({ cutexSessionId: `s${i + 1}`, displayName: i === 6 ? LONG : `agent-${i + 1}`, lifecycle: "retired" as const })) };
  it("a single note opens; opened, its name and reason are in full (not cut)", async () => {
    fx.del.mockResolvedValue({ ok: false, error: { code: "session_referenced", message: "still referenced by a delegation" } });
    await act(async () => root.render(h(ProfileInUse, { refusal: refusal as never, profile: "relay", onDeleteProfile: async () => {} })));
    openAll();
    await act(async () => [...box.querySelectorAll<HTMLElement>('button[aria-label="settings.profile.refs.delete"]')][6]!.click());
    await flush();
    const reason = box.querySelector("[data-profile-ref-error=s7]")!.textContent!;
    expect(reason.length).toBeGreaterThan(0);
    back();
    const note = sticky()!;
    expect(note.querySelectorAll("[data-profile-ref-failed-away]")).toHaveLength(1);
    act(() => note.querySelector<HTMLButtonElement>("[data-failed-away-more]")!.click());
    const text = note.querySelector<HTMLElement>("[data-failed-away-all] [data-profile-ref-failed-away=s7] [data-failed-away-text]")!;
    expect(text.textContent).toContain(LONG);
    expect(text.textContent).toContain(reason);
    expect(text.className).not.toContain("truncate");
    expect(text.className).toContain("break-words");
  });
});

describe("浏览器 › 跨主机同步", () => {
  const hosts = Array.from({ length: 8 }, (_, i) => ({ hostId: `h${i + 1}`, state: "synced" as const, lastSyncAt: null }));
  beforeEach(() => {
    fx.sync.mockRejectedValue(new Error("offline"));
    useBrowserIdentities.setState({ sync: { hosts, cleanups: [] } } as never);
  });

  it("a failed switch on the card whose row is scrolled away: named in the sticky notice", async () => {
    unreadable = "[data-browser-sync-failed]";
    await act(async () => root.render(h(BrowserIdentitySyncSection)));
    await act(async () => box.querySelector<HTMLElement>('[data-browser-sync-host="h1"] [role="switch"]')!.click());
    await flush();
    expect(sticky()?.className).toContain("sticky");
    expect(sticky()?.querySelector('[data-browser-sync-failed-away="h1"]')?.textContent).toContain("browser.sync.failed");
  });

  it("全部: a failed host filtered out is named in the bar; a page that shows it readable says it only on the row", async () => {
    await act(async () => root.render(h(BrowserSyncSubPage)));
    await act(async () => box.querySelector<HTMLElement>('[data-browser-sync-host="h1"] [role="switch"]')!.click());
    await flush();
    expect(box.querySelector("[data-list-subpage-notice]")).toBeNull();
    const input = box.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "h8");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(box.querySelector('[data-list-subpage-notice] [data-browser-sync-failed-away="h1"]')).not.toBeNull();
  });

  // Review 9585655f1 P2-2: a host's switch waits once: leaving and coming back keeps it disabled (no second request); the
  // reply is the host's own.
  it("a switch waiting for its reply stays disabled after leaving and coming back; one request; its failure is shown", async () => {
    let fail: (e: Error) => void = () => {};
    fx.sync.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    await act(async () => root.render(h(BrowserSyncSubPage)));
    const sw = () => box.querySelector<HTMLButtonElement>('[data-browser-sync-host="h2"] [role="switch"]')!;
    await act(async () => sw().click());
    expect(sw().disabled).toBe(true);
    await act(async () => root.render(h("div")));
    await act(async () => root.render(h(BrowserSyncSubPage)));
    expect(sw().disabled).toBe(true);
    await act(async () => sw().click());
    expect(fx.sync).toHaveBeenCalledTimes(1);
    await act(async () => { fail(new Error("offline")); });
    await flush();
    expect(sw().disabled).toBe(false);
    expect(box.querySelector('[data-browser-sync-failed="h2"]')).not.toBeNull();
  });

  // Guard: once answered, the switch takes a new request and that request's own success clears the host's state.
  it("after a reply, the next request goes through and its success leaves no failure", async () => {
    const replies: { resolve(): void; reject(e: Error): void }[] = [];
    fx.sync.mockImplementation(() => new Promise<void>((resolve, reject) => { replies.push({ resolve, reject }); }));
    await act(async () => root.render(h(BrowserIdentitySyncSection)));
    const sw = () => box.querySelector<HTMLButtonElement>('[data-browser-sync-host="h3"] [role="switch"]')!;
    await act(async () => sw().click());
    await act(async () => { replies[0]!.resolve(); });
    await flush();
    await act(async () => sw().click());
    await act(async () => { replies[1]!.resolve(); });
    await flush();
    expect(box.querySelector('[data-browser-sync-failed="h3"]')).toBeNull();
    expect(fx.sync).toHaveBeenCalledTimes(2);
  });
});
