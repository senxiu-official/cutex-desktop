// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSummary } from "../src/shared/ipc";
import type { AlarmView } from "../src/shared/alarms";
import type { InputRecord, QueueItem } from "@cutex-desktop/protocol";
import { record, delivery, T0, iso } from "../src/renderer/src/lib/inputLedger/testkit";
import { emptyInputLedgerSession } from "../src/renderer/src/lib/inputLedger/alignment";
const calls = vi.hoisted(() => ({ zoom: vi.fn(), retry: vi.fn(), dismiss: vi.fn(), release: vi.fn(), resume: vi.fn(), notify: vi.fn(), log: vi.fn(), open: vi.fn(), sidebar: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { shell: { logError: calls.log } }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => vars?.n === undefined ? key : key + "(" + vars.n + ")" }) }));
vi.mock("../src/renderer/src/lib/delegationOpen", () => ({ openDelegationDetail: calls.open }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ contextMenu: () => () => {}, openMenuFrom: vi.fn(), openMenuAt: vi.fn() }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: ({ name, seed, size, agent }: { name: string; seed?: string | null; size: number; agent: unknown }) => h("span", { "data-agent-avatar": seed ?? "", "data-size": size, "data-agent": !!agent }, name) }));
const LEDGER_ON = new Set(["input-ledger-v1"]); const LEDGER_OFF = new Set<string>();
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  const useApp = create(() => ({ inputs: {}, ledgerOutbox: {}, sessions: {}, byHost: {}, selectedId: null, hosts: { active: "old-focus" },
    retryInput: calls.retry, dismissInput: calls.dismiss, releaseInputLease: calls.release, resumePaused: calls.resume, notify: calls.notify, hydrateQueue: () => {} }));
  return { useApp, agentState: (map: Record<string, unknown>, host: string, session: string) => map?.[host+"\n"+session],
    featuresOf: (_s: unknown, host: string) => host === "new-host" ? LEDGER_ON : LEDGER_OFF,
    selectedFeatures: () => new Set(), agentHost: () => "old-focus", sidebarOf: (s: unknown, host: string) => calls.sidebar(s, host) ?? null, viewOf: () => null,
    queueItemText: (item: QueueItem) => (item.input as { text?: string }[]).map(p => p.text ?? "").join("") };
});
vi.mock("../src/renderer/src/components/ImageThumbs", async (importOriginal) => ({ ...(await importOriginal<object>()), ImageThumb: ({ title }: { title?: string }) => h("button", { type: "button", "data-thumb-button": title ?? "", onClick: calls.zoom }, "img") }));
vi.mock("../src/renderer/src/lib/legacyDelivery/consumedBusReceipts", () => ({ useUnsettledBusReceipts: () => { throw Error("legacy receipt inference"); } }));
import { queueRuntimeState } from "../src/renderer/src/lib/runtimeConnection";
import { RuntimeConnectionContext } from "../src/renderer/src/lib/runtimeConnectionContext";
import { QueuePanel } from "../src/renderer/src/components/QueuePanel";
import { InputStatus } from "../src/renderer/src/components/InputStatus";
import { DeliveryStatus } from "../src/renderer/src/components/DeliveryStatus";
import { SessionDeliveryStatus } from "../src/renderer/src/components/PendingSends";
import { useApp } from "../src/renderer/src/store";
import { resetQueueViewCache } from "../src/renderer/src/lib/queueView";
import { ledgerOrderRef } from "../src/renderer/src/lib/admissionOrder";
import { ledgerQueue, deliveryBusy } from "../src/renderer/src/lib/inputLedger/nextUp";
import { hostKey } from "../src/renderer/src/lib/hostKeys";
import { useDelegations } from "../src/renderer/src/lib/delegationStore";
import { agentMessagesOn } from "../src/renderer/src/lib/agentMessageStore";
import { installTips, TIP_DELAY } from "../src/renderer/src/lib/tips";
import { createShortPaneStore, ShortPaneContext } from "../src/renderer/src/lib/shortPane";
import { ROW_TIP_MAX } from "../src/renderer/src/lib/queueRowTime";
import { SETTLE_MS } from "../src/renderer/src/lib/steadyTray";
import { alarmCacheKey, useAlarmCache } from "../src/renderer/src/lib/alarmCache";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
let el: HTMLDivElement;
const key = "new-host\ncutex.s1";
const noop = () => {};
const session = (records: InputRecord[], state = delivery("idle", 1)) => ({ ...emptyInputLedgerSession(), delivery: state, records: new Map(records.map(r => [r.inputId, r])) });
const seed = (records: InputRecord[], state = delivery("idle", 1)) => act(() => useApp.setState({ inputs: { [key]: session(records, state) } }));
const panelProps = (overrides: Partial<React.ComponentProps<typeof QueuePanel>> = {}) => ({ sessionId: "cutex.s1", hostId: "new-host", steers: [], outbox: { onRetry: noop, onEdit: noop, onDiscard: noop }, onInterruptSendSteers: noop, onDismissSteer: noop, paused: { steers: [], items: [], count: 0 }, onResumePaused: noop, onRestorePaused: noop, onClearPaused: noop, items: [], canEdit: true, onEdit: noop, onDelete: noop, ...overrides });
const panel = (overrides: Partial<React.ComponentProps<typeof QueuePanel>> = {}) => act(() => root.render(h(QueuePanel, panelProps(overrides))));
const ids = () => [...el.querySelectorAll<HTMLElement>('[data-testid="ledger-queue-row"]')].map(n => n.dataset.inputId);
async function click(text: string) { await act(async () => { const button = [...el.querySelectorAll("button")].find(b => b.textContent === text); expect(button).toBeTruthy(); button!.click(); }); }
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(T0 + 20*86400000);
  for (const fn of Object.values(calls)) fn.mockReset();
  useDelegations.setState({ byKey: {} });
  useAlarmCache.setState({ byKey: {} });
  resetQueueViewCache(); localStorage.clear(); useApp.setState({ inputs: {}, ledgerOutbox: {} }); agentMessagesOn("new-host").getState().reset();
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); vi.useRealTimers(); });
describe("D4 ledger surfaces", () => {
  const queued = (id: string): QueueItem => ({ queueId: `q-${id}`, clientUserMessageId: id, input: [{ type: "text", text: id }], origin: { kind: "other", clientId: "desktop" }, position: 0, revision: 7, state: "queued", createdAt: iso(T0), updatedAt: iso(T0) });
  const mergeable = (id: string, position: number, patch: Partial<InputRecord> = {}) => record(id, { kind: "owner", surface: "nextUp", state: "waiting", reason: "explicitQueue", actions: ["cancel", "sendNow", "edit"], order: { admissionKey: id, position }, ...patch });
  it("owner ingress labels one verified queue row until an authoritative explicitQueue record arrives", () => {
    const draft = { inputId: "q", sessionId: "cutex.s1", hostId: "new-host", text: "original", extra: [],
      strategy: "queue" as const, phase: "sending" as const, createdAt: iso(T0), ingressSequence: 11 };
    useApp.setState({ ledgerOwnerDrafts: { [key]: { q: draft } } });
    seed([record("q", { surface: "nextUp", preview: "original" })]);
    panel();
    expect(ids()).toEqual(["q"]);
    expect(el.textContent).toContain("nextUp.state.sending.received");
    expect(el.querySelector('[data-effect="retry"]')).toBeNull();
    seed([mergeable("q", 0)]);
    panel({ items: [queued("q")] });
    expect(ids()).toEqual(["q"]);
    expect(el.textContent).not.toContain("nextUp.state.sending.received");
    expect(el.textContent).toContain("nextUp.state.queued");
    act(() => useApp.setState({ ledgerOwnerDrafts: {} }));
  });
  it("merges matching eligible owner items in ledger order through Composer callback, prevents double-submit", async () => {
    seed([mergeable("b", 2), mergeable("a", 1), mergeable("bus", 0, { kind: "agentMessage" }), mergeable("sending", 3, { state: "sending" }), mergeable("unmatched", 4), mergeable("no-action", 5, { actions: [] })]);
    let finish!: () => void;
    const merge = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    panel({ items: [queued("b"), queued("a"), queued("bus"), queued("sending"), queued("no-action")], onSendNow: noop, onMergeInsert: merge });
    await click("queue.merge.action");
    expect(merge).toHaveBeenCalledWith([queued("a"), queued("b")]);
    const button = el.querySelector<HTMLButtonElement>('[data-testid="queue-merge-insert"]')!;
    expect(button.disabled).toBe(true);
    await act(async () => button.click()); expect(merge).toHaveBeenCalledTimes(1);
    // The control does not optimistically move or delete any authoritative row.
    expect(ids()).toEqual(["bus", "a", "b", "sending", "unmatched", "no-action"]);
    await act(async () => finish()); expect(button.disabled).toBe(false);
  });
  it("a queued owner row keeps one height with and without its hover actions (owner 2026-11-02, 接下来 flicker)", () => {
    // The probe on real layout: apps/desktop/scripts/probe-nextup-hover.mjs. jsdom has no layout: this pins the rules it relies on.
    seed([mergeable("a", 1, { preview: "你自己创建agent哈 ".repeat(40) })], delivery("turn", 1));
    panel({ items: [queued("a")], onSendNow: noop });
    const row = el.querySelector<HTMLElement>('[data-testid="ledger-queue-row"]')!;
    for (const rule of ["h-6", "min-h-6", "max-h-6", "shrink-0", "overflow-hidden"]) expect(row.classList.contains(rule)).toBe(true);
    const actions = [...row.querySelectorAll<HTMLElement>("span")].find(s => s.className.includes("group-hover/row:opacity-100"))!;
    expect(actions.classList.contains("h-5")).toBe(true); expect(actions.classList.contains("max-h-5")).toBe(true);
    expect([...actions.querySelectorAll("button")].map(b => b.textContent)).toEqual(["Insert", "Edit", "Delete"]); // registry state queued, owner, turn running
    for (const button of actions.querySelectorAll("button")) expect(button.classList.contains("h-5")).toBe(true);
    // Hover may only show / hide / recolour: no hover rule anywhere in the row sets a height, padding, margin-block or display.
    for (const node of [row, ...row.querySelectorAll<HTMLElement>("*")]) expect(String(node.className)).not.toMatch(/(?:^|\s)group-hover\/row:(?:h-|min-h-|max-h-|p[ytb]?-|m[ytb]-|block|flex|grid)/);
  });
  it("hides merge with fewer than two eligible items or without insert capability", () => {
    const merge = vi.fn();
    seed([mergeable("a", 1), mergeable("held", 2, { reason: "hostBusy" })]);
    panel({ items: [queued("a"), queued("held")], onSendNow: noop, onMergeInsert: merge });
    expect(el.querySelector('[data-testid="queue-merge-insert"]')).toBeNull();
    seed([mergeable("a", 1), mergeable("b", 2)]);
    panel({ items: [queued("a"), queued("b")], onMergeInsert: merge });
    expect(el.querySelector('[data-testid="queue-merge-insert"]')).toBeNull();
  });
  it("reports merge refusal in this panel's host/session and keeps all rows", async () => {
    seed([mergeable("a", 1), mergeable("b", 2)]);
    panel({ items: [queued("a"), queued("b")], onSendNow: noop, onMergeInsert: vi.fn().mockRejectedValue(Error("queue_merge_failed:changed")) });
    await click("queue.merge.action");
    expect(calls.notify).toHaveBeenCalledWith(expect.any(String), "error", { hostId: "new-host", sessionId: "cutex.s1" });
    expect(ids()).toEqual(["a", "b"]);
    expect(el.querySelector<HTMLButtonElement>('[data-testid="queue-merge-insert"]')!.disabled).toBe(false);
  });
  it("uses this host's capability, surface and D1 ordering, regardless of receipt age or accepted state", () => {
    seed([record("b", { surface: "nextUp", state: "waiting", reason: "reviewPending", order: { admissionKey: "b", position: 2 } }),
      record("a", { surface: "nextUp", state: "accepted", order: { admissionKey: "a", position: 1 } }),
      record("timeline", { surface: "timeline", state: "accepted" }), record("none", { surface: "none" }),
      record("old", { surface: "pendingNotes", state: "uncertain", reason: "outcomeUnknown", actions: ["retry","dismiss"] })]);
    panel(); expect(ids()).toEqual(["a","b","old"]); expect(el.textContent).not.toMatch(/nativeReceipt|notStarted|startsNow/);
    seed([record("a", { surface: "timeline", state: "inContext" })]); expect(ids()).toEqual([]);
  });
  const statusNotice = (patch: Partial<InputRecord> = {}) => record("delivery-held", { kind: "delegationStatus", surface: "pendingNotes", state: "waiting", reason: "passive", preview: "held@2: Publish public desktop 0.2.1", askId: "ask-b0", actions: ["dismiss"], sender: { kind: "agent", id: "mujika", name: "Mujika", host: null, cutexSessionId: "mujika" }, ...patch });
  const summary = (title: string, patch: Partial<AskSummary> = {}): AskSummary => ({ askId: "ask-b0", title, requester: { kind: "agent", cutexSessionId: "cutex.s1" }, target: "mujika", targetName: "Mujika", execution: "queued", attempts: 0, createdAt: iso(T0), updatedAt: iso(T0), revision: 2, ...patch });
  it("status notices use the row host's authoritative title and open that host's delegation", async () => {
    useDelegations.setState({ byKey: { [hostKey("new-host", "ask-b0")]: summary("Publish public desktop 0.2.1"), [hostKey("old-focus", "ask-b0")]: summary("Wrong host title") } });
    seed([statusNotice()]); panel();
    expect(ids()).toEqual(["delivery-held"]);
    expect(el.textContent).toContain("Mujika");
    expect(el.textContent).toContain("Publish public desktop 0.2.1");
    expect(el.textContent).not.toContain("Wrong host title");
    expect(el.innerHTML).not.toContain("held@2");
    const tag = el.querySelector<HTMLElement>("[data-delegation-tag]")!;
    expect(tag.textContent).toBe("#b0");
    await act(async () => tag.click());
    expect(calls.open).toHaveBeenLastCalledWith("new-host", "ask-b0", { title: "Publish public desktop 0.2.1" });
    await click("Publish public desktop 0.2.1");
    expect(calls.open).toHaveBeenCalledTimes(2);
    // Terminal ask state cannot settle this independent notification input.
    act(() => useDelegations.setState({ byKey: { [hostKey("new-host", "ask-b0")]: summary("Publish public desktop 0.2.1", { execution: "answered", closed: "accepted" }) } }));
    expect(ids()).toEqual(["delivery-held"]);
    expect(el.querySelector('[data-testid="input-status"]')?.getAttribute("data-state")).toBe("waiting");
    expect(el.textContent).toContain("nextUp.state.passiveNote");
    expect(el.textContent).toContain("Ignore this notice");
  });
  it.each([true, false])("describes offline note delivery with offline-submit=%s", async autoStart => {
    seed([statusNotice()]);
    const value = queueRuntimeState("session_offline", autoStart);
    act(() => root.render(h(RuntimeConnectionContext.Provider, { value }, h(QueuePanel, panelProps()))));
    const row = el.querySelector<HTMLElement>('[data-input-id="delivery-held"]')!;
    expect(row.textContent).toContain(autoStart ? "runtime.queue.offlineAutoStart" : "runtime.queue.session_offline");
    expect(row.textContent).not.toContain("nextUp.state.passiveNote");
    await click("Ignore this notice");
  });
  it("shows disconnection on a pending note and preserves its dismiss action without offering to send", async () => {
    seed([statusNotice()]);
    act(() => root.render(h(RuntimeConnectionContext.Provider, { value: "runtime_disconnected" }, h(QueuePanel, panelProps()))));
    const row = el.querySelector<HTMLElement>('[data-input-id="delivery-held"]')!;
    expect(row.textContent).toContain("runtime.queue.runtime_disconnected");
    expect(row.textContent).not.toContain("nextUp.state.passiveNote");
    expect(row.querySelector('[data-effect="readNow"], [data-effect="interruptSend"], [data-effect="sendNow"]')).toBeNull();
    await click("Ignore this notice");
  });
  it("a missing summary keeps the status row, tag, safe fallback and only its ledger dismiss action", async () => {
    agentMessagesOn("new-host").setState({ byId: { "delivery-held": { body: "held@2: internal bus body" } as never } });
    useDelegations.setState({ byKey: { [hostKey("old-focus", "ask-b0")]: summary("Wrong host title") } });
    seed([statusNotice(), record("other-input", { kind: "agentMessage", surface: "pendingNotes", reason: "passive", actions: [] })]); panel();
    const row = el.querySelector<HTMLElement>('[data-input-id="delivery-held"]')!;
    expect(row.textContent).toContain("inputLedger.statusNotification");
    expect(row.querySelector("[data-delegation-tag]")).toBeTruthy();
    expect(row.innerHTML).not.toMatch(/held@2|internal bus body|Wrong host title/);
    await click("Ignore this notice");
    expect(calls.dismiss).toHaveBeenCalledExactlyOnceWith("cutex.s1", "delivery-held", "new-host");
    expect(calls.retry).not.toHaveBeenCalled();
    expect(ids()).toEqual(["delivery-held", "other-input"]);
    seed([statusNotice({ actions: [] })]);
    // Not offered by the host: the disposal stays visible but grey with its reason (registry: never a row without an exit).
    const ignore = [...el.querySelectorAll("button")].find(b => b.textContent === "Ignore this notice")!;
    expect(ignore.disabled).toBe(true); expect(ignore.dataset.disabledReason).toBe("notOffered");
  });
  it("other input kinds retain unknown raw prose without interpreting its prefix", () => {
    seed([statusNotice({ kind: "delegationResult", preview: "held@2: unstructured result prose" })]); panel();
    expect(el.textContent).toContain("held@2: unstructured result prose");
    expect(el.querySelector('[data-tip-overflow][data-tip^="held@2: unstructured result prose"]')).toBeTruthy();
    expect(el.textContent).toContain("Dismiss");
    // Registry 1.4: a result row keeps its delegation link.
    expect(el.querySelector("[data-delegation-tag]")).toBeTruthy();
  });
  it("shows owner restart recovery actions in NextUp only as offered by cutex", async () => {
    const owner = record("restart-owner", { kind: "owner", surface: "nextUp", state: "uncertain", reason: "runtimeLost", actions: ["retry", "dismiss"] });
    seed([owner]); panel();
    const row = el.querySelector<HTMLElement>('[data-input-id="restart-owner"]')!;
    expect(row.dataset.surface).toBe("nextUp");
    expect([...row.querySelectorAll("button:not([data-testid=row-text])")].map(b => b.textContent)).toEqual(["Resend", "Dismiss", "View reason"]);
    await click("Resend"); await click("Dismiss");
    expect(calls.retry).toHaveBeenCalledExactlyOnceWith("cutex.s1", "restart-owner", "new-host");
    expect(calls.dismiss).toHaveBeenCalledExactlyOnceWith("cutex.s1", "restart-owner", "new-host");
    expect(useApp.getState().inputs[key]!.records.get("restart-owner")).toBe(owner);
    seed([{ ...owner, actions: [] }]);
    const left = [...el.querySelector('[data-input-id="restart-owner"]')!.querySelectorAll<HTMLButtonElement>("button:not([data-testid=row-text])")];
    expect(left.filter(b => !b.disabled).map(b => b.textContent)).toEqual(["View reason"]);
    expect(left.find(b => b.textContent === "Dismiss")?.dataset.disabledReason).toBe("notOffered");
  });
  it("reads bus body without using its delivered/dismissed state", () => {
    seed([record("note", { surface: "pendingNotes", kind: "agentMessage", state: "waiting", reason: "passive" })]);
    agentMessagesOn("new-host").setState({ byId: { note: { messageId: "note", body: "full bus body", state: "delivered", to: "cutex.s1" } as never }, dismissed: new Set(["note"]) });
    panel(); expect(ids()).toEqual(["note"]); expect(el.textContent).toContain("full bus body");
  });
  // Owner report 2026-11-19: a 待读留言 row's full text showed in a native title, and the row did not say how old it is.
  // Owner report 2026-11-19 + cross-review of 040eefe42 (P3): the age is the message's confirmed time (the note's Agent
  // Bus queuedAt / sentAt), never the ledger record's createdAt — a backfilled record is created long after the note.
  it("a note's age is its Agent Bus time, not a backfilled record's createdAt; the text is the app tip, never a native title", () => {
    const now = T0 + 20*86400000;
    const body = "feat/mobile-approvals 52af1b280 merged to main — a long note the row cuts off";
    seed([record("note", { surface: "pendingNotes", kind: "agentMessage", state: "uncertain", reason: "receiptTimeout", actions: ["retry", "dismiss"], createdAt: iso(now - 5_000) })]);
    agentMessagesOn("new-host").setState({ byId: { note: { messageId: "note", body, state: "pending", to: "cutex.s1", sentAt: (now - 3*3600_000 - 60_000) / 1000 } as never } });
    panel();
    const row = el.querySelector('[data-testid="ledger-queue-row"][data-input-id="note"]')!;
    expect(row.querySelector('[data-testid="row-age"]')?.textContent).toBe("queue.row.hoursAgo(3)");
    expect(row.querySelector('[data-testid="row-age"]')?.getAttribute("data-tip")).toBe("queue.row.sentAt");
    const text = row.querySelector('[data-testid="row-text"]')!;
    expect(text.hasAttribute("data-tip-overflow")).toBe(true);
    expect(text.getAttribute("data-tip")).toBe(body + "\nqueue.row.sentAt");
    expect([...row.querySelectorAll("[title]")].map(n => n.getAttribute("title"))).not.toContain(body);
  });
  it("without a message time: no age on the row, and the tip says only 记录于 (the record's createdAt)", () => {
    seed([record("orphan", { surface: "pendingNotes", kind: "agentMessage", state: "waiting", reason: "passive", createdAt: iso(T0) })]); panel();
    const row = el.querySelector('[data-testid="ledger-queue-row"][data-input-id="orphan"]')!;
    expect(row.querySelector('[data-testid="row-age"]')).toBeNull();
    expect(row.querySelector('[data-testid="row-text"]')?.getAttribute("data-tip")).toMatch(/\nqueue\.row\.recordedAt$/);
  });
  it("the owner's own queued message: no age on the row; its queue item time (else 记录于) in the tip", () => {
    seed([record("mine", { surface: "nextUp", state: "waiting", reason: "explicitQueue", actions: [], createdAt: iso(T0) })]); panel();
    const row = el.querySelector('[data-testid="ledger-queue-row"][data-input-id="mine"]')!;
    expect(row.querySelector('[data-testid="row-age"]')).toBeNull();
    expect(row.querySelector('[data-testid="row-text"]')?.getAttribute("data-tip")).toMatch(/\nqueue\.row\.recordedAt$/);
  });
  // Cross-review of 040eefe42 (P1, P2): the text and the age are keyboard-focusable tip anchors; text past the tip's cap
  // opens whole (selectable, with 复制) on click.
  it("keyboard focus on the row text shows the app tip; the age is focusable too", () => {
    const now = T0 + 20*86400000;
    seed([record("note", { surface: "pendingNotes", kind: "agentMessage", state: "waiting", reason: "passive", createdAt: iso(now) })]);
    agentMessagesOn("new-host").setState({ byId: { note: { messageId: "note", body: "a note cut off in its row", state: "pending", to: "cutex.s1", sentAt: (now - 120_000) / 1000 } as never } });
    panel();
    const detach = installTips(window);
    try {
      const text = el.querySelector<HTMLElement>('[data-input-id="note"] [data-testid="row-text"]')!;
      Object.defineProperty(text, "scrollWidth", { configurable: true, value: 400 });
      Object.defineProperty(text, "clientWidth", { configurable: true, value: 120 });
      // jsdom has no keyboard-modality heuristic: the focused element counts as :focus-visible (as after Tab).
      const original = Element.prototype.matches;
      const visible = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) { return selector === ":focus-visible" ? this === document.activeElement : original.call(this, selector); });
      act(() => text.focus());
      expect(document.activeElement).toBe(text);
      act(() => { vi.advanceTimersByTime(TIP_DELAY + 20); });
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe("a note cut off in its row\nqueue.row.sentAt");
      visible.mockRestore();
      const age = el.querySelector<HTMLElement>('[data-input-id="note"] [data-testid="row-age"]')!;
      expect(age.tabIndex).toBe(0);
      expect(age.getAttribute("data-tip")).toBe("queue.row.sentAt");
    } finally { detach(); }
  });
  it("text past the tip's cap: the tip is a preview, a click opens the whole text, selectable and copyable", async () => {
    const now = T0 + 20*86400000;
    const body = "start " + "x".repeat(1400) + " END";
    seed([record("long", { surface: "pendingNotes", kind: "agentMessage", state: "waiting", reason: "passive", createdAt: iso(now) })]);
    agentMessagesOn("new-host").setState({ byId: { long: { messageId: "long", body, state: "pending", to: "cutex.s1", sentAt: (now - 60_000) / 1000 } as never } });
    panel();
    const text = el.querySelector<HTMLElement>('[data-input-id="long"] [data-testid="row-text"]')!;
    expect(text.getAttribute("data-tip")).not.toContain("END");
    expect(text.getAttribute("data-tip")!.split("\n")[0]).toHaveLength(ROW_TIP_MAX);
    await act(async () => text.click());
    expect(text.getAttribute("aria-expanded")).toBe("true");
    const full = document.querySelector('[data-row-full-text] [data-testid="row-full-text"]')!;
    expect(full.textContent).toBe(body);
    expect(full.className).toContain("selectable");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="row-full-copy"]')!.click());
    expect(writeText).toHaveBeenCalledWith(body);
  });
  // Re-review of b8d26c931 (P2): a loaded thumbnail is a button, so it sits beside the full-text trigger, never in it.
  it("a queued message with an image: the thumbnail button is the trigger's sibling; each opens its own thing", async () => {
    const item = { ...queued("img"), input: [{ type: "text", text: "look at this" }, { type: "localImage", path: "C:\\shots\\a.png" }] } as QueueItem;
    seed([mergeable("img", 1)]); panel({ items: [item] });
    const row = el.querySelector<HTMLElement>('[data-testid="ledger-queue-row"][data-input-id="img"]')!;
    expect(row.querySelector("button button")).toBeNull();
    const trigger = row.querySelector<HTMLButtonElement>('[data-testid="row-text"]')!;
    const thumb = row.querySelector<HTMLButtonElement>("[data-thumb-button]")!;
    expect(thumb).not.toBeNull();
    expect(trigger.contains(thumb)).toBe(false);
    expect(trigger.parentElement).toBe(thumb.parentElement);
    expect(trigger.textContent).toContain("look at this");
    await act(async () => thumb.click());
    expect(calls.zoom).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-row-full-text]")).toBeNull();
    await act(async () => trigger.click());
    expect(document.querySelector('[data-row-full-text] [data-testid="row-full-text"]')?.textContent).toBe("look at this");
    expect(calls.zoom).toHaveBeenCalledTimes(1);
  });
  // Third review of c10c1720d (P2): text A → image → text B keeps its order; each text run is its own trigger.
  it("text, image, text: order kept, no nested buttons, both text runs and the image respond to clicks", async () => {
    const item = { ...queued("mix"), input: [{ type: "text", text: "before" }, { type: "localImage", path: "C:\\shots\\m.png" }, { type: "text", text: "after" }] } as QueueItem;
    seed([mergeable("mix", 1)]); panel({ items: [item] });
    const row = el.querySelector<HTMLElement>('[data-testid="ledger-queue-row"][data-input-id="mix"]')!;
    expect(row.querySelector("button button")).toBeNull();
    const inline = row.querySelector('[data-testid="queued-message-inline"]')!;
    expect([...inline.children].map(c => c.matches('[data-testid="row-text"]') ? "text:" + c.textContent : c.matches("[data-thumb-button]") ? "image" : "?")).toEqual(["text:before", "image", "text:after"]);
    const [first, second] = [...inline.querySelectorAll<HTMLButtonElement>('[data-testid="row-text"]')];
    calls.zoom.mockClear();
    await act(async () => inline.querySelector<HTMLButtonElement>("[data-thumb-button]")!.click());
    expect(calls.zoom).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-row-full-text]")).toBeNull();
    for (const trigger of [first!, second!]) {
      await act(async () => trigger.click());
      expect(document.querySelector('[data-row-full-text] [data-testid="row-full-text"]')?.textContent).toBe("before\nafter");
      await act(async () => trigger.click()); // closes again
      expect(document.querySelector("[data-row-full-text]")).toBeNull();
    }
    expect(calls.zoom).toHaveBeenCalledTimes(1);
  });
  it("an image-only queued message has no empty text trigger", () => {
    const item = { ...queued("pic"), input: [{ type: "localImage", path: "C:\\shots\\p.png" }] } as QueueItem;
    seed([mergeable("pic", 1)]); panel({ items: [item] });
    const row = el.querySelector<HTMLElement>('[data-testid="ledger-queue-row"][data-input-id="pic"]')!;
    expect(row.querySelector('[data-testid="row-text"]')).toBeNull();
    expect(row.querySelector("[data-thumb-button]")).not.toBeNull();
  });
  // Re-review of b8d26c931 (P2): in a short window the list is an overlay that closes on focus leaving it or a press
  // elsewhere; the full-text panel (portaled to body, focusing 复制) is the overlay's own, not "elsewhere".
  it("short window: the expanded overlay stays open while a row's full-text panel opens and is used", async () => {
    const now = T0 + 20*86400000;
    seed([record("note", { surface: "pendingNotes", kind: "agentMessage", state: "waiting", reason: "passive", createdAt: iso(now) })]);
    agentMessagesOn("new-host").setState({ byId: { note: { messageId: "note", body: "the whole note", state: "pending", to: "cutex.s1", sentAt: (now - 60_000) / 1000 } as never } });
    const store = createShortPaneStore(); store.set(true);
    act(() => root.render(h(ShortPaneContext.Provider, { value: store }, h(QueuePanel, panelProps()))));
    const overlay = () => el.querySelector<HTMLElement>('[data-testid="queue-overlay"]')!;
    expect(overlay().getAttribute("aria-hidden")).toBe("true");
    await act(async () => el.querySelector<HTMLButtonElement>('[data-testid="queue-collapse"]')!.click());
    expect(overlay().hasAttribute("aria-hidden")).toBe(false);
    const trigger = overlay().querySelector<HTMLButtonElement>('[data-testid="row-text"]')!;
    act(() => trigger.focus());
    await act(async () => trigger.click());
    const copy = document.querySelector<HTMLButtonElement>('[data-row-full-text] [data-testid="row-full-copy"]')!;
    expect(document.activeElement).toBe(copy); // the panel took the focus (out of the tray's DOM)
    expect(overlay().hasAttribute("aria-hidden")).toBe(false);
    expect(document.querySelector('[data-row-full-text] [data-testid="row-full-text"]')?.textContent).toBe("the whole note");
    await act(async () => { copy.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); copy.click(); });
    expect(overlay().hasAttribute("aria-hidden")).toBe(false);
    expect(document.querySelector("[data-row-full-text]")).not.toBeNull();
    // A press really elsewhere still closes the overlay.
    const elsewhere = document.createElement("button"); document.body.append(elsewhere);
    await act(async () => { elsewhere.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    expect(overlay().getAttribute("aria-hidden")).toBe("true");
    elsewhere.remove();
  });
  it("routes single retry and dismiss to the record's host; keeps the row pending authoritative update", async () => {
    seed([record("a", { surface: "nextUp", state: "uncertain", reason: "receiptTimeout", actions: ["retry","dismiss"] })]); panel();
    await click("Resend"); await click("Dismiss");
    expect(calls.retry).toHaveBeenCalledWith("cutex.s1","a","new-host"); expect(calls.dismiss).toHaveBeenCalledWith("cutex.s1","a","new-host");
    expect(ids()).toEqual(["a"]);
  });
  it("uses a local sender face and a neutral face for a peer note without directory identity", () => {
    const sender = { kind: "agent" as const, id: "worker", cutexSessionId: "worker", name: "Worker", host: null };
    seed([record("local-note", { kind: "agentMessage", surface: "pendingNotes", state: "accepted", sender }),
      record("peer-note", { kind: "peerMessage", surface: "pendingNotes", state: "accepted", sender: { ...sender, kind: "peer", id: "remote-worker", cutexSessionId: "remote-worker", host: "Remote" } }),
      record("system-note", { kind: "systemNotice", surface: "pendingNotes", state: "waiting", reason: "passive", sender: { kind: "cutex", id: "cutex-service", name: "Cutex", cutexSessionId: null, host: null } })]);
    panel();
    expect(calls.sidebar).toHaveBeenCalledWith(expect.anything(), "new-host");
    for (const id of ["local-note", "peer-note"]) {
      const row = el.querySelector(`[data-testid="ledger-queue-row"][data-input-id="${id}"]`)!;
      const face = id === "local-note" ? "worker" : "";
      expect(row.querySelector(`[data-agent-avatar="${face}"][data-size="16"][data-agent="true"]`)).not.toBeNull();
      expect(row.querySelector("svg:not(.lucide-info)")).toBeNull(); // no kind icon (the ⓘ of 待读留言 is not one)
    }
    const system = el.querySelector('[data-testid="ledger-queue-row"][data-input-id="system-note"]')!;
    expect(system.querySelector("[data-agent-avatar]")).toBeNull();
    expect(system.querySelector("svg")).not.toBeNull();
  });

  it("12-15: cutex's approvals read as their kind, never cutex's raw text; an alarm an agent set and an agent stay as written", async () => {
    // cutex's real preview: whitespace collapsed, 80 characters, no mark (management/v2/input_ledger.rs).
    const cut = (text: string) => [...text.replace(/\s+/g, " ")].slice(0, 80).join("");
    const ROUTING = '[Project routing approval requested]\n{"projectId":"desktop","approvalId":"routing-approval-f7332c7c35d1","revision":1,"requestDigest":"d"}';
    const APR = "apr-" + "9".repeat(32);
    const DENIED = `[cutex approvals] The owner denied ${APR} (Check preview service). Owner's note: Pause. See cutex:artifact/art-12 first. Do not retry the same call; choose another way or ask the owner.`;
    const AMBIGUOUS = `[cutex approvals] The owner denied ${APR} (run x). Owner's note: please resubmit (seen)). Do not retry the same call; choose another way or ask the owner.`;
    const APPROVED = `[cutex approvals] The owner approved ${APR} (Push cutex:artifact/art-12 to main). Retry the same tool call now with the same arguments; it proceeds once. The approval lapses after 24 h.`;
    const approval = { kind: "approval" as const, id: "Cutex Alarm", name: "Cutex Alarm", cutexSessionId: null, host: null };
    const alarm = { kind: "alarm" as const, id: "Cutex Alarm", name: "Cutex Alarm", cutexSessionId: null, host: null };
    const agent = { kind: "agent" as const, id: "mika", cutexSessionId: "mika", name: "Mika", host: null };
    seed([record("alarm-approval-1", { kind: "systemNotice", surface: "nextUp", state: "waiting", reason: "afterTurn", sender: approval, preview: cut(ROUTING) }),
      record("alarm-approval-2", { kind: "systemNotice", surface: "pendingNotes", state: "accepted", sender: approval, preview: cut(DENIED) }),
      record("alarm-approval-3", { kind: "systemNotice", surface: "nextUp", state: "waiting", reason: "afterTurn", sender: approval, preview: cut(APPROVED) }),
      // P1: an ordinary alarm (an agent may set one) worded as an owner decision.
      record("alarm-agent-set", { kind: "alarm", surface: "nextUp", state: "waiting", reason: "afterTurn", sender: alarm, preview: cut(APPROVED) }),
      record("quoted", { kind: "agentMessage", surface: "nextUp", state: "waiting", reason: "afterTurn", sender: agent, preview: cut(ROUTING) }),
      // Review of 3334a28d: an old denial whose note split is not certain (a summary holding the marker, no note).
      record("alarm-approval-4", { kind: "systemNotice", surface: "pendingNotes", state: "accepted", sender: approval, preview: cut(AMBIGUOUS) })], delivery("turn", 1));
    // The pending note's whole text from the Agent Bus (待读入 passes it as the row's body); an empty cached body is no body.
    agentMessagesOn("new-host").setState({ byId: { "alarm-approval-4": { messageId: "alarm-approval-4", body: AMBIGUOUS, state: "pending", to: "cutex.s1" } as never,
      "alarm-approval-2": { messageId: "alarm-approval-2", body: DENIED, state: "pending", to: "cutex.s1" } as never,
      "alarm-approval-3": { messageId: "alarm-approval-3", body: "", state: "pending", to: "cutex.s1" } as never } });
    panel();
    const row = (id: string) => el.querySelector<HTMLElement>(`[data-input-id="${id}"]`)!;
    expect(row("alarm-approval-1").textContent).toContain("delegation.routing.title");
    expect(row("alarm-approval-1").textContent).not.toContain("approvalId");
    // Whole body: the real note kept whole.
    expect(row("alarm-approval-2").textContent).toContain("approvalNotice.kind · approvalNotice.denied · Check preview service · approvalNotice.note");
    expect(row("alarm-approval-2").textContent).not.toContain("[cutex approvals]");
    // Preview only: the decision, not a summary cut to `Check`.
    expect(row("alarm-approval-3").querySelector('[data-testid="row-text"]')!.textContent).toBe("approvalNotice.kind · approvalNotice.denied".replace("denied", "approved"));
    expect(row("alarm-agent-set").textContent).toContain("[cutex approvals] The owner approved");
    expect(row("alarm-agent-set").textContent).not.toContain("approvalNotice");
    expect(row("alarm-approval-4").querySelector('[data-testid="row-text"]')!.textContent).toBe("approvalNotice.kind · approvalNotice.denied");
    expect(row("quoted").textContent).toContain('[Project routing approval requested] {"projectId"');
    // P2: 原文 is the text as written (refs kept, copied as is); with only the preview, it says so (not copied).
    await act(async () => row("alarm-approval-3").querySelector<HTMLButtonElement>('[data-testid="row-text"]')!.click());
    expect(document.querySelector('[data-testid="row-full-text"]')!.textContent).toBe(cut(APPROVED).trim());
    expect(document.querySelector('[data-testid="row-full-note"]')!.textContent).toBe("queue.row.previewOnly");
    await act(async () => row("alarm-approval-3").querySelector<HTMLButtonElement>('[data-testid="row-text"]')!.click());
    await act(async () => row("alarm-approval-2").querySelector<HTMLButtonElement>('[data-testid="row-text"]')!.click());
    expect(document.querySelector('[data-testid="row-full-text"]')!.textContent).toBe(DENIED);
    expect(document.querySelector('[data-testid="row-full-note"]')).toBeNull();
  });
  it("a remote service notice keeps the verified summary in the row, hover and full-text view", async () => {
    const id = "alarm-remote-service";
    seed([record(id, {
      kind: "systemNotice", surface: "nextUp", state: "waiting", reason: "afterTurn", preview: "private carrier",
      sender: { kind: "cutex", id: "cutex-personal-assistants", name: "Cutex", cutexSessionId: null, host: null },
      details: { notice: { kind: "remoteRevisionResult", code: "personal_assistant_cross_host_notice", body: "Revision delivered",
        overlength: { documentId: "doc-0123456789abcdef0123456789abcdef" },
        source: { role: "service", instanceId: "ci-" + "c".repeat(32), hostLabel: "East" } } },
    })], delivery("turn", 1));
    panel();
    const row = el.querySelector<HTMLElement>(`[data-input-id="${id}"]`)!;
    expect(row.textContent).toContain("systemNotice.peerSystem");
    expect(row.querySelector('[data-tip="doc-0123456789abcdef0123456789abcdef"]')?.textContent).toBe("systemNotice.overlengthSaved");
    expect(row.querySelector("[role=link]")).toBeNull();
    expect(row.innerHTML).not.toContain("private carrier");
    const text = row.querySelector<HTMLElement>('[data-testid="row-text"]')!;
    expect(text.textContent).toContain("Revision delivered");
    await act(async () => text.click());
    const full = document.querySelector('[data-testid="row-full-text"]')!;
    expect(full.textContent).toContain("Revision delivered");
    expect(full.textContent).not.toContain("private carrier");
  });

  it("keeps a PA-shaped reminder as ordinary text only for the exact self-set alarm", async () => {
    const sessionId = "cutex.s1";
    const id = "alarm-example";
    const preview = 'Personal Assistant request update v1 {"requestId":"example"';
    const alarm: AlarmView = {
      id, alarmId: "example", ownerKind: "agent", ownerCutexSessionId: sessionId, ownerName: "Agent",
      targetCutexSessionId: sessionId, targetName: "Agent", at: iso(T0), delaySeconds: null, state: "queued",
      attempts: 1, lastAttemptAt: null, lastError: null, messagePreview: preview, messageChars: preview.length, messageTruncated: false,
    };
    const cached = (value: AlarmView) => ({ alarms: [value], loaded: true, error: null });
    const sameHost = alarmCacheKey("new-host", sessionId);
    seed([record(id, {
      kind: "alarm", surface: "nextUp", state: "waiting", reason: "afterTurn", preview,
      sender: { kind: "alarm", id: "Cutex Alarm", name: "Cutex Alarm", cutexSessionId: null, host: null },
    })], delivery("turn", 1));
    useAlarmCache.setState({ byKey: {
      [alarmCacheKey("old-focus", sessionId)]: cached(alarm),
      [sameHost]: cached({ ...alarm, targetCutexSessionId: "cutex.other" }),
    } });
    panel();
    const text = el.querySelector<HTMLElement>(`[data-input-id="${id}"] [data-testid="row-text"]`)!;
    expect(text.textContent).toBe("systemNotice.paRequestUpdate");
    expect(text.getAttribute("data-tip")).not.toContain("requestId");
    await act(async () => text.click());
    expect(document.querySelector('[data-testid="row-full-text"]')?.textContent).toBe("systemNotice.paRequestUpdate");
    await act(async () => text.click());

    act(() => useAlarmCache.setState({ byKey: { [sameHost]: cached(alarm) } }));
    expect(text.textContent).toBe(preview);
    expect(text.querySelector('a,[role="link"]')).toBeNull();
  });

  it("12-15: the record's details.notice (r336) whatever the sender: cutex's quota notice, queued as a passive agent note", () => {
    const quota = { kind: "agent" as const, id: "cutex-profile-quota", name: "cutex-profile-quota", cutexSessionId: null, host: null };
    const TEXT = "[profile_quota_notice] Sol / 5h: At the recent rate, quota will run out around 14:30; quota resets tomorrow at 05:00 Members with queued or ongoing work: Mika.";
    seed([record("quota-new", { kind: "agentMessage", surface: "pendingNotes", state: "accepted", reason: "passive", sender: quota, preview: TEXT.slice(0, 80),
        details: { notice: { kind: "profileQuota", code: "profile_quota_notice", profile: "Sol", windows: [{ id: "weekly", label: "7d", state: "remaining", remainingPercentTenths: 80 }], members: [] } } }),
      // The same text without fields (an older host, or anyone else): as written.
      record("quota-old", { kind: "agentMessage", surface: "pendingNotes", state: "accepted", reason: "passive", sender: quota, preview: TEXT.slice(0, 80) })]);
    panel();
    const row = (id: string) => el.querySelector<HTMLElement>(`[data-input-id="${id}"]`)!;
    expect(row("quota-new").textContent).toContain("quotaNotice.kind");
    expect(row("quota-new").textContent).not.toContain("[profile_quota_notice]");
    expect(row("quota-old").textContent).toContain("[profile_quota_notice] Sol");
    // With its fields the row is cutex's (its mark, not an agent avatar); without them it stays the note it was queued as.
    expect(row("quota-new").querySelector("[data-agent-avatar]")).toBeNull();
    expect(row("quota-new").textContent).toContain("system.cutex");
    expect(row("quota-old").textContent).not.toContain("system.cutex");
  });
  it("r336: cutex's identity event reads as its kind (cutex sender, cutex's identity id); another id stays as written", () => {
    const cutex = { kind: "cutex" as const, id: "cutex", name: "cutex", cutexSessionId: null, host: null };
    const PREVIEW = 'Current Cutex agent identity {"sessionId":"cutex.lead","name":"Lead","project":{"id"';
    seed([record("agent-identity-1", { kind: "systemNotice", surface: "nextUp", state: "waiting", reason: "afterTurn", sender: cutex, preview: PREVIEW }),
      record("other-cutex", { kind: "systemNotice", surface: "nextUp", state: "waiting", reason: "afterTurn", sender: cutex, preview: PREVIEW })], delivery("turn", 1));
    panel();
    const row = (id: string) => el.querySelector<HTMLElement>(`[data-input-id="${id}"]`)!;
    expect(row("agent-identity-1").querySelector('[data-testid="row-text"]')!.textContent).toBe("agentIdentity.kind");
    expect(row("other-cutex").textContent).toContain("Current Cutex agent identity {");
  });
  it("removes a pending note on the authoritative inContext/timeline update while its turn is still running", () => {
    const note = record("note", { kind: "agentMessage", state: "accepted", surface: "pendingNotes" });
    seed([note], delivery("turn", 3)); panel();
    expect(ids()).toEqual(["note"]);
    seed([{ ...note, state: "inContext", surface: "timeline", timelineItemId: "note", turnId: "still-running", rev: 4 }], delivery("turn", 4));
    expect(ids()).toEqual([]);
    expect(el.querySelector('[data-testid="pending-messages"]')).toBeNull();
  });
  it("bulk dismiss includes timeline uncertainty, respects offered actions, and preserves failed rows", async () => {
    calls.dismiss.mockImplementation((_s,id) => id === "a" ? Promise.reject(Error("failed")) : Promise.resolve());
    seed([record("a", { surface: "timeline", state: "uncertain", reason: "outcomeUnknown", actions: ["dismiss"] }),
      record("b", { surface: "pendingNotes", state: "uncertain", reason: "outcomeUnknown", actions: ["dismiss"] }),
      record("c", { surface: "nextUp", state: "uncertain", reason: "outcomeUnknown", actions: [] })]); panel();
    await click("Clear all unconfirmed (2)"); expect(calls.dismiss).not.toHaveBeenCalled(); await click("Click again to clear (2)");
    expect(calls.dismiss.mock.calls.map(c => c[1])).toEqual(["a","b"]);
    expect(calls.notify).toHaveBeenCalledWith("inputLedger.cleanupFailed(1)","error",{ hostId: "new-host", sessionId: "cutex.s1" });
    expect(ids()).toEqual(["c","b"]);
  });
  it("bulk cleanup counts an explicit refusal ({ok:false}) as a failure and says so", async () => {
    calls.dismiss.mockImplementation((_s, id) => Promise.resolve(id === "b" ? { ok: false, reason: "notOffered" } : { ok: true }));
    seed([record("a", { surface: "nextUp", state: "uncertain", reason: "outcomeUnknown", actions: ["dismiss"] }),
      record("b", { surface: "nextUp", state: "uncertain", reason: "outcomeUnknown", actions: ["dismiss"] })]); panel();
    await click("Clear all unconfirmed (2)"); await click("Click again to clear (2)");
    expect(calls.notify).toHaveBeenCalledWith("inputLedger.cleanupFailed(1)", "error", { hostId: "new-host", sessionId: "cutex.s1" });
  });
  it("renders only registered panel controls (registry §三), never a free section", () => {
    seed([record("a", { surface: "nextUp", state: "uncertain", reason: "outcomeUnknown", actions: ["dismiss"] })]);
    panel({ sections: [{ node: h("span", null, "free-section") }, { node: h("span", null, "reset-credit"), control: "resetCredit" },
      { node: h("span", null, "agent-paused"), control: "agentPaused" }, { node: h("span", null, "legacy-paused"), control: "legacyPausedQueue" }] });
    expect(el.textContent).not.toContain("free-section");
    expect(el.textContent).toContain("reset-credit");
    expect(el.textContent).toContain("agent-paused"); // 1.8: kept in Next Up
    expect(el.textContent).not.toContain("legacy-paused"); // 1.8: old hosts only
  });
  it("shows offline O0 once and replaces it with the first server record", () => {
    seed([],delivery("offline",1)); act(() => useApp.setState({ ledgerOutbox: { [key]: [{ inputId: "o0", hostId: "new-host", sessionId: "cutex.s1", text: "offline", extra: [], strategy: "auto", phase: "sending", createdAt: iso(T0) }] } })); panel();
    expect(el.querySelectorAll('[data-testid="ledger-nextup-outbox"]')).toHaveLength(1);
    seed([record("o0", { surface: "nextUp", state: "waiting", reason: "agentOffline" })],delivery("starting",2));
    expect(el.querySelectorAll('[data-testid="ledger-nextup-outbox"]')).toHaveLength(0); expect(ids()).toEqual(["o0"]);
    seed([record("o0", { surface: "timeline", state: "accepted" })]); expect(ids()).toEqual([]);
    seed([],delivery("idle",3)); expect(el.querySelector('[data-testid="ledger-nextup-outbox"]')).toBeNull();
  });
  it("keeps old uncertainty indefinitely", () => {
    expect(ledgerQueue(session([record("old", { surface: "nextUp", state: "uncertain", reason: "outcomeUnknown" })]), T0+20*86400000).nextUp.map(r=>r.inputId)).toEqual(["old"]);
  });
  it("fixes row and action heights with long text; hover introduces no height rule", () => {
    seed([record("long", { surface: "nextUp", state: "uncertain", reason: "outcomeUnknown", preview: "long ".repeat(100), actions: ["retry","dismiss"] })]); panel();
    const row = el.querySelector<HTMLElement>('[data-testid="ledger-queue-row"]')!;
    expect(row.classList.contains("h-6")).toBe(true); expect(row.classList.contains("max-h-6")).toBe(true);
    expect(row.className).not.toMatch(/hover[^ ]*:h-/);
    for (const button of row.querySelectorAll("button:not([data-testid=row-text])")) expect(button.classList.contains("h-5")).toBe(true);
  });
});
describe("shared ledger statuses", () => {
  const lease = (holder: "ask" | "event" | "owner", stale = false) => ({ holder, turnId: null, since: iso(T0), runtimeGeneration: 1, inputIds: [], reconcile: { state: stale ? "stale" as const : "checking" as const } });
  it.each(["turn", "held"] as const)("does not create a duplicate queue group for delegation %s", state => {
    seed([], delivery(state, 1, { reason: state === "held" ? "delegationLease" : null, turn: state === "turn" ? { kind: "ask", askId: "ask-private", turnId: "t", inputIds: [], startedAt: iso(T0) } : null, lease: lease("ask") }));
    panel(); expect(el.querySelector('[data-testid="queue-tray"]')).toBeNull();
    seed([record("unlinked", { surface: "nextUp", state: "waiting", reason: "delegationLease" })], delivery(state, 2, { reason: state === "held" ? "delegationLease" : null, turn: state === "turn" ? { kind: "ask", askId: "ask-private", turnId: "t", inputIds: [], startedAt: iso(T0) } : null, lease: lease("ask") }));
    expect(ids()).toEqual(["unlinked"]);
    expect(el.querySelector('[data-testid="delivery-status"]')).toBeNull();
  });
  it.each(["ask", "event", "owner"] as const)("preserves stale %s lease recovery in the queue", async holder => {
    seed([], delivery("held", 1, { reason: holder === "ask" ? "delegationLease" : "eventLease", lease: lease(holder, true) })); panel();
    expect(el.querySelector('[data-testid="delivery-status"]')).toBeTruthy();
    await click("inputLedger.release"); expect(calls.release).not.toHaveBeenCalled();
    await click("inputLedger.releaseAgain"); expect(calls.release).toHaveBeenCalledWith("cutex.s1", "new-host");
  });
  it("shows stale lease recovery only in the queue, not also in the session header", async () => {
    const state = delivery("held", 1, { reason: "delegationLease", lease: lease("ask", true) });
    seed([], state);
    act(() => root.render(h("div", {}, h(SessionDeliveryStatus, { delivery: state, sessionId: "cutex.s1", hostId: "new-host" }), h(QueuePanel, panelProps()))));
    expect([...el.querySelectorAll("button")].filter(node => node.textContent === "inputLedger.release")).toHaveLength(1);
    expect(el.querySelector('[data-testid="queue-tray"]')?.textContent).toContain("inputLedger.release");
    await click("inputLedger.release"); expect(calls.release).not.toHaveBeenCalled();
    await click("inputLedger.releaseAgain"); expect(calls.release).toHaveBeenCalledTimes(1);
  });
  it.each(["event", "owner"] as const)("preserves ordinary %s lease delivery alerts", holder => {
    seed([], delivery("held", 1, { reason: "eventLease", lease: lease(holder) })); panel();
    expect(el.querySelector('[data-testid="delivery-status"]')).toBeTruthy();
  });
  it.each(["paused", "stopHold"] as const)("preserves %s recovery even with an ask lease", async reason => {
    seed([], delivery("held", 1, { reason, lease: lease("ask") })); panel();
    await click("paused.resume"); expect(calls.resume).toHaveBeenCalledWith("cutex.s1", "new-host");
  });
  // Owner 12-31 (waveline, df2c4763-…): an agent_tell carried with the owner's queued message read 「暂停中，未发送」
  // with a grey 继续 while the agent was working; it was delivered 25 s later. The record exactly as the host sent it.
  it("a wake carried with the owner's queued message reads 等待读入, never paused, and offers no 继续", () => {
    const tell = record("df2c4763", { kind: "agentMessage", state: "waiting", reason: "afterTurn", surface: "nextUp", preview: "tell", actions: ["dismiss", "hold"],
      wakeSchedule: { capability: "soon", timing: "nextStep", nextStepAt: null, waitSecs: 0, held: "carriedByOwner" } });
    seed([tell], delivery("turn", 1, { turn: { kind: "owner", askId: null, turnId: "t", inputIds: [], startedAt: iso(T0) } }));
    panel();
    const row = el.querySelector<HTMLElement>('[data-testid="ledger-queue-row"][data-input-id="df2c4763"]')!;
    expect(row.querySelector('[data-next-up-state]')?.getAttribute("data-next-up-state")).toBe("awaitingRead");
    expect(row.textContent).toContain("nextUp.state.awaitingRead · nextUp.note.carriedByOwner");
    expect(row.textContent).not.toContain("nextUp.state.paused");
    expect(row.querySelector('[data-effect="resume"]')).toBeNull();
  });
  it("继续 shows only while the agent is paused, not on a paused row while the agent works", () => {
    const held = record("p", { kind: "agentMessage", state: "waiting", reason: "paused", surface: "nextUp", preview: "p", actions: ["dismiss"] });
    seed([held], delivery("turn", 1));
    act(() => root.render(h(InputStatus, { record: held, sessionId: "cutex.s1", hostId: "new-host" })));
    expect(el.querySelector('[data-next-up-state="paused"]')).not.toBeNull();
    expect(el.querySelector('[data-effect="resume"]')).toBeNull();
    expect(el.querySelector('[data-effect="dismiss"]')).not.toBeNull();
    seed([held], delivery("held", 2, { reason: "paused" }));
    act(() => root.render(h(InputStatus, { record: held, sessionId: "cutex.s1", hostId: "new-host" })));
    expect(el.querySelector('[data-effect="resume"]')?.hasAttribute("data-enabled")).toBe(true);
  });
  it("displays and reports unknown reason codes", () => {
    act(()=>root.render(h(InputStatus,{record:record("u",{state:"waiting",reason:"futureReason"}),sessionId:"cutex.s1"})));
    // State unknown: plain words as the main text, the raw code only in the details and the diagnostic log.
    // The code is on the row too (owner 2026-12-06: unknown codes stay visible), next to the generic words.
    expect(el.textContent).toContain("unknownCode.with");
    expect(calls.log).toHaveBeenCalledOnce(); expect(String(calls.log.mock.calls[0]![0].message)).toContain("futureReason");
    expect([...el.querySelectorAll("button")].map(b => b.dataset.effect)).toEqual(["refresh", "viewDetails", "clearNotice"]);
  });
  it("counts down only the host deadline and never infers a new state at zero", () => {
    act(()=>root.render(h(DeliveryStatus,{delivery:delivery("held",1,{reason:"hostBusy",heldUntil:iso(Date.now()+3000)}),sessionId:"cutex.s1"})));
    expect(el.textContent).toContain("inputLedger.delivery.held.deadline(3)"); act(()=>vi.advanceTimersByTime(5000));
    expect(el.textContent).toContain("inputLedger.delivery.held.deadline(0)"); expect(el.querySelector('[data-state="held"]')).toBeTruthy();
  });
  it("a hostBusy hold reads as one line with its deadline, never as an insert (owner 2026-11-28: 「稍后送达 49 秒后插话」)", () => {
    act(()=>root.render(h(DeliveryStatus,{delivery:delivery("held",1,{reason:"hostBusy",heldUntil:iso(Date.now()+49000)}),sessionId:"cutex.s1"})));
    const line = el.querySelector('[data-testid="delivery-status"]')!;
    expect(line.textContent).toBe("inputLedger.delivery.held.hostBusy· inputLedger.delivery.held.deadline(49)");
    expect(line.textContent).not.toContain("queue.meta.countdown");
    expect(el.querySelector('[data-testid="delivery-countdown"]')!.getAttribute("data-tip")).toBe("inputLedger.delivery.held.deadlineHint");
  });
  it("shows lease elapsed minutes and requires a second click to release stale lease", async () => {
    act(()=>root.render(h(DeliveryStatus,{delivery:delivery("held",1,{reason:"eventLease",lease:{holder:"event",turnId:null,since:iso(Date.now()-180000),runtimeGeneration:1,inputIds:[],reconcile:{state:"stale"}}}),sessionId:"cutex.s1",hostId:"new-host"})));
    expect(el.textContent).toContain("inputLedger.leaseElapsed(3)"); await click("inputLedger.release"); expect(calls.release).not.toHaveBeenCalled();
    await click("inputLedger.releaseAgain"); expect(calls.release).toHaveBeenCalledWith("cutex.s1","new-host");
  });
  it.each(["paused", "stopHold"] as const)("combines %s with agent resume without dropping other row actions or lease recovery", async reason => {
    const held = record("paused-owner", { kind: "owner", state: "waiting", reason, surface: "nextUp", preview: "waiting", actions: ["dismiss"] });
    const resumeBoth = vi.fn();
    const sections = [{ control: "agentPaused" as const, node: h("button", { onClick: resumeBoth }, "agentPause.resumeButton") }];
    seed([held], delivery("held", 1, { reason }));
    panel({ resumeWithAgent: true, sections });
    expect(el.querySelector('[data-testid="delivery-status"]')).toBeNull();
    expect(el.querySelector('[data-effect="resume"]')).toBeNull();
    expect(el.querySelector('[data-effect="dismiss"]')).not.toBeNull();
    await click("agentPause.resumeButton");
    expect(resumeBoth).toHaveBeenCalledOnce();
    expect(calls.resume).not.toHaveBeenCalled();
    seed([held], delivery("held", 2, { reason, lease: { holder: "event", turnId: null, since: iso(T0), runtimeGeneration: 1, inputIds: [], reconcile: { state: "stale" } } }));
    expect(el.textContent).toContain("inputLedger.release");
    expect(el.textContent).not.toContain("paused.resume");
    panel({ sections: [] });
    await click("paused.resume");
    expect(calls.resume).toHaveBeenCalledExactlyOnceWith("cutex.s1", "new-host");
  });
  it.each(["paused","stopHold"] as const)("continues server-held %s through queueResume's store action", async reason => {
    act(()=>root.render(h(DeliveryStatus,{delivery:delivery("held",1,{reason}),sessionId:"cutex.s1",hostId:"new-host"})));
    await click("paused.resume"); expect(calls.resume).toHaveBeenCalledWith("cutex.s1","new-host");
  });
  it("never falls back to a raw ask id and suppresses timers when disconnected", () => {
    act(()=>root.render(h(DeliveryStatus,{delivery:delivery("turn",1,{turn:{kind:"ask",askId:"ask-123",turnId:"t",inputIds:[],startedAt:iso(T0)}}),sessionId:"cutex.s1"})));
    expect(el.innerHTML).not.toContain("ask-123");
    act(()=>root.render(h(DeliveryStatus,{delivery:delivery("turn",1,{turn:{kind:"ask",askId:"ask-123",turnId:"t",inputIds:[],startedAt:iso(T0)}}),sessionId:"cutex.s1",askTitle:"Review parser"})));
    expect(el.textContent).toContain("Review parser");
    act(()=>root.render(h(DeliveryStatus,{delivery:delivery("disconnected",2,{lease:{holder:"event",turnId:null,since:iso(T0),inputIds:[],runtimeGeneration:1,reconcile:{state:"checking"}}}),sessionId:"cutex.s1"})));
    expect(el.querySelector('[data-testid="delivery-lease-elapsed"]')).toBeNull();
  });
  it("uses delivery busy without smoothing idle/offline/disconnected", () => {
    for(const state of ["turn","finishing","starting"] as const) expect(deliveryBusy(delivery(state,1))).toBe(true);
    for(const state of ["idle","offline","disconnected"] as const) expect(deliveryBusy(delivery(state,1))).toBe(false);
    expect(deliveryBusy(delivery("held",1,{reason:"stopHold"}))).toBe(false);
  });
});

describe("ledger reorder addressing", () => {
  const queue = [{ queueId: "queue-id", clientUserMessageId: "owner-id" } as QueueItem];
  const admission = { revision: 1, stale: true, items: [
    { kind: "owner", id: "queue-id", position: 1, state: "waiting", enqueuedAt: iso(T0) },
    { kind: "ask", id: "ask-id", position: 2, state: "waiting", enqueuedAt: iso(T0) },
  ] } as import("@cutex-desktop/protocol").QueueAdmission;
  it("uses admission only to address move targets, even if stale; never supplies row membership", () => {
    expect(ledgerOrderRef(record("owner-id"), queue, admission)).toEqual({ kind: "owner", id: "queue-id" });
    expect(ledgerOrderRef(record("ask-input", { kind: "delegationRequest", askId: "ask-id", state: "inContext" }), queue, admission)).toEqual({ kind: "ask", id: "ask-id" });
    expect(ledgerOrderRef(record("missing"), queue, admission)).toBeUndefined();
    const rows = ledgerQueue(session([record("a", { surface: "nextUp", state: "waiting", reason: "explicitQueue" })]), T0);
    expect(rows.nextUp.map(r => r.inputId)).toEqual(["a"]);
  });
});

describe("host-busy hold as a 接下来 row (owner 2026-12-09: the tray shook the conversation)", () => {
  const turn = { turnId: "t1", kind: "owner" as const, askId: null, startedAt: iso(T0), inputIds: [] };
  const held = (rev: number) => delivery("held", rev, { reason: "hostBusy", heldCount: 1, heldUntil: new Date(Date.now() + 54_000).toISOString(), turn });
  const running = (rev: number) => delivery("turn", rev, { turn });
  const tray = () => el.querySelector<HTMLElement>('[data-testid="queue-tray"]');

  it("is one counted row with the outcome and a tabular countdown, not a free-text line", () => {
    seed([], held(2));
    panel();
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 20));
    const row = el.querySelector<HTMLElement>('[data-testid="next-up-host-busy"]')!;
    expect(row).toBeTruthy();
    expect(row.className).toContain("h-6");
    expect(row.textContent).toContain("inputLedger.delivery.held.hostBusy");
    expect(row.querySelector('[data-testid="delivery-countdown"]')!.className).toContain("tabular-nums");
    expect(row.querySelector('[data-testid="delivery-countdown"]')!.textContent).toBe("inputLedger.delivery.held.deadline(53)");
    expect(row.dataset.tip).toBe("inputLedger.delivery.held.deadlineHint");
    expect(el.querySelector('[data-testid="queue-count"]')?.textContent).toBe("1");
    expect(el.querySelector('[data-testid="delivery-status"]')).toBeNull();
  });

  it("a hold flipping on and off never shows: the tray never comes and goes (owner 2026-12-10)", () => {
    for (let rev = 2; rev < 12; rev += 2) {
      seed([], held(rev));
      panel();
      expect(tray(), "a hold shorter than SETTLE_MS shows nothing").toBeNull();
      act(() => void vi.advanceTimersByTime(800));
      seed([], running(rev + 1));
      panel();
      expect(tray()).toBeNull();
      act(() => void vi.advanceTimersByTime(800));
    }
  });

  it("a hold that stays shows after SETTLE_MS, and the tray goes the moment the hold ends", () => {
    seed([], held(2));
    panel();
    act(() => void vi.advanceTimersByTime(SETTLE_MS - 100));
    expect(tray()).toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(el.querySelector('[data-testid="next-up-host-busy"]')).toBeTruthy();
    seed([], running(3));
    panel();
    expect(tray()).toBeNull();
  });
});

describe("待读留言 read in quickly never moves the conversation (owner 2026-12-10)", () => {
  const tray = () => el.querySelector<HTMLElement>('[data-testid="queue-tray"]');
  const note = (id: string, createdAt: number) => record(id, { kind: "agentMessage", state: "accepted", surface: "pendingNotes", createdAt: iso(createdAt) });
  it("a fresh note shows only after SETTLE_MS; read in before that, the tray never appears", () => {
    seed([note("n1", Date.now())]);
    panel();
    expect(tray()).toBeNull();
    act(() => void vi.advanceTimersByTime(800));
    seed([{ ...note("n1", Date.now() - 800), state: "inContext", surface: "timeline" }]);
    panel();
    act(() => void vi.advanceTimersByTime(SETTLE_MS));
    expect(tray()).toBeNull();
  });
  it("a note that waits shows after SETTLE_MS and goes the moment it is read in", () => {
    seed([note("n2", Date.now())]);
    panel();
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 20));
    expect(el.querySelector('[data-testid="pending-messages"]')).toBeTruthy();
    seed([{ ...note("n2", Date.now()), state: "inContext", surface: "timeline" }]);
    panel();
    expect(tray()).toBeNull();
  });
  it("a note that already waited (opening the conversation) shows at once", () => {
    seed([note("n3", Date.now() - 60_000)]);
    panel();
    expect(el.querySelector('[data-testid="pending-messages"]')).toBeTruthy();
  });
});
