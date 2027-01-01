import { createRoot } from "react-dom/client";
// @vitest-environment jsdom
// Window-first derivation, hidden-history joins and note placement on the real TimelineBody.
import { act, createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SidebarSnapshot } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({
  scopes: new Map<string, unknown>(),
  decide: vi.fn(), limit: 50, markdown: 0, notes: {} as Record<string, any>, state: { selectedId: "s1", selectedHost: null, hosts: null, sessions: {}, backgroundItems: {}, outbox: {}, features: new Set<string>(), byHost: {} } as Record<string, unknown>,
}));

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  agentHost: () => "local",
  selectedSidebar: () => null,
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), { getState: () => fx.state, setState: () => {}, subscribe: () => () => {} }),
}));
vi.mock("../src/renderer/src/lib/ownerNotifyStore", async (importOriginal) => ({ ...(await importOriginal<object>()), useHostOwnerNotes: () => fx.notes, safetyCheckAct: fx.decide }));
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSlot: () => [],
  useModuleEnabled: () => false,
  usePlacement: () => () => "show",
}));
vi.mock("../src/renderer/src/lib/foldView", () => ({ useMessageFold: () => ({ overflowing: false, canFold: false, folded: false, setFolded: () => {} }) }));
vi.mock("../src/renderer/src/components/Foldable", () => ({ Foldable: ({ children }: { children: unknown }) => children }));


vi.mock("../src/renderer/src/lib/prefs", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/renderer/src/lib/prefs")>();
  return { ...original, useUiPrefs: () => ({ ...original.useUiPrefs(), timelineTurns: fx.limit }) };
});
vi.mock("../src/renderer/src/components/Markdown", async () => {
  const { useContext } = await import("react");
  const { CodeBlockScope } = await import("../src/renderer/src/lib/codeBlockScope");
  return { Markdown: ({ text }: { text: string }) => {
    const scope = useContext(CodeBlockScope);
    fx.scopes.set(text, scope);
    fx.markdown++;
    return h("span", { "data-reply-scope": scope?.sessionId }, text);
  } };
});
vi.mock("../src/renderer/src/components/OwnerNotifyCard", async () => {
  const { SafetyBlockCard } = await import("../src/renderer/src/components/SafetyBlockCard");
  return { OwnerNotifyCard: ({ notificationId, hostId }: { notificationId: string; hostId: string }) => {
    const record = fx.notes[notificationId];
    return record?.safetyBlock ? h(SafetyBlockCard, { record, block: record.safetyBlock, hostId }) : h("div", { "data-owner-note": notificationId }, notificationId);
  } };
});
vi.mock("../src/renderer/src/components/OwnerNotificationHistory", () => ({ OwnerNotificationHistory: () => null }));

const { ConversationScope } = await import("../src/renderer/src/lib/conversationScope");
const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
const { emptyTimeline, orderedEntries } = await import("../src/renderer/src/lib/timeline");
const { record, delivery } = await import("../src/renderer/src/lib/inputLedger/testkit");
const { applyInputLedgerSnapshot, emptyInputLedgerSession } = await import("../src/renderer/src/lib/inputLedger/alignment");
const { viewKey } = await import("../src/renderer/src/lib/viewKey");
const { useFocusRequest } = await import("../src/renderer/src/lib/focusRequest");
const { ALL_FIRST_TURNS, FIRST_TURNS, FILL_BATCH, FILL_QUIET_MS } = await import("../src/renderer/src/lib/allTurnsFill");
const { OWNER_NOTIFY_FEATURE } = await import("../src/shared/ownerNotify");
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const mounted: Array<{ root: ReturnType<typeof createRoot>; host: HTMLDivElement }> = [];
afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) { await act(async () => root.unmount()); host.remove(); }
  useFocusRequest.setState({ request: null });
  fx.notes = {}; fx.limit = 50; fx.scopes.clear();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function fixture(scale: number, size = { turns: 327, replies: 7974 }) {
  const state = emptyTimeline();
  state.turns = Array.from({ length: size.turns * scale }, (_, i) => ({ id: `t${i}`, status: "completed", startedAt: null, completedAt: null, entryIds: [] }));
  const replyCount = size.replies * scale;
  for (let i = 0; i < replyCount; i++) {
    const turn = state.turns[Math.floor(i * state.turns.length / replyCount)]!;
    const entry = { kind: "agent" as const, id: `i${i}`, turnId: turn.id, text: `reply ${i}`, streaming: false };
    turn.entryIds.push(entry.id); state.entries.set(entry.id, entry);
  }
  return state;
}
function mount(timeline: ReturnType<typeof emptyTimeline>, overrides: Partial<React.ComponentProps<typeof TimelineBody>> = {}, hostId = "local") {
  Object.assign(fx.state, { features: new Set<string>(), inputs: {}, ledgerOutbox: {}, ledgerOwnerDrafts: {}, outbox: {} });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); mounted.push({ root, host });
  let version = 0;
  const nameOf = (id: string) => id;
  return { host, show: async (extra: Partial<React.ComponentProps<typeof TimelineBody>> = {}) => {
    await act(async () => root.render(h(ConversationScope.Provider, { value: { hostId, sessionId: "s1", paneId: "main", focused: true, visible: true } }, h(TimelineBody, { timeline, version: ++version, sessionId: "s1", nameOf, ...overrides, ...extra }))));
  } };
}

describe("native TimelineBody window path", () => {
  it("shares action eligibility between replies and removes it on archive or read-only", async () => {
    const { host, show } = mount(fixture(1, { turns: 2, replies: 24 }));
    const sidebar = { hostRows: {}, projects: null } satisfies Omit<SidebarSnapshot, "active" | "retired">;
    const session = { cutexSessionId: "s1", runtime: { activeTurnId: null } };
    const active = { ...sidebar, active: [{ ...session, lifecycle: "active" }], retired: [] };
    try {
      fx.state.sidebar = active;
      await show();
      const replies = () => host.querySelectorAll('[data-reply-scope="s1"]').length;
      expect(replies()).toBe(24);
      expect(new Set(fx.scopes.values()).size).toBe(1);
      expect(fx.scopes.get("reply 0")).toMatchObject({ sessionId: "s1", hostId: "local", platform: null, items: [] });
      fx.state.sidebar = { ...sidebar, active: [], retired: [{ ...session, lifecycle: "retired" }] };
      await show();
      expect(replies()).toBe(0);
      fx.state.sidebar = active;
      await show();
      expect(replies()).toBe(24);
      await show({ readOnly: true });
      expect(replies()).toBe(0);
    } finally { delete fx.state.sidebar; }
  });

  it.each([1, 10])("counts actual mounted derivation at %sx audit history", async scale => {
    const timeline = fixture(scale);
    vi.useFakeTimers();
    try {
      const { host, show } = mount(timeline, { readOnly: true });
      const get = vi.spyOn(timeline.entries, "get");
      await show();
      // Load speed #1: the newest FIRST_TURNS turns first (the 50-turn window was 1219 reads at once)…
      expect(get).toHaveBeenCalledTimes(195);
      expect(host.textContent).not.toContain("reply 0");
      // …then the rest of the window in idle batches, each deriving only its new turns.
      get.mockClear();
      for (let i = 0; i < 10; i++) await act(async () => { vi.advanceTimersByTime(20); });
      expect(get).toHaveBeenCalledTimes(1219 - 195);
      expect(host.textContent).not.toContain("reply 0");
      get.mockClear();
      await show();
      await windowStable(get, show, timeline, host, scale);
    } finally { vi.useRealTimers(); }
  });
  async function windowStable(get: ReturnType<typeof vi.spyOn>, show: () => Promise<void>, timeline: ReturnType<typeof fixture>, host: HTMLElement, scale: number) {
    expect(get).not.toHaveBeenCalled();
    const id = timeline.turns.at(-1)!.entryIds.at(-1)!;
    const previous = Map.prototype.get.call(timeline.entries, id);
    timeline.entries.set(id, { ...previous, text: "changed last reply" });
    get.mockClear();
    await show();
    expect(get).toHaveBeenCalledTimes(24);
    expect(host.textContent).toContain("changed last reply");
    expect(orderedEntries(timeline)).toHaveLength(7974 * scale);
  }

  it("does not resurrect hidden native owner or received inputs at the tail", async () => {
    fx.limit = 2;
    const timeline = fixture(1, { turns: 3, replies: 3 });
    const turn = timeline.turns[0]!;
    const native = { kind: "user" as const, id: "native-owner", clientId: "owner-client", turnId: turn.id, text: "hidden owner body" };
    turn.entryIds.push(native.id); timeline.entries.set(native.id, native);
    const received = { kind: "received" as const, id: "native-received", turnId: turn.id, message: { senderId: "worker", senderName: "worker", deliveryMode: "note", text: "hidden received", schema: null, data: {}, eventType: "MESSAGE", sourceKind: "agent" } };
    turn.entryIds.push(received.id); timeline.entries.set(received.id, received);
    const { host, show } = mount(timeline, { pendingSends: true });
    const key = viewKey("local", "s1");
    const records = [record("owner-client", { kind: "owner", surface: "timeline", timelineItemId: native.id, turnId: turn.id, preview: "owner ledger preview" }), record("received-client", { kind: "agentMessage", surface: "timeline", timelineItemId: received.id, turnId: turn.id, preview: "received ledger preview" }), record("next", { kind: "owner", surface: "nextUp", preview: "waiting next up" })];
    const ledger = applyInputLedgerSnapshot(emptyInputLedgerSession(), { ledgerEpoch: "e", stateRevision: 1, records, delivery: delivery("idle", 1), coverage: { kind: "full" } }).session;
    Object.assign(fx.state, { features: new Set(["input-ledger-v1"]), inputs: { [key]: ledger }, ledgerOutbox: { [key]: [{ inputId: native.clientId, strategy: "auto", predictedSurface: "timeline", text: native.text, extra: [] }] } });
    await show();
    expect(host.textContent).toContain("reply 1");
    expect(host.textContent).toContain("reply 2");
    expect(host.textContent).not.toContain("reply 0");
    for (const text of [native.text, received.message.text, "owner ledger preview", "received ledger preview", "waiting next up"]) expect(host.textContent).not.toContain(text);
    const button = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("conversation.showEarlier"))!;
    await act(async () => button.click());
    expect(host.textContent).toContain("reply 0");
    expect(host.textContent).toContain(native.text);
    expect(host.textContent).toContain(received.message.text);
    expect(host.textContent).not.toContain("owner ledger preview");
  });

  it("places pending notes by visible turn and retains hidden bindings across new turns", async () => {
    fx.limit = 2;
    const timeline = fixture(1);
    timeline.turns.forEach((turn, i) => turn.startedAt = i);
    const { host, show } = mount(timeline);
    Object.assign(fx.state, { features: new Set([OWNER_NOTIFY_FEATURE]) });
    const note = (notificationId: string, turnId: string | null, seconds: number) => ({ notificationId, turnId, agentId: "s1", createdAt: new Date(seconds * 1000).toISOString() });
    fx.notes = { hidden: note("hidden", "t0", 326), visible: note("visible", "t326", 326), fallback: note("fallback", "unknown-turn", 326), ancient: note("ancient", null, -1) };
    await show();
    expect(host.querySelector('[data-owner-note="hidden"]')).toBeNull();
    expect(host.querySelector('[data-owner-note="ancient"]')).toBeNull();
    expect(host.querySelector('[data-owner-note="visible"]')).not.toBeNull();
    expect(host.querySelector('[data-owner-note="fallback"]')).not.toBeNull();
    timeline.turns.push({ id: "new", status: "completed", startedAt: 327, completedAt: 328, entryIds: ["new-item"] });
    timeline.entries.set("new-item", { kind: "agent", id: "new-item", turnId: "new", text: "new", streaming: false });
    await show();
    expect(host.querySelector('[data-owner-note="hidden"]')).toBeNull();
    expect(host.querySelector('[data-owner-note="visible"]')).not.toBeNull();
  });
});

// An actionable notice must remain reachable when its bound turn has no rendered segment.
describe("safety decision focus", () => {
  const safetyNote = (turnId: string | null) => ({ notificationId: "blocked", agentId: "s1", turnId, createdAt: new Date(1000).toISOString(), origin: "system", agentName: "Agent", safetyBlock: { blockId: "sb", state: "blocked", command: "rm -rf $OUT/$run", toolName: "Bash", reason: "empty variable", grantSeconds: 1800 } });
  it("shows the decision in place when a loaded, empty turn has no card anchor", async () => {
    const timeline = fixture(1);
    const empty = { id: "empty", status: "completed" as const, startedAt: null, completedAt: null, entryIds: [] };
    timeline.turns.splice(timeline.turns.length - 1, 0, empty);
    timeline.activeTurnId = timeline.turns.at(-1)!.id;
    timeline.turns.at(-1)!.status = "inProgress";
    const { host, show } = mount(timeline);
    Object.assign(fx.state, { features: new Set([OWNER_NOTIFY_FEATURE]), notify: vi.fn() });
    fx.notes = { blocked: safetyNote("empty") };
    await show();
    expect(host.querySelector('[data-owner-note="blocked"]')).toBeNull();
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(fn => window.setTimeout(() => fn(0), 0));
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => window.clearTimeout(id));
    await act(async () => { useFocusRequest.setState({ request: { sessionId: "s1", notificationId: "blocked", nonce: 1 } }); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(host.querySelector('[data-owner-note="blocked"]')).not.toBeNull();
    expect(fx.state.notify).not.toHaveBeenCalled();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });

  it("does not page native history to decide a recent unresolvable block on an old host", async () => {
    const timeline = fixture(1); // all native startedAt values are null
    const load = vi.fn();
    const { host, show } = mount(timeline, { older: { cursor: "older", loading: false, error: null, added: 0 }, onLoadOlder: load });
    Object.assign(fx.state, { features: new Set([OWNER_NOTIFY_FEATURE]), notify: vi.fn() });
    fx.notes = { blocked: safetyNote("missing-native-turn") };
    await act(async () => { useFocusRequest.setState({ request: { sessionId: "s1", notificationId: "blocked", nonce: 2 } }); });
    await show();
    expect(host.querySelector('[data-owner-note="blocked"]')).not.toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(fx.state.notify).not.toHaveBeenCalled();
  });

  it.each(["grant", "dismiss"] as const)("%s is reachable on a non-focus old host without notification paging", async decision => {
    const timeline = fixture(1);
    const { host, show } = mount(timeline, { older: { cursor: "older", loading: false, error: null, added: 0 }, onLoadOlder: vi.fn() }, "remote");
    Object.assign(fx.state, { byHost: { remote: { features: new Set([OWNER_NOTIFY_FEATURE]), sidebar: null } }, notify: vi.fn() });
    fx.notes = { blocked: safetyNote("missing-native-turn") };
    fx.decide.mockReset(); fx.decide.mockResolvedValue({ ok: true });
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    Element.prototype.scrollIntoView = vi.fn();
    await act(async () => { useFocusRequest.setState({ request: { sessionId: "s1", hostId: "remote", notificationId: "blocked", nonce: 4 } }); });
    await show();
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('[data-owner-note="blocked"] button')];
    const button = buttons.find(el => el.textContent === `safetyBlock.${decision}`)!;
    expect(button).toBeDefined();
    await act(async () => button.click());
    expect(fx.decide).toHaveBeenCalledWith(fx.notes.blocked, decision, "remote");
    expect(host.querySelectorAll('[data-owner-note="blocked"]')).toHaveLength(1);
  });

  it("leaves a different host's same-session request for the correct pane", async () => {
    const timeline = fixture(1);
    const { show } = mount(timeline);
    Object.assign(fx.state, { notify: vi.fn() });
    const request = { sessionId: "s1", hostId: "remote", notificationId: "blocked", nonce: 3 };
    await act(async () => { useFocusRequest.setState({ request }); });
    await show();
    expect(useFocusRequest.getState().request).toBe(request);
    expect(fx.state.notify).not.toHaveBeenCalled();
  });
});

// 「全部」 (timelineTurns 0) on a long history (perf 2026-12-01, lib/allTurnsFill): the newest turns first, the rest in
// background batches; input pauses them; a selection or an agent switch never mounts a stale or partial window.
describe("「全部」 fills in the background", () => {
  const shownTurns = (host: HTMLElement) => new Set([...host.querySelectorAll<HTMLElement>("[data-turn-id]")].map(el => el.dataset.turnId)).size;
  const tick = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

  it("draws the newest turns at once, then every turn in batches", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 0;
      const { host, show } = mount(fixture(1, { turns: 100, replies: 200 }), { readOnly: true });
      await show();
      expect(shownTurns(host)).toBe(ALL_FIRST_TURNS);
      await tick(20);
      expect(shownTurns(host)).toBe(ALL_FIRST_TURNS + FILL_BATCH);
      for (let i = 0; i < 20 && shownTurns(host) < 100; i++) await tick(20);
      expect(shownTurns(host)).toBe(100);
      expect(host.textContent).not.toContain("conversation.showEarlier");
    } finally { vi.useRealTimers(); }
  });

  it("waits while the owner scrolls or types, and goes on after a quiet moment", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 0;
      const { host, show } = mount(fixture(1, { turns: 100, replies: 200 }), { readOnly: true });
      await show();
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
      await tick(20);
      await tick(200);
      expect(shownTurns(host)).toBe(ALL_FIRST_TURNS);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
      await tick(250);
      expect(shownTurns(host)).toBe(ALL_FIRST_TURNS);
      await tick(FILL_QUIET_MS);
      await tick(20);
      expect(shownTurns(host)).toBeGreaterThan(ALL_FIRST_TURNS);
    } finally { vi.useRealTimers(); }
  });

  it("keeps a word selection local and a cross-row drag confined to its pane", async () => {
    vi.useFakeTimers();
    const selection = document.getSelection()!;
    try {
      fx.limit = 0;
      const pane = () => mount(fixture(1, { turns: 60, replies: 60 }), { readOnly: true });
      const left = pane(), right = pane();
      for (const { host, show } of [left, right]) {
        host.setAttribute("data-timeline-root", "");
        await show();
      }
      const text = (i: number) => [...left.host.querySelectorAll("span")].find(s => s.textContent === "reply " + i)!.firstChild!;
      const drag = async (end: number) => {
        const range = document.createRange();
        range.setStart(text(53), 0);
        range.setEnd(text(end), 5);
        await act(async () => {
          selection.removeAllRanges();
          selection.addRange(range);
          document.dispatchEvent(new Event("selectionchange"));
        });
      };
      await drag(53);
      expect(shownTurns(left.host)).toBe(ALL_FIRST_TURNS);
      expect(shownTurns(right.host)).toBe(ALL_FIRST_TURNS);
      await drag(55);
      expect(shownTurns(left.host)).toBe(60);
      expect(shownTurns(right.host)).toBe(ALL_FIRST_TURNS);
      await act(async () => {
        selection.selectAllChildren(right.host);
        document.dispatchEvent(new Event("selectionchange"));
      });
      expect(shownTurns(right.host)).toBe(60);
    } finally { selection.removeAllRanges(); vi.useRealTimers(); }
  });

  it("a selection in the timeline gets every turn at once (select all, then copy)", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 0;
      const { host, show } = mount(fixture(1, { turns: 100, replies: 200 }), { readOnly: true });
      host.setAttribute("data-timeline-root", "");
      await show();
      expect(shownTurns(host)).toBe(ALL_FIRST_TURNS);
      await act(async () => {
        document.getSelection()!.selectAllChildren(host);
        document.dispatchEvent(new Event("selectionchange"));
      });
      expect(shownTurns(host)).toBe(100);
      document.getSelection()!.removeAllRanges();
    } finally { vi.useRealTimers(); }
  });

  it("reaching 「显示更早的回合」 while filling adds the next batch, not the whole history", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 0;
      const { host, show } = mount(fixture(1, { turns: 100, replies: 200 }), { readOnly: true });
      await show();
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })); // the owner is scrolling: no background batch
      const button = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("conversation.showEarlier"))!;
      await act(async () => button.click());
      expect(shownTurns(host)).toBe(ALL_FIRST_TURNS + FILL_BATCH);
    } finally { vi.useRealTimers(); }
  });

  it("another agent in the same timeline starts from the newest turns in its first render", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 0;
      const timeline = fixture(1, { turns: 100, replies: 200 });
      const { host, show } = mount(timeline, { readOnly: true });
      await show();
      for (let i = 0; i < 20 && shownTurns(host) < 100; i++) await tick(20);
      expect(shownTurns(host)).toBe(100);
      // The renders of the new agent draw only its first window's replies (2 a turn here), never the last agent's
      // 「all」 (each of the 200).
      fx.markdown = 0;
      await show({ sessionId: "s2" });
      expect(fx.markdown).toBeLessThan(200);
      expect(shownTurns(host)).toBe(ALL_FIRST_TURNS);
    } finally { vi.useRealTimers(); }
  });
});

// Load speed #1 (2026-12-09): every setting opens with the newest turns and fills its window in the same batches.
describe("a numbered window opens with its newest turns, then fills to the setting", () => {
  const shownTurns = (host: HTMLElement) => new Set([...host.querySelectorAll<HTMLElement>("[data-turn-id]")].map(el => el.dataset.turnId)).size;
  const tick = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

  it.each([0, 30])("batches cached pages on return but shows new pages immediately (setting %i)", async limit => {
    vi.useFakeTimers();
    try {
      fx.limit = limit;
      const older = { cursor: null, loading: false, error: null, added: 60 };
      const { host, show } = mount(fixture(1, { turns: 120, replies: 120 }), { readOnly: true, older });
      await show();
      expect(shownTurns(host)).toBe(FIRST_TURNS);
      await tick(20);
      expect(shownTurns(host)).toBe(FIRST_TURNS + FILL_BATCH);
      await show({ older: { ...older, added: 70 } });
      expect(shownTurns(host)).toBe(FIRST_TURNS + FILL_BATCH + 10);
      for (let i = 0; i < 12; i++) await tick(20);
      expect(shownTurns(host)).toBe(limit ? limit + 70 : 120);
      await show({ sessionId: "another", older: { ...older, added: 70 } });
      expect(shownTurns(host)).toBe(FIRST_TURNS);
    } finally { vi.useRealTimers(); }
  });

  it("reopens at the saved anchor inside a cached page without adding that page twice", async () => {
    vi.useFakeTimers();
    const { rememberScreen, forgetScreen } = await import("../src/renderer/src/lib/lastScreen");
    const key = viewKey("local", "s1");
    try {
      fx.limit = 30;
      rememberScreen(key, { visible: 3, anchorTurnId: "t55", offset: 0, atBottom: false });
      const { host, show } = mount(fixture(1, { turns: 100, replies: 100 }), {
        older: { cursor: null, loading: false, error: null, added: 40 },
      });
      await show();
      expect(shownTurns(host)).toBe(45);
      expect(host.querySelector('[data-turn-id="t55"]')).not.toBeNull();
      await tick(20);
      expect(shownTurns(host)).toBe(45 + FILL_BATCH);
    } finally { forgetScreen(key); vi.useRealTimers(); }
  });

  it("draws FIRST_TURNS at once and stops at the setting, with 「显示更早」 for the rest", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 30;
      const { host, show } = mount(fixture(1, { turns: 100, replies: 200 }), { readOnly: true });
      await show();
      expect(shownTurns(host)).toBe(FIRST_TURNS);
      await tick(20);
      expect(shownTurns(host)).toBe(FIRST_TURNS + FILL_BATCH);
      for (let i = 0; i < 10; i++) await tick(20);
      expect(shownTurns(host)).toBe(30);
      expect(host.textContent).toContain("conversation.showEarlier");
      // 「显示更早」 once filled: one more window of the setting.
      const button = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("conversation.showEarlier"))!;
      await act(async () => button.click());
      expect(shownTurns(host)).toBe(60);
      for (let i = 0; i < 10; i++) await tick(20);
      expect(shownTurns(host)).toBe(60);
    } finally { vi.useRealTimers(); }
  });

  it("a short conversation shows every turn and stops filling", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 30;
      const { host, show } = mount(fixture(1, { turns: 12, replies: 24 }), { readOnly: true });
      await show();
      expect(shownTurns(host)).toBe(FIRST_TURNS);
      for (let i = 0; i < 5; i++) await tick(20);
      expect(shownTurns(host)).toBe(12);
      expect(host.textContent).not.toContain("conversation.showEarlier");
    } finally { vi.useRealTimers(); }
  });

  it("a selection fills the window at once, not past the setting", async () => {
    vi.useFakeTimers();
    try {
      fx.limit = 30;
      const { host, show } = mount(fixture(1, { turns: 100, replies: 200 }), { readOnly: true });
      host.setAttribute("data-timeline-root", "");
      await show();
      await act(async () => {
        document.getSelection()!.selectAllChildren(host);
        document.dispatchEvent(new Event("selectionchange"));
      });
      expect(shownTurns(host)).toBe(30);
      document.getSelection()!.removeAllRanges();
    } finally { vi.useRealTimers(); }
  });
});
