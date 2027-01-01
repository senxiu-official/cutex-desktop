// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSummary } from "../src/shared/ipc";
import type { InputRecord, QueueItem } from "@cutex-desktop/protocol";
import { record, delivery, T0, iso } from "../src/renderer/src/lib/inputLedger/testkit";
import { emptyInputLedgerSession } from "../src/renderer/src/lib/inputLedger/alignment";
const calls = vi.hoisted(() => ({ zoom: vi.fn(), retry: vi.fn(), dismiss: vi.fn(), release: vi.fn(), resume: vi.fn(), notify: vi.fn(), log: vi.fn(), open: vi.fn(), sidebar: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { shell: { logError: calls.log } }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => vars?.n === undefined ? key : key + "(" + vars.n + ")" }) }));
vi.mock("../src/renderer/src/lib/delegationOpen", () => ({ openDelegationDetail: calls.open }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ contextMenu: () => () => {}, openMenuFrom: vi.fn(), openMenuAt: vi.fn() }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: ({ name, seed, size, agent }: { name: string; seed: string; size: number; agent: unknown }) => h("span", { "data-agent-avatar": seed, "data-size": size, "data-agent": !!agent }, name) }));
const LEDGER_ON = new Set(["input-ledger-v1"]); const LEDGER_OFF = new Set<string>();
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  const useApp = create(() => ({ inputs: {}, ledgerOutbox: {}, sessions: {}, byHost: {}, selectedId: null, hosts: { active: "old-focus" },
    retryInput: calls.retry, dismissInput: calls.dismiss, releaseInputLease: calls.release, resumePaused: calls.resume, notify: calls.notify, hydrateQueue: () => {} }));
  return { useApp, agentState: (map: Record<string, unknown>, host: string, session: string) => map?.[host+"\n"+session],
    featuresOf: (_s: unknown, host: string) => host === "new-host" ? LEDGER_ON : LEDGER_OFF,
    selectedFeatures: () => new Set(), agentHost: () => "old-focus", sidebarOf: (s: unknown, host: string) => calls.sidebar(s, host) ?? null, viewOf: (s: { sessions?: Record<string, unknown> }, host: string, session: string) => s.sessions?.[host + "\n" + session],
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
import { useAgentMessages } from "../src/renderer/src/lib/agentMessageStore";
import { installTips, TIP_DELAY } from "../src/renderer/src/lib/tips";
import { createShortPaneStore, ShortPaneContext } from "../src/renderer/src/lib/shortPane";
import { ROW_TIP_MAX } from "../src/renderer/src/lib/queueRowTime";
import { SETTLE_MS } from "../src/renderer/src/lib/steadyTray";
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
  resetQueueViewCache(); localStorage.clear(); useApp.setState({ inputs: {}, ledgerOutbox: {} }); useAgentMessages.getState().reset();
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); vi.useRealTimers(); });
// cutex r359 idle-priority-stall in the ledger 接下来 tray: the folded header marks a stalled ride-along that still goes
// first, its click opens the tray at that row (never on its own); the stalled row reads 排队中, not 本回合后发送.
const stall = (bypassed = false) => ({ id: "ctask-1", deliveryKind: "bus", enqueuedAt: iso(T0), deliveryStall: { stage: "admissionStale", since: iso(T0), bypassed } });
const admission = (nextStep: unknown[]) => act(() => useApp.setState({ sessions: { [key]: { admission: { revision: 1, items: [], nextStep } } } } as never));
const stuckRow = () => record("ctask-1", { kind: "systemNotice", surface: "nextUp", state: "waiting", reason: "afterTurn", actions: ["dismiss", "hold"] });
describe("idle delivery stall in the tray", () => {
  it("folded: 「N 条投递卡住」, and its click opens the tray at the stuck row", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push((this as HTMLElement).dataset.inputId ?? ""); };
    seed([stuckRow()]);
    admission([stall()]);
    panel();
    expect(el.querySelector('[data-testid="queue-stall-badge"]')).toBeNull();
    await act(async () => el.querySelector<HTMLButtonElement>('[data-testid="queue-collapse"]')!.click());
    const badge = el.querySelector<HTMLButtonElement>('[data-testid="queue-stall-badge"]')!;
    expect(badge.textContent).toBe("queue.stall.header(1)");
    await act(async () => badge.click());
    await act(async () => { vi.advanceTimersByTime(50); });
    expect(el.querySelector('[data-testid="queue-tray"]')!.getAttribute("data-collapsed")).toBeNull();
    expect(el.querySelector('[data-testid="queue-stall-badge"]')).toBeNull();
    expect(scrolled).toContain("ctask-1");
  });

  it("a bypassed stall puts nothing on the folded header", async () => {
    seed([stuckRow()]);
    admission([stall(true)]);
    panel();
    await act(async () => el.querySelector<HTMLButtonElement>('[data-testid="queue-collapse"]')!.click());
    expect(el.querySelector('[data-testid="queue-stall-badge"]')).toBeNull();
  });

  it("the stalled row reads 排队中, not 本回合后发送", () => {
    seed([stuckRow()]);
    admission([]);
    panel();
    expect(el.textContent).toContain("nextUp.state.afterWork");
    admission([stall()]);
    expect(el.textContent).toContain("nextUp.state.queued");
    expect(el.textContent).not.toContain("nextUp.state.afterWork");
  });
});
