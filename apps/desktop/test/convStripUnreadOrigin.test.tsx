// @vitest-environment jsdom
// 方案一 on a folded conversation's strip (components/ConvStrip, docs/ui/sidebar-status.md): the corner counts only the
// owner's own unseen turns (bubble), someone else's are a dot, a host that cannot tell gives a dot; the ring only for the
// owner's own run; 需要你 still comes first.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
type Badge = { tone: string; text: string | null } | null | undefined;
const fx = vi.hoisted(() => ({
  signal: "done" as string, needs: 0, origin: true, ring: false, active: null as string | null,
  mark: undefined as { at: number; failed: boolean; turnId: string; count?: number; owner?: number } | undefined,
  avatars: [] as { running?: boolean; badge?: Badge }[],
}));
const row = { id: "a", hostId: "h", name: "a1", initial: "A", color: null, status: "online", session: { cutexSessionId: "a", avatar: null, runtime: { status: "online", activeTurnId: null as string | null } } };
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/scopedSidebarView", () => ({
  useScopedSidebar: () => ({ model: {}, scope: { focus: "h" } }),
  useScopedAttention: () => ({ rows: [row], signals: new Map([["a", fx.signal]]), needs: new Map(fx.needs ? [["a", { count: fx.needs, reason: "approval" }]] : []) }),
}));
vi.mock("../src/renderer/src/lib/sidebar", () => ({ rowKey: (r: { id: string }) => r.id }));
vi.mock("../src/renderer/src/lib/workspaceRowView", () => ({ useConvSession: () => ({ displayName: "a1", avatar: null }) }));
vi.mock("../src/renderer/src/lib/turnUnread", async (orig) => ({ ...(await orig<object>()), useTurnMarks: () => ({}), turnMarksOn: () => (fx.mark ? { a: fx.mark } : {}) }));
vi.mock("../src/renderer/src/lib/ownerRunRing", () => ({ useTurnOriginOn: () => fx.origin, useOwnerRunRing: () => fx.ring }));
vi.mock("../src/renderer/src/lib/shelfOnly", () => ({ useIsShelfOnly: () => false, leaveShelfOnly: () => {} }));
vi.mock("../src/renderer/src/lib/convStrips", () => ({ expandStrip: () => {} }));
vi.mock("../src/renderer/src/lib/paneStore", () => ({ focusConversationPane: () => {} }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("../src/renderer/src/components/AgentStatus", () => ({ StatusAvatar: (p: { running?: boolean; badge?: Badge }) => { fx.avatars.push(p); return null; } }));
import { ConvStrip } from "../src/renderer/src/components/ConvStrip";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let label: string | null = null;
async function shown(): Promise<{ running?: boolean; badge?: Badge }> {
  fx.avatars = [];
  row.session.runtime.activeTurnId = fx.active;
  const div = document.createElement("div"); document.body.append(div);
  const root = createRoot(div);
  await act(async () => root.render(h(ConvStrip, { paneId: "p", hostId: "h", sessionId: "a" })));
  const last = fx.avatars.at(-1)!;
  label = div.querySelector("button")!.getAttribute("aria-label");
  act(() => root.unmount()); div.remove();
  return last;
}
const mark = (count: number, owner?: number) => ({ at: 1, failed: false, turnId: "t", count, ...(owner !== undefined ? { owner } : {}) });

it.each([
  ["owner's unseen turns: the bubble counts only them", true, mark(4, 2), "2", 'sidebar.unreadOwnerCount {"n":4,"owner":2}'],
  ["only someone else's: a dot", true, mark(3, 0), null, 'sidebar.unreadCount {"n":3}'],
  ["a host without attention-turn-origin-v1: a dot", false, mark(3, 3), null, 'sidebar.unreadCount {"n":3}'],
  ["no origin field: a dot", true, mark(2), null, 'sidebar.unreadCount {"n":2}'],
] as const)("%s; the strip says it in words", async (_label, origin, m, text, words) => {
  fx.signal = "done"; fx.needs = 0; fx.origin = origin; fx.ring = false; fx.active = null; fx.mark = m;
  // The strip button is named with it (its aria-label); the badge inside stays decorative, not read twice.
  expect((await shown()).badge).toEqual({ tone: "accent", text });
  expect(label).toContain(words);
});

it("需要你 still takes the corner before the unread", async () => {
  fx.signal = "needsYou"; fx.needs = 2; fx.origin = true; fx.mark = mark(3, 3);
  expect((await shown()).badge?.tone).toBe("attention");
});

it.each([[true, true], [false, false]])("a running strip rings only for the owner's own run (owner run=%s)", async (ring, expected) => {
  fx.signal = "running"; fx.needs = 0; fx.origin = true; fx.ring = ring; fx.active = "t"; fx.mark = undefined;
  expect((await shown()).running).toBe(expected);
});
