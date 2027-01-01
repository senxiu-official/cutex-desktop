// @vitest-environment jsdom
// Owner 2026-12-05 「二次确认太过分」, the remaining sites. One click, no undo (the step is harmless or the dialog was the
// confirmation): 批量换模型's 应用, 恢复项目, cancelling a not-yet-started backend update. One click with 撤销 where the step
// has no inverse (lib/undoToast deferWithUndo: hidden now, done when the toast goes): 结束跟进 (后台操作, capsule rows,
// the delegation card), removing a downloaded module. Kept: cancelling a Director rotation under way. Behaviour of
// 停止跟踪 / 回合结束后暂停 / 移除登记: delegationUpgradeWorkspace / delegationUpgradeRunControls / confirmByRisk tests.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSummary } from "../src/shared/ipc";
import type { PackRow } from "../src/renderer/src/modules/packs";

const fx = vi.hoisted(() => ({
  deferred: [] as { text: string; commit: () => unknown; cancelled?: () => void }[],
  runEndFollowUp: vi.fn(async () => {}),
  byKey: {} as Record<string, unknown>,
  remove: vi.fn(async () => undefined),
  menu: [] as unknown[],
  packs: { view: null as unknown, active: {}, decisions: {}, bundled: null },
}));
const t = (key: string) => key;
vi.mock("../src/renderer/src/lib/undoToast", () => ({
  offerUndo: vi.fn(),
  deferWithUndo: (text: string, commit: () => unknown, cancelled?: () => void) => fx.deferred.push({ text, commit, cancelled }),
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({ ...(await importOriginal<object>()), useI18n: () => ({ locale: "en", t }) }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (value: unknown) => unknown) => select({ features: new Set(), activity: {}, sessions: {}, hosts: null, openSettings: vi.fn() }), { getState: () => ({ select: vi.fn(), notify: vi.fn() }) }),
  featuresOf: (s: { features: ReadonlySet<string> }) => s.features,
  // lib/delegationTextSource asks whether a delegation's two agents are the host's (none here: its texts stay inert).
  sidebarOf: () => null,
  agentHost: () => "local",
}));
vi.mock("../src/renderer/src/lib/delegationsView", () => ({
  useDelegationContext: () => () => ({}),
  useAgentNames: () => (id: string) => id,
  useCardDelegation: () => ({ d: null, live: true }),
  useResolvedAskId: (id: string) => id,
  useAgentProfile: () => null,
  useOwnerSteered: () => false,
}));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({
  hasDelegationViews: () => true,
  loadDelegationDetail: vi.fn(async () => null),
  delegationApi: () => ({}),
  useDelegations: Object.assign((select: (s: unknown) => unknown) => select({ progress: {}, questions: {}, details: {} }), { getState: () => ({ byKey: fx.byKey }) }),
}));
vi.mock("../src/renderer/src/lib/p2Access", () => ({ useP2Access: () => ({ files: true, attachments: true, delegations: true, owner: true }) }));
vi.mock("../src/renderer/src/lib/delegationMenu", () => ({ delegationMenu: vi.fn(() => []), runDelegationCommand: vi.fn(), canEndDelegationFollowUp: () => true, endFollowUpShown: () => true, runEndFollowUp: fx.runEndFollowUp }));
vi.mock("../src/renderer/src/lib/focusRequest", () => ({ focusDelegation: vi.fn(), focusTurn: vi.fn() }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ useModelName: () => (id: string) => id, rawIdTitle: () => "" }));
vi.mock("../src/renderer/src/components/Markdown", () => ({ Markdown: () => null }));
vi.mock("../src/renderer/src/components/Parties", () => ({ Who: () => null }));
vi.mock("../src/renderer/src/components/PeerParty", () => ({ PeerParty: () => null }));
vi.mock("../src/renderer/src/components/DelegationComposer", () => ({ OwnerSteeredBadge: () => null }));
vi.mock("../src/renderer/src/components/DelegationPeer", () => ({ DelegationPeerSection: () => null }));
vi.mock("../src/renderer/src/components/DelegationReview", () => ({ DelegationReviewActions: () => null }));
vi.mock("../src/renderer/src/modules/packs", () => ({ applyPackView: vi.fn(), packRuntime: () => fx.packs, usePackRuntime: () => fx.packs }));
vi.mock("../src/renderer/src/lib/contextMenu", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  confirmDialog: vi.fn(async () => true),
  openMenuFrom: (_el: unknown, menu: unknown[]) => {
    fx.menu = menu;
  },
}));
vi.mock("../src/renderer/src/bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/renderer/src/bridge")>();
  return { ...actual, bridge: { ...actual.bridge, modulePacks: { remove: fx.remove, install: vi.fn() } } };
});

const { LocalEndFollowUp } = await import("../src/renderer/src/components/LocalEndFollowUp");
const { BackgroundOperations } = await import("../src/renderer/src/components/BackgroundOperations");
const { beginOperation, operationItem, updateOperationItem, useBackgroundOperations } = await import("../src/renderer/src/lib/backgroundOperations");
const { DelegationDetailBody } = await import("../src/renderer/src/components/DelegationCard");
const { PackActions, PackBelow } = await import("../src/renderer/src/modules/shell/ModulePacks");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = join(__dirname, "../src/renderer/src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");
const ARMED = /useArmed|ArmedButton|ArmedRemove|ARMED_COUNTDOWN/;

let root: Root;
let host: HTMLDivElement;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const byTestId = (id: string, within: ParentNode = host) => within.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
const commit = (i = fx.deferred.length - 1) => act(async () => { await fx.deferred[i]!.commit(); });
const cancel = (i = fx.deferred.length - 1) => act(() => fx.deferred[i]!.cancelled?.());

beforeEach(() => {
  fx.deferred = [];
  fx.byKey = {};
  fx.menu = [];
  fx.runEndFollowUp.mockClear();
  fx.remove.mockClear();
  useBackgroundOperations.setState({ operations: [] });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("one click, no undo", () => {
  it("批量换模型 应用: a plain button (the dialog's ticked preview is the confirmation)", () => {
    const s = source("components/BatchModelDialog.tsx");
    expect(s).not.toMatch(ARMED);
    expect(s).toMatch(/data-testid="batch-model-apply"\s+onClick=\{\(\) => void applyBatch\(ticked\)\}/);
  });
  it("恢复项目: a plain button (behaviour: projectPause.test)", () => {
    const s = source("components/ProjectPauseParts.tsx");
    expect(s).not.toMatch(ARMED);
    expect(s).toContain("void resumeProject(hostId, projectId, name)");
  });
  it("取消更新: no dialog (only offered while nothing has changed yet)", () => {
    const s = source("modules/backend-upgrade/RunView.tsx");
    expect(s).not.toMatch(/confirmDialog|cancelConfirm/);
    expect(s).toContain("<Button disabled={action.busy} onClick={() => void cancel()}>");
  });
  it("kept: 取消轮换 still asks (the rotation is under way; starting again asks the Director again)", () => {
    expect(source("modules/projects/DirectorRotationDialog.tsx")).toContain('confirmDialog(t("projects.rotation.cancelConfirm")');
  });
});

describe("结束跟进 on a capsule row (LocalEndFollowUp)", () => {
  it("one click hides the button; the mark is written when the toast goes; 撤销 writes nothing", async () => {
    const onEnd = vi.fn();
    act(() => root.render(h(LocalEndFollowUp, { onEnd, words: { label: "subagents.stopTracking", tip: "subagents.stopTrackingTip", done: "subagents.stoppedTracking" } })));
    const button = () => host.querySelector<HTMLButtonElement>("[data-end-follow-up]");
    // Local words, not the host-side 结束跟进 (bugs §20).
    expect(button()!.textContent).toBe("subagents.stopTracking");
    expect(button()!.dataset.tip).toBe("subagents.stopTrackingTip");
    act(() => button()!.click());
    expect(button()).toBeNull();
    expect(onEnd).not.toHaveBeenCalled();
    expect(fx.deferred.map((d) => d.text)).toEqual(["subagents.stoppedTracking"]);
    cancel();
    expect(button()).not.toBeNull();
    expect(onEnd).not.toHaveBeenCalled();
    act(() => button()!.click());
    await commit();
    expect(onEnd).toHaveBeenCalledOnce();
  });
});

describe("结束跟进 in 后台操作", () => {
  const open = () => {
    let id = "";
    act(() => {
      id = beginOperation("local", "operations.kind.start", [{ key: "a", name: "Alpha" }]);
      root.render(h(BackgroundOperations));
    });
    act(() => host.querySelector<HTMLButtonElement>("[data-tray-operations]")!.click());
    return { operationId: id, key: "a" };
  };
  const stop = () => byTestId("operation-stop-waiting", document);

  it("one click: the button goes, the item stops waiting only when the toast goes", async () => {
    const target = open();
    act(() => stop()!.click());
    expect(stop()).toBeNull();
    expect(operationItem(target)?.state).not.toBe("trackingStopped");
    await commit();
    expect(operationItem(target)?.state).toBe("trackingStopped");
  });

  it("撤销 brings the button back and changes nothing", () => {
    const target = open();
    const before = operationItem(target)?.state;
    act(() => stop()!.click());
    cancel();
    expect(stop()).not.toBeNull();
    expect(operationItem(target)?.state).toBe(before);
  });

  it("an item that settled while the toast was up keeps its real result", async () => {
    const target = open();
    act(() => stop()!.click());
    act(() => updateOperationItem(target, { state: "done" }));
    await commit();
    expect(operationItem(target)?.state).toBe("done");
  });
});

describe("结束跟进 on the delegation card", () => {
  const stopping = (over: Partial<AskSummary> = {}): AskSummary =>
    ({
      askId: "ask-1", title: "x", requester: { kind: "agent", cutexSessionId: "director" }, target: "worker", targetName: "Worker",
      execution: "running", review: null, closed: null, attempts: 1, revision: 4,
      attempt: { n: 1, state: "running", turnId: "t1", startedAt: "2026-10-28T00:00:00Z", stopRequested: true },
      createdAt: "2026-10-28T00:00:00Z", updatedAt: "2026-10-28T00:00:00Z", ...over,
    }) as AskSummary;
  const render = (d: AskSummary) => act(() => root.render(h(DelegationDetailBody, { d, brief: null, here: null, host: "local", layout: "side" })));
  const end = () => byTestId("delegation-end-follow-up");

  it("one click hides it; sent for the record as it is when the toast goes", async () => {
    const d = stopping();
    render(d);
    await flush();
    act(() => end()!.click());
    expect(end()).toBeNull();
    expect(fx.runEndFollowUp).not.toHaveBeenCalled();
    expect(fx.deferred.map((x) => x.text)).toEqual(["undoToast.endedFollowUp"]);
    await commit();
    expect(fx.runEndFollowUp).toHaveBeenCalledWith("local", d, t);
    // Still hidden until the record changes.
    render(d);
    expect(end()).toBeNull();
  });

  it("settled meanwhile (closed): nothing is sent", async () => {
    render(stopping());
    await flush();
    act(() => end()!.click());
    fx.byKey[JSON.stringify(["local", "ask-1"])] = stopping({ closed: { reason: "accepted" } as unknown as AskSummary["closed"], revision: 5 });
    await commit();
    expect(fx.runEndFollowUp).not.toHaveBeenCalled();
  });

  it("撤销 shows it again and sends nothing", async () => {
    render(stopping());
    await flush();
    act(() => end()!.click());
    cancel();
    expect(end()).not.toBeNull();
    expect(fx.runEndFollowUp).not.toHaveBeenCalled();
  });
});

describe("移除 a downloaded module (PackActions)", () => {
  const installed = { id: "pet", version: "1.0.0", local: false };
  const row = (over: Partial<PackRow> = {}): PackRow =>
    ({ id: "pet", bundled: false, bundledVersion: null, installed, activeVersion: "1.0.0", decision: null, broken: null, offer: null, others: [], operation: null, error: null, available: [], ...over }) as unknown as PackRow;
  const view = (rows: PackRow) => h("div", null, h(PackActions, { row: rows, name: "Pet" }), h(PackBelow, { row: rows }));
  const removeEntry = () => (fx.menu as { label?: string; onSelect(): void }[]).find((e) => e && e.label === "modules.pack.remove")!;
  const openMenu = () => act(() => host.querySelector<HTMLButtonElement>('[aria-label="modules.pack.otherVersions"]')!.click());

  beforeEach(() => {
    fx.packs = { view: { installed: [installed], broken: [], operation: null }, active: {}, decisions: {}, bundled: null };
  });

  it("one click, no dialog: the row says 正在移除… and offers nothing; removed when the toast goes", async () => {
    act(() => root.render(view(row())));
    openMenu();
    await act(async () => removeEntry().onSelect());
    expect(fx.remove).not.toHaveBeenCalled();
    expect(fx.deferred.map((d) => d.text)).toEqual(["undoToast.removed"]);
    expect(host.textContent).toContain("modules.pack.removing");
    expect(host.querySelector('[aria-label="modules.pack.otherVersions"]')).toBeNull();
    await commit();
    expect(fx.remove).toHaveBeenCalledWith({ id: "pet" });
  });

  it("撤销 removes nothing and shows the actions again", async () => {
    act(() => root.render(view(row())));
    openMenu();
    await act(async () => removeEntry().onSelect());
    cancel();
    expect(host.textContent).not.toContain("modules.pack.removing");
    expect(host.querySelector('[aria-label="modules.pack.otherVersions"]')).not.toBeNull();
    expect(fx.remove).not.toHaveBeenCalled();
  });

  it("no longer installed when the toast goes: nothing to remove", async () => {
    act(() => root.render(view(row())));
    openMenu();
    await act(async () => removeEntry().onSelect());
    fx.packs = { ...fx.packs, view: { installed: [], broken: [], operation: null } };
    await commit();
    expect(fx.remove).not.toHaveBeenCalled();
  });

  it("a bundled module's pack is removed at once, as before", async () => {
    act(() => root.render(view(row({ bundled: true }))));
    openMenu();
    await act(async () => removeEntry().onSelect());
    expect(fx.deferred).toEqual([]);
    expect(fx.remove).toHaveBeenCalledWith({ id: "pet" });
  });
});
