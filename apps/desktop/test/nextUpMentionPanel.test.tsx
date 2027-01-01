// @vitest-environment jsdom
// 「接下来」 mentions in the real panel (review of 5a0d1d51c, item 5 and its jsdom ask): with the agent's sessionId, the
// three kinds of row that carry text — the owner's queued message, an agent's pending note, the owner's sending
// message — show an agent mention as its chip; a project chip opens the project once and never the row's whole text
// (click or key); a code block at the start does not swallow a later mention; a bare attachment in brackets next to a
// mention reads as its word. The older host's queue (no input ledger) shows the chips too.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InputRecord, QueueItem } from "@cutex-desktop/protocol";
import { agentMentionMarkdown } from "@cutex-desktop/cutex-client/mentions";
import { record, delivery, T0, iso } from "../src/renderer/src/lib/inputLedger/testkit";
import { emptyInputLedgerSession } from "../src/renderer/src/lib/inputLedger/alignment";

const MIKA = "cutex.12345678-1234-7234-8234-000000000001";
// One index for every read (a selector returning a new Map would never settle).
const calls = vi.hoisted(() => ({ openProject: vi.fn(), openAgent: vi.fn(), index: new Map([["cutex.12345678-1234-7234-8234-000000000001", { hostId: "new-host", session: { displayName: "Mika", formalAgentName: "Mika", runtime: { status: "online" }, avatar: null } }]]) }));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: vi.fn() }, apiFor: () => ({}), bridge: { on: () => () => {}, shell: { logError: vi.fn() } }, onEvent: () => () => {}, cleanIpcMessage: (value: string) => value }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ contextMenu: () => () => {}, openMenuFrom: vi.fn(), openMenuAt: vi.fn() }));
vi.mock("../src/renderer/src/lib/sidebarProjectView", () => ({ openProjectViewPane: calls.openProject, useProjectViewAvailable: () => true }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: ({ seed }: { seed: string }) => h("span", { "data-avatar": seed, "aria-hidden": true }) }));
vi.mock("../src/renderer/src/lib/agentLook", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  agentIndex: () => calls.index,
}));
const LEDGER_ON = new Set(["input-ledger-v1"]);
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  const useApp = create(() => ({ inputs: {}, ledgerOutbox: {}, sessions: {}, byHost: {}, sidebar: null, selectedId: null, hosts: { active: "old-focus", hosts: [] },
    openAgent: calls.openAgent, retryInput: vi.fn(), dismissInput: vi.fn(), releaseInputLease: vi.fn(), resumePaused: vi.fn(), notify: vi.fn(), hydrateQueue: () => {} }));
  return { useApp, agentState: (map: Record<string, unknown>, host: string, session: string) => map?.[host + "\n" + session],
    featuresOf: (_s: unknown, host: string) => (host === "new-host" ? LEDGER_ON : new Set<string>()),
    selectedFeatures: () => new Set(), agentHost: () => "old-focus", sidebarOf: () => null, viewOf: () => null,
    queueItemText: (item: QueueItem) => (item.input as { text?: string }[]).map((p) => p.text ?? "").join("") };
});
vi.mock("../src/renderer/src/components/ImageThumbs", async (importOriginal) => ({ ...(await importOriginal<object>()), ImageThumb: () => h("button", { type: "button" }, "img") }));
vi.mock("../src/renderer/src/lib/legacyDelivery/consumedBusReceipts", () => ({ useUnsettledBusReceipts: () => [] }));
const { QueuePanel } = await import("../src/renderer/src/components/QueuePanel");
const { useApp } = await import("../src/renderer/src/store");
const { resetQueueViewCache } = await import("../src/renderer/src/lib/queueView");
const { agentMessagesOn } = await import("../src/renderer/src/lib/agentMessageStore");
const { useDelegations } = await import("../src/renderer/src/lib/delegationStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const key = "new-host\ncutex.s1";
const noop = () => {};
const mika = agentMentionMarkdown("Mika", MIKA);
const project = '[project: "desktop", name: "cutex-desktop", director: "Eva"]';
const ref = "cutex:attachment/0bdb794d-7582-4b7a-ad0b-cab077148829";
const fence = "```";
const queued = (id: string, text: string): QueueItem => ({ queueId: `q-${id}`, clientUserMessageId: id, input: [{ type: "text", text }], origin: { kind: "other", clientId: "desktop" }, position: 0, revision: 7, state: "queued", createdAt: iso(T0), updatedAt: iso(T0) } as QueueItem);
const owner = (id: string, position: number) => record(id, { kind: "owner", surface: "nextUp", state: "waiting", reason: "explicitQueue", actions: ["cancel", "edit"], order: { admissionKey: id, position } });
const seed = (records: InputRecord[]) => act(() => useApp.setState({ inputs: { [key]: { ...emptyInputLedgerSession(), delivery: delivery("turn", 1), records: new Map(records.map((r) => [r.inputId, r])) } } } as never));
const props = (overrides: Record<string, unknown> = {}) => ({ sessionId: "cutex.s1", hostId: "new-host", steers: [], outbox: { onRetry: noop, onEdit: noop, onDiscard: noop }, onInterruptSendSteers: noop, onDismissSteer: noop, paused: { steers: [], items: [], count: 0 }, onResumePaused: noop, onRestorePaused: noop, onClearPaused: noop, items: [], canEdit: true, onEdit: noop, onDelete: noop, ...overrides });

let root: ReturnType<typeof createRoot>, el: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(T0 + 86400000);
  calls.openProject.mockReset(); calls.openAgent.mockReset();
  useDelegations.setState({ byKey: {} });
  resetQueueViewCache(); localStorage.clear(); useApp.setState({ inputs: {}, ledgerOutbox: {} } as never); agentMessagesOn("new-host").getState().reset();
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); vi.useRealTimers(); });
const rowOf = (id: string) => el.querySelector<HTMLElement>(`[data-input-id="${id}"]`)!;
const chips = (node: Element) => node.querySelectorAll("[data-agent-mention]").length;

describe("接下来 mentions in the panel", () => {
  it("the queued message, the pending note and the sending message each show the agent chip", () => {
    seed([owner("own", 1), record("note", { surface: "pendingNotes", kind: "agentMessage", state: "waiting", reason: "passive" })]);
    agentMessagesOn("new-host").setState({ byId: { note: { messageId: "note", body: `请 ${mika} 复查`, state: "delivered", to: "cutex.s1" } as never } });
    act(() => useApp.setState({ ledgerOutbox: { [key]: [{ inputId: "out", hostId: "new-host", sessionId: "cutex.s1", text: `交给 ${mika}`, extra: [], strategy: "queue", phase: "sending", createdAt: iso(T0) }] } } as never));
    act(() => root.render(h(QueuePanel, props({ items: [queued("own", `${mika} 看一下`)] }) as never)));
    for (const id of ["own", "note", "out"]) expect(chips(rowOf(id)), id).toBe(1);
    expect(el.querySelector("button button, [role=button] button [role=button]")).toBeNull();
  });

  it("a project chip opens the project once, by click or key, and never the row's whole text", async () => {
    seed([owner("own", 1)]);
    act(() => root.render(h(QueuePanel, props({ items: [queued("own", `看 ${project} 的进度`)] }) as never)));
    const row = rowOf("own");
    const trigger = row.querySelector<HTMLElement>("[data-testid=row-text]")!;
    const chip = row.querySelector<HTMLButtonElement>("[data-project-mention-chip]")!;
    expect(trigger.contains(chip)).toBe(true);
    await act(async () => chip.click());
    expect(calls.openProject).toHaveBeenCalledTimes(1);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await act(async () => chip.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector("[data-row-full-text]")).toBeNull();
    await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("a code block at the start keeps a later mention; a bracketed attachment next to a mention reads as its word", () => {
    seed([owner("code", 1), owner("att", 2)]);
    act(() => root.render(h(QueuePanel, props({ items: [queued("code", `${fence}\n例：${mika}\n${fence}\n请 ${mika} 看一下`), queued("att", `${mika} 截图(${ref}) <${ref}>`)] }) as never)));
    expect(chips(rowOf("code"))).toBe(1);
    expect(rowOf("code").textContent).toMatch(/请 @Mika 看一下/);
    expect(chips(rowOf("att"))).toBe(1);
    expect(rowOf("att").textContent).not.toContain("0bdb794d");
  });

  it("an older host's queue (no input ledger) shows the chips too", () => {
    act(() => root.render(h(QueuePanel, props({ hostId: "old-host", items: [queued("legacy", `请 ${mika} 看一下`)] }) as never)));
    const row = el.querySelector<HTMLElement>("[data-testid=queue-item]")!;
    expect(row).not.toBeNull();
    expect(chips(row)).toBe(1);
  });
});
