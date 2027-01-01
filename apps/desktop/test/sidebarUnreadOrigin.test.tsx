// @vitest-environment jsdom
// Sidebar unread by who started the turn (owner 2026-12-21, 方案一; docs/ui/sidebar-status.md):
// - the host says it (attention-turn-origin-v1: unreadOwnerTurns, latest / running ownerInput); malformed or absent =
//   every unread turn is someone else's;
// - unseen turns the owner started: the numbered accent bubble on the avatar and a bold name; only others': a plain
//   accent dot, not bold; no 「完成」 text on any row;
// - the avatar's spinning ring only for a running turn the owner started, and only while 「自己发起的运行中智能体头像转圈」
//   is on; the tail's running dot + time stay for every running turn.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TurnMark } from "../src/renderer/src/lib/turnUnread";

const fx = vi.hoisted(() => ({ marks: {} as Record<string, TurnMark>, origin: true, ownerRunning: false }));

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({ ...(await importOriginal<object>()), useOpenPage: () => null, usePageOf: () => null, useSlot: () => [] }));
vi.mock("../src/renderer/src/lib/turnUnread", async (importOriginal) => ({ ...(await importOriginal<object>()), getTurnMarks: () => fx.marks, turnMarksOn: () => fx.marks }));
vi.mock("../src/renderer/src/lib/hostAttention", async (importOriginal) => ({ ...(await importOriginal<object>()), ownerRunningOn: () => fx.ownerRunning }));
vi.mock("../src/renderer/src/store", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/renderer/src/store")>();
  return { ...real, featuresOf: () => new Set(fx.origin ? ["attention-turn-origin-v1"] : []) };
});

import type { SessionResource } from "@cutex-desktop/protocol";
import { readAttentionSnapshot } from "../src/shared/attention";
import { markOf } from "../src/renderer/src/lib/hostAttention";
import { ownerUnreadCount } from "../src/renderer/src/lib/turnUnread";
import { rowUnreadBadge, unreadLabel } from "../src/renderer/src/lib/avatarStatus";
import { useApp } from "../src/renderer/src/store";
import { I18nProvider } from "../src/renderer/src/i18n";
import { setUiPref } from "../src/renderer/src/lib/prefs";
import { AgentRowButton, OfflineRow } from "../src/renderer/src/components/AgentRows";

const THROUGH = `${"a".repeat(32)}/${"b".repeat(32)}`;
const snapshot = (agent: Record<string, unknown>) => readAttentionSnapshot({ instanceId: "i", personKey: "p", cursor: { streamId: "s", after: "1" }, agents: [{ agentId: "a1", unreadTurns: 3, latest: { turnId: "t3", status: "completed", endedAt: "2026-12-21T05:00:00Z", through: THROUGH }, ...agent }], unlistedNeeds: [], needsYouCount: 0 })!.agents[0]!;

describe("the host's who-started-it fields", () => {
  it("reads unreadOwnerTurns within 0…unreadTurns and ownerInput booleans; anything else is unknown", () => {
    const a = snapshot({ unreadOwnerTurns: 2, latest: { turnId: "t3", status: "completed", endedAt: "2026-12-21T05:00:00Z", through: THROUGH, ownerInput: true }, running: { turnId: "t4", observedAt: null, ownerInput: true } });
    expect(a.unreadOwnerTurns).toBe(2);
    expect(a.latest?.ownerInput).toBe(true);
    expect(a.running?.ownerInput).toBe(true);
    for (const bad of [4, -1, 1.5, "2", null]) expect(snapshot({ unreadOwnerTurns: bad }).unreadOwnerTurns).toBeUndefined();
    expect(snapshot({ running: { turnId: "t4", ownerInput: "yes" } }).running).toEqual({ turnId: "t4", observedAt: null });
    // Older hosts: nothing added.
    expect(snapshot({})).not.toHaveProperty("unreadOwnerTurns");
  });

  it("the mark carries the owner's count; it counts only where the host declares the capability", () => {
    const mark = markOf(snapshot({ unreadOwnerTurns: 2 }))!;
    expect(mark).toMatchObject({ count: 3, owner: 2 });
    expect(ownerUnreadCount(mark, true)).toBe(2);
    expect(ownerUnreadCount(mark, false)).toBe(0);
    expect(ownerUnreadCount(markOf(snapshot({}))!, true)).toBe(0);
    expect(ownerUnreadCount({ at: 0, failed: false, turnId: null, count: 1, owner: 5 }, true)).toBe(1);
  });

  it("the badge: the owner's count as the bubble, only others' as a plain dot", () => {
    expect(rowUnreadBadge(46)).toEqual({ tone: "accent", text: "46" });
    expect(rowUnreadBadge(120)).toEqual({ tone: "accent", text: "99+" });
    expect(rowUnreadBadge(0)).toEqual({ tone: "accent", text: null });
    expect(rowUnreadBadge(2, "2 条新回复")).toEqual({ tone: "accent", text: "2", label: "2 条新回复" });
  });

  it("the badge in words (review c6f9917b7 P2-1): the total, and the owner's part when there is one", () => {
    const t = (key: string, vars?: Record<string, string | number>) => `${key} ${JSON.stringify(vars)}`;
    expect(unreadLabel(t as never, 5, 3)).toBe('sidebar.unreadOwnerCount {"n":5,"owner":3}');
    expect(unreadLabel(t as never, 2, 0)).toBe('sidebar.unreadCount {"n":2}');
    expect(unreadLabel(t as never, 2, 7)).toBe('sidebar.unreadOwnerCount {"n":2,"owner":2}');
  });
});

const session = (id: string, activeTurnId: string | null = null): SessionResource => ({
  cutexSessionId: id, displayName: id, formalAgentName: id, registrationClass: null, lifecycle: "active", revision: 1, cwd: `/w/${id}`, note: null, avatar: null,
  profile: "gamma", configuredProfile: "gamma", launchedProfile: "gamma", native: { threadId: `t-${id}`, schema: null },
  runtime: { status: "online", appServerConnected: true, activeTurnId, activeTurnObservedAt: null }, activity: { lastConversationAt: "2026-12-21T05:00:00Z" },
}) as unknown as SessionResource;
const row = (id: string, status: "idle" | "running" = "idle") => ({ id, name: id, subtitle: "", status, isDirector: false, pinned: false, lastActivity: 0, profile: null, color: null, session: session(id, status === "running" ? "t9" : null) });

describe("sidebar rows (方案一)", () => {
  let root: Root;
  let container: HTMLElement;
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("cutex-desktop.locale", "zh-CN");
    fx.marks = {};
    fx.origin = true;
    fx.ownerRunning = false;
    setUiPref("ownerRunRing", true);
    useApp.setState({ hosts: null, selectedId: null, sidebar: { active: [], retired: [], hostRows: {}, projects: { projects: [] } } as never, features: new Set(), byHost: {} as never });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  it.each([undefined, "session_offline"])("retains the last activity of an offline agent (%s)", reason => {
    const r = { ...row("a1"), status: "offline", lastActivity: Date.now() - 3 * 60 * 60 * 1000 };
    Object.assign(r.session.runtime, { status: "offline", connectionReason: reason, appServerConnected: false });
    act(() => root.render(h(I18nProvider, null, h(OfflineRow, { row: r as never }))));
    expect(container.textContent).toContain("3h");
    expect(container.textContent).not.toMatch(/已离线|offline/i);
  });
  // A fresh mount each time: the row is memoized by its content, and the host state here is a plain function.
  const render = (r: ReturnType<typeof row>, compact: boolean) => { act(() => root.render(null)); act(() => root.render(h(I18nProvider, null, h(AgentRowButton, { row: r as never, compact })))); };
  const badge = () => container.querySelector<HTMLElement>("[data-avatar-badge]");
  const bold = () => [...container.querySelectorAll<HTMLElement>("span.truncate")].find((e) => e.textContent === "a1")!.className.includes("font-semibold");

  for (const compact of [true, false]) {
    const kind = compact ? "a one-line row" : "a two-line row";
    it(`${kind}: the owner's unseen turns are the numbered bubble and a bold name, no 「完成」`, () => {
      fx.marks = { a1: { at: 1, failed: false, turnId: "t3", count: 5, owner: 3 } };
      render(row("a1"), compact);
      expect(badge()?.dataset.avatarBadge).toBe("accent");
      expect(badge()?.textContent).toBe("3");
      // Read out (no 「完成」 text any more): an image named with the total and the owner's part.
      expect(badge()?.getAttribute("role")).toBe("img");
      expect(badge()?.hasAttribute("aria-hidden")).toBe(false);
      expect(badge()?.getAttribute("aria-label")).toMatch(/^5 (条新回复，其中 3 条是你发起的|new replies, 3 to turns you started)$/);
      expect(bold()).toBe(true);
      expect(container.textContent).not.toContain("完成");
    });

    it(`${kind}: only others' unseen turns are a plain dot, not bold`, () => {
      fx.marks = { a1: { at: 1, failed: false, turnId: "t3", count: 2, owner: 0 } };
      render(row("a1"), compact);
      expect(badge()?.dataset.avatarBadge).toBe("accent");
      expect(badge()?.textContent).toBe("");
      expect(badge()?.getAttribute("role")).toBe("img");
      expect(badge()?.getAttribute("aria-label")).toMatch(/^2 (条新回复|new replies)$/);
      expect(bold()).toBe(false);
      expect(container.textContent).not.toContain("完成");
    });
  }

  it("a host that does not say who started a turn: every unseen turn is the dot, whatever the mark holds", () => {
    fx.origin = false;
    fx.marks = { a1: { at: 1, failed: false, turnId: "t3", count: 4, owner: 4 } };
    render(row("a1"), true);
    expect(badge()?.textContent).toBe("");
    // Only the total: the host cannot say whose turns they were.
    expect(badge()?.getAttribute("aria-label")).toMatch(/^4 (条新回复|new replies)$/);
    expect(bold()).toBe(false);
  });

  it("the ring only for a running turn the owner started, while the setting is on; the running dot stays", () => {
    render(row("a1", "running"), true);
    expect(container.querySelector("[data-avatar-running]")).toBeNull();
    expect(container.querySelector("span[role=img].rounded-full.bg-accent")).not.toBeNull();
    fx.ownerRunning = true;
    render({ ...row("a1", "running") }, true);
    expect(container.querySelector("[data-avatar-running]")).not.toBeNull();
    act(() => setUiPref("ownerRunRing", false));
    render({ ...row("a1", "running") }, true);
    expect(container.querySelector("[data-avatar-running]")).toBeNull();
    expect(container.querySelector("span[role=img].rounded-full.bg-accent")).not.toBeNull();
    act(() => setUiPref("ownerRunRing", true));
    fx.origin = false;
    render({ ...row("a1", "running") }, true);
    expect(container.querySelector("[data-avatar-running]")).toBeNull();
  });
});
