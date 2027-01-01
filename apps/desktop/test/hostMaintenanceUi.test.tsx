// @vitest-environment jsdom
// 维护升级 card on Settings → 后端更新 (modules/host-maintenance, owner 2026-12-10): the step and agent rows from the
// snapshot, 继续等 / 取消升级 sent at once (no confirmation), 中断当前回合 after one confirmation on the exact turn, a
// disabled action with its reason, unknown codes kept, the last snapshot kept while the host is unreachable, starting on
// a plan, per-agent permissions, and nothing at all on a host without the route.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  api: {
    hostMaintenance: vi.fn(async (): Promise<unknown> => null),
    hostMaintenanceStart: vi.fn(async (_r: unknown) => ({ ok: true, value: { requestId: "r", operationId: "op", revision: 1, phase: "preparing" } })),
    hostMaintenanceCommand: vi.fn(async (_id: string, _c: unknown): Promise<unknown> => ({ ok: true, value: { requestId: "r", operationId: "op", revision: 1, phase: "draining" } })),
    hostMaintenanceGrant: vi.fn(async (_id: string, _c: unknown) => ({ ok: true, value: { hostId: "local", sessionId: "x", revision: 1, permissions: [] } })),
  },
  confirm: vi.fn(async (_m: string, _d?: boolean, _l?: unknown) => true),
  agents: [{ cutexSessionId: "cutex.a", displayName: "Alpha" }, { cutexSessionId: "cutex.b", displayName: "Beta" }, { cutexSessionId: "cutex.c", displayName: "Ceta" }],
}));

vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: () => fx.api } }));
vi.mock("../src/renderer/src/bridge", () => ({ api: fx.api, apiFor: () => fx.api, bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign(() => null, { getState: () => ({ openSettings: vi.fn() }), subscribe: () => () => {} }) }));
// Agents by their own avatar (docs/ui/identity.md): the icon and Who record which session and host they were given.
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
vi.mock("../src/renderer/src/components/Parties", () => ({ Who: ({ id, name, hostId }: { id: string; name: string; hostId?: string }) => h("span", { "data-who": id, "data-who-host": hostId }, name) }));
vi.mock("../src/renderer/src/lib/settingsHost", () => ({ useSettingsHost: () => "local", setSettingsHost: vi.fn() }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => ({ sidebar: { active: fx.agents } }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: fx.confirm }));
vi.mock("../src/renderer/src/lib/settingsSearchView", () => ({ requestSettingsReveal: vi.fn() }));
vi.mock("../src/renderer/src/lib/notifyEvents", () => ({ emitNotify: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${Object.values(v).join("|")}` : key), locale: "en" }),
  translate: (key: string) => key,
}));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ children, title, id, tools }: { children?: React.ReactNode; title?: string; id?: string; tools?: { name: string }[] }) => h("section", { "data-section": title, id, "data-tools": tools?.map((x) => x.name).join(",") }, children),
  Notice: ({ children }: { children?: React.ReactNode }) => h("p", { "data-notice": "" }, children),
  EmptyState: ({ children }: { children?: React.ReactNode }) => h("p", { "data-empty": "" }, children),
  Loading: () => h("p", { "data-loading": "" }),
  InfoTip: ({ children }: { children?: React.ReactNode }) => h("span", { "data-info": "" }, children),
  SettingsGroup: ({ children }: { children?: React.ReactNode }) => children,
  // The long-list parts (ListPreview, ListSubPage, ListPager).
  SubPageRow: ({ title, onOpen }: { title: string; onOpen(): void }) => h("button", { type: "button", "data-settings-subpage": "", onClick: onOpen }, title),
  Card: ({ children }: { children?: React.ReactNode }) => h("div", null, children),
  Segmented: () => null,
  Select: () => null,
  TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { MaintenanceSection } = await import("../src/renderer/src/modules/host-maintenance/MaintenanceSection");
const { MaintenanceTrayButton } = await import("../src/renderer/src/modules/host-maintenance/MaintenanceTray");
const { useMaintenanceStore, loadMaintenance } = await import("../src/renderer/src/modules/host-maintenance/store");
const { readHostMaintenance } = await import("../src/shared/hostMaintenance");

const SHA = "17bd1a9e5c0f3d2b8a4e6f71c9d0b2a3e4f5a6b7";
const plans = [{ planId: "p1", fromVersion: "r327", toVersion: "r328", fromBackend: SHA, toBackend: SHA, mode: "backendOnly" }];
const op = (phase: string, extra: Record<string, unknown> = {}) => ({
  operationId: "op-1",
  revision: 9,
  phase,
  fromVersion: "r327",
  toVersion: "r328",
  mode: "backendOnly",
  actor: { kind: "owner" },
  startedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  deadline: new Date(Date.now() + 5 * 60_000).toISOString(),
  rollbackState: "none",
  allowedActions: [{ action: "extendWait", enabled: true }, { action: "cancel", enabled: true }],
  sessions: [
    { sessionId: "cutex.a", name: "Alpha", runtime: "kimi", generation: 2, turnId: "t-1", status: "waitingForTurn", blockingReason: "turn_end_only", allowedActions: [{ action: "interruptAgent", enabled: true, target: { sessionId: "cutex.a", generation: 2, turnId: "t-1" } }], delivery: { released: 0, pending: 2 } },
    { sessionId: "cutex.b", name: "Beta", runtime: "claude", status: "waitingForTurn", blockingReason: "brand_new_reason", allowedActions: [{ action: "interruptAgent", enabled: false, reasonCode: "permission_required" }], delivery: { released: 0, pending: 0 } },
    { sessionId: "cutex.c", name: "Ceta", status: "held", delivery: { released: 3, pending: 0, expired: 1 } },
  ],
  blockers: [],
  ...extra,
});

let root: Root;
let el: HTMLDivElement;

async function show(snapshot: unknown, node = h(MaintenanceSection)) {
  fx.api.hostMaintenance.mockImplementation(async () => (snapshot === null ? null : readHostMaintenance(snapshot)));
  await act(async () => void (await loadMaintenance("local")));
  await act(async () => root.render(node));
}
const q = <T extends HTMLElement = HTMLElement>(sel: string) => el.querySelector<T>(sel);
const click = async (sel: string) => {
  const node = q(sel);
  if (!node) throw new Error(`missing ${sel}`);
  await act(async () => node.click());
};

it("shows publication failures after release without counting them as handed off", async () => {
  await show({ revision: 10, plans, operation: op("releasedUnverified", {
    allowedActions: [],
    daemonRuntimeRecovery: { online: 1, intentChanged: 1, unavailable: 2 },
    sessions: [{ sessionId: "cutex.a", delivery: { ordinaryPending: 3, publicationFailed: 2 } }],
  }), grants: [] });
  expect(q("[data-host-maintenance-phase]")?.textContent).toContain("host-maintenance.phase.releasedUnverified");
  expect(q("[data-host-maintenance-totals]")?.textContent).toContain("host-maintenance.totalsOrdinaryPending:3");
  expect(q("[data-host-maintenance-totals]")?.textContent).toContain("host-maintenance.totalsPublicationFailed:2");
  expect(q("[data-host-maintenance-totals]")?.textContent).not.toContain("host-maintenance.totalsTransferred");
  expect(el.textContent).toContain("host-maintenance.takeover.runtimeRecovery:1|1|2");
  expect(q('[data-host-maintenance-emergency="forceRelease"]')).toBeNull();
});

beforeEach(() => {
  useMaintenanceStore.setState({ byHost: {} });
  for (const f of Object.values(fx.api)) f.mockClear();
  fx.confirm.mockClear();
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
});

describe("the operation card", () => {
  it("explains members kept offline during rollback and preserves unfamiliar reason codes", async () => {
    const showReason = (reason: string) => show({ plans, grants: [], operation: op("releasedUnverified", {
      daemonRuntimeRecovery: { online: 0, intentChanged: 0, unavailable: 2, reason },
    }) });
    await showReason("rollbackSourceRequired");
    expect(q("[data-host-maintenance-recovery-reason]")?.textContent).toBe("host-maintenance.takeover.rollbackSourceRequired:2");
    await showReason("futureRecoveryReason");
    expect(q("[data-host-maintenance-recovery-reason]")?.textContent).toContain("futureRecoveryReason");
  });

  it("identifies the kit launcher on timeout when the backend has a verified PID", async () => {
    await show({ plans, grants: [], operation: op("verifying", { ownerReleaseWaitTimedOut: true, kitLauncherPid: 4182 }) });
    expect(q('[role="status"]')?.textContent).toBe("host-maintenance.ownerReleaseWaitTimedOutWithPid:4182");
    await show({ plans, grants: [], operation: op("verifying", { ownerReleaseWaitTimedOut: true, kitLauncherPid: 0 }) });
    expect(q('[role="status"]')?.textContent).toBe("host-maintenance.ownerReleaseWaitTimedOut");
  });

  it("lets the owner keep the running build during verification without an abort deadline", async () => {
    await show({ health: "unavailable", plans, grants: [], operation: op("verifying", { abortDeadline: null }) });
    expect(el.textContent).not.toContain("host-maintenance.abortDeadline");
    await click('[data-host-maintenance-emergency="forceRelease"]');
    expect(fx.api.hostMaintenanceCommand).toHaveBeenCalledWith("op-1", expect.objectContaining({ action: "forceRelease" }));
  });

  it("shows the step, from → to, who started it and each agent's reason (unknown ones with their code)", async () => {
    await show({ revision: 9, plans, operation: op("draining"), grants: [] });
    expect(q("[data-host-maintenance-phase]")?.textContent).toBe("host-maintenance.phase.draining");
    expect(q('[data-host-maintenance-steps] [data-step="draining"]')?.dataset.state).toBe("current");
    expect(q('[data-host-maintenance-steps] [data-step="preparing"]')?.dataset.state).toBe("done");
    expect(el.textContent).toContain("host-maintenance.fromTo:r327|r328");
    expect(el.textContent).toContain("host-maintenance.actor.owner");
    expect(q('[data-host-maintenance-session="cutex.a"]')?.textContent).toContain("host-maintenance.blocking.turn_end_only");
    expect(q('[data-host-maintenance-session="cutex.a"]')?.textContent).toContain("host-maintenance.turnEndInfo");
    expect(q('[data-host-maintenance-session="cutex.b"]')?.textContent).toContain("brand_new_reason");
    expect(q("[data-host-maintenance-totals]")?.textContent).toContain("host-maintenance.totals:3|2|3|2");
    // No start form while one runs.
    expect(q("[data-host-maintenance-start]")).toBeNull();
  });

  it("extends and cancels at once (no confirmation), on the snapshot's revision", async () => {
    await show({ revision: 9, plans, operation: op("draining"), grants: [] });
    await click("[data-host-maintenance-extend]");
    expect(fx.confirm).not.toHaveBeenCalled();
    const [id, extend] = fx.api.hostMaintenanceCommand.mock.calls[0]!;
    expect(id).toBe("op-1");
    expect(extend).toMatchObject({ action: "extendWait", expectedRevision: 9 });
    expect(Date.parse((extend as { deadline: string }).deadline)).toBeGreaterThan(Date.now() + 14 * 60_000);
    await click('[data-host-maintenance-cancel="cancel"]');
    expect(fx.api.hostMaintenanceCommand.mock.calls[1]![1]).toMatchObject({ action: "cancel", expectedRevision: 9 });
    expect(fx.confirm).not.toHaveBeenCalled();
  });

  it("interrupts the exact turn after one confirmation that says the agent will see it", async () => {
    await show({ revision: 9, plans, operation: op("draining"), grants: [] });
    await click('[data-host-maintenance-interrupt="cutex.a"]');
    expect(fx.confirm).toHaveBeenCalledTimes(1);
    expect(fx.confirm.mock.calls[0]![0]).toBe("host-maintenance.interruptConfirm:Alpha");
    expect(fx.api.hostMaintenanceCommand.mock.calls[0]![1]).toMatchObject({ action: "interruptAgent", target: { sessionId: "cutex.a", generation: 2, turnId: "t-1" } });
    fx.confirm.mockResolvedValueOnce(false);
    await click('[data-host-maintenance-interrupt="cutex.a"]');
    expect(fx.api.hostMaintenanceCommand).toHaveBeenCalledTimes(1);
  });

  it("shows the interrupt audit and offers the new release control to the owner", async () => {
    const operation = op("releasing", {
      abortDeadline: new Date(Date.now() + 60_000).toISOString(),
      interruptAudit: { p1: { target: { sessionId: "cutex.a", turnId: "t-1" }, status: "interrupted" } },
    });
    await show({ revision: 9, plans, operation });
    expect(q("[data-host-maintenance-emergency]")).toBeNull();
    await show({ revision: 9, plans, operation, grants: [] });
    expect(q("[data-host-maintenance-interrupts]")?.textContent).toContain("Alpha|t-1");
    await click('[data-host-maintenance-emergency="forceRelease"]');
    expect(fx.api.hostMaintenanceCommand.mock.calls[0]![1]).toMatchObject({ action: "forceRelease" });
  });

  it("a disabled action says why and sends nothing", async () => {
    await show({ revision: 9, plans, operation: op("draining"), grants: [] });
    const b = q('[data-host-maintenance-interrupt="cutex.b"]')!;
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.dataset.disabledReason).toBe("host-maintenance.disabled.permission_required");
    await act(async () => b.click());
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(fx.api.hostMaintenanceCommand).not.toHaveBeenCalled();
  });

  it("words cancel as a rollback after the switch, and shows a refusal with its code", async () => {
    fx.api.hostMaintenanceCommand.mockResolvedValueOnce({ ok: false, error: { status: 409, code: "maintenance_revision_conflict", message: "stale" } });
    await show({ revision: 9, plans, operation: op("verifying", { rollbackState: "available" }), grants: [] });
    await click('[data-host-maintenance-cancel="rollback"]');
    expect(q("[data-host-maintenance-error]")?.dataset.hostMaintenanceError).toBe("maintenance_revision_conflict");
    expect(q("[data-host-maintenance-error]")?.textContent).toContain("actionFailure.refusalNotice:host-maintenance.error.maintenance_revision_conflict");
  });

  it.each([
    { code: "future.maintenance:locked", attribute: "future.maintenance:locked", reason: "unknownCode.with:actionFailure.reasonUnknown|future.maintenance:locked" },
    { code: "invalid/maintenance code", attribute: "unknown", reason: "actionFailure.reasonUnavailable" },
  ])("renders a bounded maintenance refusal ($attribute)", async ({ code, attribute, reason }) => {
    fx.api.hostMaintenanceCommand.mockResolvedValueOnce({ ok: false, error: { status: 403, code, message: "PRIVATE-DETAIL" } });
    await show({ revision: 9, plans, operation: op("draining"), grants: [] });
    await click("[data-host-maintenance-extend]");
    const alert = q("[data-host-maintenance-error]");
    expect(alert?.dataset.hostMaintenanceError).toBe(attribute);
    expect(alert?.textContent).toContain(`actionFailure.refusalNotice:${reason}`);
    expect(alert?.outerHTML).not.toContain("PRIVATE-DETAIL");
    if (attribute === "unknown") expect(alert?.outerHTML).not.toContain(code);
  });

  it("an unanswered request can be retried with the same request id", async () => {
    fx.api.hostMaintenanceCommand.mockRejectedValueOnce(new Error("socket hang up"));
    await show({ revision: 9, plans, operation: op("draining"), grants: [] });
    await click("[data-host-maintenance-extend]");
    expect(q("[data-host-maintenance-error]")?.dataset.hostMaintenanceError).toBe("outcome_unknown");
    expect(q("[data-host-maintenance-error]")?.textContent).toContain("host-maintenance.uncertainRetry");
    expect(q("[data-host-maintenance-error]")?.textContent).not.toContain("socket hang up");
    await click("[data-host-maintenance-retry]");
    const [a, b] = fx.api.hostMaintenanceCommand.mock.calls.map((c) => (c[1] as { requestId: string }).requestId);
    expect(a).toBe(b);
  });

  it("keeps the last snapshot while the host is unreachable, and says so", async () => {
    await show({ revision: 9, plans, operation: op("applying"), grants: [] });
    fx.api.hostMaintenance.mockRejectedValue(new Error("ECONNREFUSED"));
    await act(async () => void (await loadMaintenance("local")));
    expect(q("[data-host-maintenance-stale]")).not.toBeNull();
    expect(q("[data-host-maintenance-phase]")?.textContent).toBe("host-maintenance.phase.applying");
  });

  it("an unknown phase shows its code; a finished one shows its outcome", async () => {
    await show({ revision: 9, plans, operation: op("teleporting"), grants: [] });
    expect(q("[data-host-maintenance-phase]")?.textContent).toContain("teleporting");
    await show({ revision: 10, plans, operation: op("rolledBack", { allowedActions: [], rollbackState: "restored" }), grants: [] });
    expect(q("[data-host-maintenance-outcome]")?.textContent).toBe("host-maintenance.outcome.rolledBack");
    expect(q("[data-host-maintenance-start]")).not.toBeNull();
  });
});

// Long lists batch 2 (owner 2026-12-19): an upgrade with many agents, and many granted agents — five each, then 「全部」.
describe("long lists", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ sessionId: `cutex.s${i}`, name: `Agent ${String(i + 1).padStart(2, "0")}`, status: "held", delivery: { released: 0, pending: 0 } }));
  const rows = (sel: string) => el.querySelectorAll(sel).length;

  it("an operation with twelve agents: five rows and 「全部（12）」, which lists all of them in place; 返回 goes back", async () => {
    await show({ revision: 9, plans, operation: op("draining", { sessions: many(12) }), grants: [] });
    expect(rows("[data-host-maintenance-session]")).toBe(5);
    await click("[data-settings-subpage]");
    expect(rows("[data-host-maintenance-session]")).toBe(12);
    await act(async () => [...el.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!.click());
    expect(rows("[data-host-maintenance-session]")).toBe(5);
  });

  it("nine granted agents: five by name and 「全部（9）」", async () => {
    const grants = Array.from({ length: 9 }, (_, i) => ({ sessionId: `cutex.g${9 - i}`, revision: 1, permissions: ["maintenance.start"] }));
    await show({ revision: 3, plans, operation: null, grants });
    expect([...el.querySelectorAll<HTMLElement>("[data-host-maintenance-grant]")].map((g) => g.dataset.hostMaintenanceGrant)).toEqual(["cutex.g1", "cutex.g2", "cutex.g3", "cutex.g4", "cutex.g5"]);
    await click("[data-settings-subpage]");
    expect(rows("[data-host-maintenance-grant]")).toBe(9);
  });
});

describe("starting and permissions", () => {
  it("starts on the picked plan with the current backend SHA and no confirmation", async () => {
    await show({ revision: 3, plans, operation: null, grants: [] });
    await click("[data-host-maintenance-start-button]");
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(fx.api.hostMaintenanceStart.mock.calls[0]![0]).toMatchObject({ planId: "p1", expectedBackend: SHA, mode: "backendOnly" });
    expect(fx.api.hostMaintenanceStart.mock.calls[0]![0]).not.toHaveProperty("deadline");
  });

  it("says why it cannot start without a plan or supervisor", async () => {
    await show({ revision: 3, plans: [], operation: null, grants: [] });
    expect(q("[data-host-maintenance-start-button]")?.dataset.disabledReason).toBe("host-maintenance.start.blocked.noPlan");
    await show({ revision: 4, health: "unavailable", plans, operation: null, grants: [] });
    expect(q("[data-host-maintenance-start-button]")?.dataset.disabledReason).toBe("host-maintenance.health.unavailable");
  });

  it("grants and revokes one agent's permissions; the card names the agents' tools", async () => {
    await show({ revision: 3, plans, operation: null, grants: [{ sessionId: "cutex.a", revision: 4, permissions: ["maintenance.start"] }] });
    expect(q('[data-section="host-maintenance.grants.title"]')?.dataset.tools).toBe("host_maintenance_status,host_maintenance_start,host_maintenance_command");
    expect(q('[data-host-maintenance-grant="cutex.a"]')?.textContent).toContain("Alpha");
    await act(async () => q<HTMLInputElement>('[data-host-maintenance-grant="cutex.a"] [data-perm="maintenance.interrupt"]')!.click());
    expect(fx.api.hostMaintenanceGrant.mock.calls[0]).toEqual(["cutex.a", { expectedRevision: 4, permissions: ["maintenance.start", "maintenance.interrupt"] }]);
    await click('[data-host-maintenance-revoke="cutex.a"]');
    expect(fx.api.hostMaintenanceGrant.mock.calls[1]).toEqual(["cutex.a", { expectedRevision: 4, permissions: [] }]);
  });

  it("names granted agents by their avatar; the picker shows each candidate's avatar, the placeholder none, and grants the picked id", async () => {
    await show({ revision: 3, plans, operation: null, grants: [{ sessionId: "cutex.a", revision: 4, permissions: ["maintenance.start"] }] });
    const granted = q('[data-host-maintenance-grant="cutex.a"] [data-who]')!;
    expect([granted.dataset.who, granted.dataset.whoHost, granted.textContent]).toEqual(["cutex.a", "local", "Alpha"]);
    const trigger = q<HTMLButtonElement>("[data-host-maintenance-grant-pick] [data-entity-select]")!;
    expect(trigger.textContent).toContain("host-maintenance.grants.pick");
    expect(trigger.querySelector("[data-entity-icon]")).toBeNull();
    act(() => trigger.click());
    const options = [...document.querySelectorAll<HTMLElement>("[role=option][data-value]")];
    expect(options.map((o) => [o.dataset.value, o.querySelector("[data-entity-icon]")?.getAttribute("data-entity-id")])).toEqual([["cutex.b", "cutex.b"], ["cutex.c", "cutex.c"]]);
    await act(async () => document.querySelector<HTMLButtonElement>('[role=option][data-value="cutex.c"]')!.click());
    expect(q("[data-host-maintenance-grant-pick] [data-entity-select]")!.querySelector("[data-entity-icon]")?.getAttribute("data-entity-id")).toBe("cutex.c");
    await act(async () => q<HTMLInputElement>('[data-host-maintenance-grant="cutex.c"] [data-perm="maintenance.start"]')!.click());
    expect(fx.api.hostMaintenanceGrant.mock.calls.at(-1)).toEqual(["cutex.c", { expectedRevision: 0, permissions: ["maintenance.start"] }]);
  });

  it("hides the permissions for a non-owner snapshot and everything on a host without the route", async () => {
    await show({ revision: 3, plans, operation: null });
    expect(q('[data-section="host-maintenance.grants.title"]')).toBeNull();
    await show(null);
    expect(el.innerHTML).toBe("");
  });
});

describe("the tray button", () => {
  it("shows only while an operation runs", async () => {
    await show({ revision: 9, plans, operation: op("snapshotting"), grants: [] }, h(MaintenanceTrayButton));
    expect(q("[data-host-maintenance-tray]")?.dataset.hostMaintenanceTray).toBe("snapshotting");
    await show({ revision: 10, plans, operation: op("completed"), grants: [] }, h(MaintenanceTrayButton));
    expect(q("[data-host-maintenance-tray]")).toBeNull();
  });
});
