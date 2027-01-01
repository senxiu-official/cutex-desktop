// @vitest-environment jsdom
// 方案一 in the 全部智能体 dialog / project page Agent tab (docs/ui/sidebar-status.md): the corner carries the unread
// (owner's turns: a numbered bubble and a bold name; others: a dot), no 完成 pill; the ring only for the owner's own run.
import { act, createContext, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";
const fx = vi.hoisted(() => ({
  rows: [] as AgentRow[], signal: "done" as string, origin: true, ring: false,
  marks: {} as Record<string, { at: number; failed: boolean; turnId: string; count?: number; owner?: number }>,
  avatars: [] as { running?: boolean; badge?: { tone: string; text: string | null } | null }[],
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: (s: unknown) => unknown) => select({ activity: {} }), { getState: () => ({ sessionAction: vi.fn() }) }), sidebarOf: () => ({ retired: [], hostRows: {} }), featuresOf: () => new Set<string>() }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => "h", useTargetIsFocus: () => true, useTargetSelect: () => vi.fn() }));
vi.mock("../src/renderer/src/lib/sidebarView", () => ({ useSidebarModel: () => ({ groups: [{ id: "group", online: fx.rows, offline: [] }], archived: [], chats: [] }), relativeTime: () => "" }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: vi.fn(), contextMenu: () => () => {}, openMenuFrom: () => {} }));
vi.mock("../src/renderer/src/lib/menus", () => ({ agentMenu: () => [], ownedServicesNote: () => null, restoreArchived: vi.fn() }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: async () => null }));
vi.mock("../src/renderer/src/lib/attentionView", () => ({ AttentionContext: createContext(null), useAttention: () => null, useAttentionSource: () => null, useRowSignal: () => ({ signal: fx.signal, needs: null }) }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ rawIdTitle: () => null, useModelName: () => () => "" }));
vi.mock("../src/renderer/src/lib/modelOverloadRetryView", () => ({ useModelOverloadRetry: () => null }));
vi.mock("../src/renderer/src/lib/sizeFlags", () => ({ dataFlags: () => ({}), useSizeFlags: () => [null, {}], widthBelow: () => () => false }));
vi.mock("../src/renderer/src/lib/ownerRunRing", () => ({ useTurnOriginOn: () => fx.origin, useOwnerRunRing: () => fx.ring }));
vi.mock("../src/renderer/src/lib/turnUnread", async (orig) => ({ ...(await orig<object>()), subscribeTurnMarks: () => () => {}, turnMarksOn: () => fx.marks }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("../src/renderer/src/components/AgentStatus", () => ({
  RunningTime: () => null,
  StatusAvatar: (p: { running?: boolean; badge?: { tone: string; text: string | null } | null }) => { fx.avatars.push(p); return null; },
  StatusPill: ({ signal }: { signal: string }) => h("span", { "data-pill": signal }),
}));
import { AgentList } from "../src/renderer/src/components/AgentList";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function show(): Promise<{ div: HTMLElement; done(): void }> {
  fx.avatars = [];
  fx.rows = [{ id: "a", hostId: "h", name: "a1", status: "online", session: { cutexSessionId: "a", displayName: "a1", runtime: { status: "online", runtimeGeneration: 1, activeTurnId: fx.signal === "running" ? "t" : null } } } as unknown as AgentRow];
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(h(AgentList, { groupId: "group", variant: "dialog", initialTab: "online" })));
  return { div, done: () => { act(() => root.unmount()); div.remove(); } };
}
const nameSpan = (div: HTMLElement) => [...div.querySelectorAll("span.truncate")].find((s) => s.textContent === "a1")!;

it.each([
  ["owner turns: a numbered bubble and a bold name", true, { at: 1, failed: false, turnId: "t", count: 3, owner: 2 }, "2", true, "sidebar.unreadOwnerCount"],
  ["someone else's turns: a dot, not bold", true, { at: 1, failed: false, turnId: "t", count: 3, owner: 0 }, null, false, "sidebar.unreadCount"],
  ["a host without the origin capability: a dot", false, { at: 1, failed: false, turnId: "t", count: 3, owner: 3 }, null, false, "sidebar.unreadCount"],
] as const)("%s, read out in words, and no 完成 pill", async (_label, origin, mark, text, bold, label) => {
  fx.signal = "done"; fx.origin = origin; fx.ring = false; fx.marks = { a: mark };
  const { div, done } = await show();
  try {
    expect(fx.avatars.at(-1)?.badge).toEqual({ tone: "accent", text, label });
    expect(nameSpan(div).className.includes("font-semibold")).toBe(bold);
    expect(div.querySelector("[data-pill]")).toBeNull();
  } finally { done(); }
});

it.each([[true, true], [false, false]])("a running row rings only for the owner's own run (owner run=%s)", async (ring, expected) => {
  fx.signal = "running"; fx.origin = true; fx.ring = ring; fx.marks = {};
  const { done } = await show();
  try {
    expect(fx.avatars.at(-1)?.running).toBe(expected);
    expect(fx.avatars.at(-1)?.badge ?? null).toBeNull();
  } finally { done(); }
});
