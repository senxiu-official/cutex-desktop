// @vitest-environment jsdom
// Host maintenance (owner 2026-12-10, cutex maintenance-mode-v1): the snapshot as the desktop reads it, the request
// bodies main lets through, and the card's pure logic (steps, cancel wording, permissions, deadlines, notices' dedupe).
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/modules/host-maintenance/open", () => ({ openMaintenance: vi.fn(), MAINTENANCE_ANCHOR: "host-maintenance.section" }));
vi.mock("../src/renderer/src/lib/notifyEvents", () => ({ emitNotify: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key) }));
import { checkMaintenanceCommand, checkMaintenanceGrant, checkMaintenanceStart, maintenanceChangedOf, maintenanceNoticeOf, readHostMaintenance, readMaintenanceReceipt } from "../src/shared/hostMaintenance";
import { firstNotice, noticeText } from "../src/renderer/src/modules/host-maintenance/notices";
import { cancelKind, interruptOf, isActive, nextDeadline, orderedSessions, startBlock, startDeadline, stepStates, togglePermission, totalsOf } from "../src/renderer/src/modules/host-maintenance/model";

const SHA = "17bd1a9e5c0f3d2b8a4e6f71c9d0b2a3e4f5a6b7";
const raw = {
  hostId: "local",
  health: "available",
  revision: 12,
  plans: [{ planId: "p1", fromVersion: "r327", toVersion: "r328", fromBackend: SHA, toBackend: SHA, mode: "backendOnly" }, { nope: 1 }],
  operation: {
    operationId: "op-1",
    revision: 12,
    phase: "draining",
    actor: { kind: "session", id: "cutex.a", displayName: "Alice" },
    startedAt: "2026-12-10T01:00:00Z",
    deadline: "2026-12-10T01:10:00Z",
    readinessDeadline: null,
    rollbackState: "none",
    allowedActions: [{ action: "extendWait", enabled: true }, { action: "cancel", enabled: false, reasonCode: "permission_required" }, { action: "interruptAgent", enabled: true, target: { sessionId: "b", generation: 3, turnId: "t-9" } }],
    sessions: [
      { sessionId: "a", name: "Alpha", runtime: "kimi", status: "waitingForTurn", blockingReason: "turn_end_only", blockedSince: "2026-12-10T01:01:00Z", delivery: { released: 1, pending: 2, expired: -1 } },
      { sessionId: "b", name: "Beta", runtime: "claude", generation: 3, turnId: "t-9", status: "waitingForTurn", blockingReason: "at_tool_gate", blockedSince: "nonsense", delivery: { released: 0, pending: 3, transferred: 2 } },
      { sessionId: "c", name: "Ceta", status: "held" },
      { name: "no id" },
    ],
    blockers: [{ kind: "process", reasonCode: "background_task", pid: 41, image: "cargo.exe", paths: ["D:\\x", 3] }, { kind: "tool" }],
  },
  grants: [{ sessionId: "a", revision: 4, permissions: ["maintenance.start", "unknown.perm"] }],
};

describe("reading the snapshot", () => {
  it("keeps what it can read and drops malformed rows", () => {
    const m = readHostMaintenance(raw);
    expect(m.plans.map((p) => p.planId)).toEqual(["p1"]);
    const op = m.operation!;
    expect(op.actor).toEqual({ kind: "session", id: "cutex.a", displayName: "Alice" });
    expect(op.sessions.map((s) => s.sessionId)).toEqual(["a", "b", "c"]);
    expect(op.sessions[0]!.delivery).toEqual({ released: 1, pending: 2, expired: 0, transferred: 0 });
    expect(op.sessions[1]!.blockedSince).toBeNull();
    expect(op.allowedActions[2]!.target).toEqual({ sessionId: "b", generation: 3, turnId: "t-9" });
    expect(op.blockers).toEqual([{ kind: "process", reasonCode: "background_task", firstSeenAt: null, lastEvidenceAt: null, sessionId: null, turnId: null, toolName: null, pid: 41, image: "cargo.exe", paths: ["D:\\x"] }]);
    expect(m.grants).toEqual([{ hostId: null, sessionId: "a", revision: 4, permissions: ["maintenance.start", "unknown.perm"] }]);
  });
  it("treats a missing operation and missing grants as none (grants are owner only)", () => {
    const m = readHostMaintenance({ health: "recovering", revision: 2 });
    expect(m).toMatchObject({ health: "recovering", operation: null, grants: null, plans: [] });
    expect(readHostMaintenance(null).revision).toBe(0);
  });
  it("reads the change event and the owner notices", () => {
    expect(maintenanceChangedOf({ cutex: { method: "cutex/host/maintenanceChanged", params: { hostId: "h", operationId: "op", revision: 5, phase: "applying" } } })).toEqual({ hostId: "h", operationId: "op", revision: 5, phase: "applying" });
    expect(maintenanceChangedOf({ cutex: { method: "cutex/upgrade/updated", params: {} } })).toBeNull();
    // v3: a stable eventId; drainTimedOut carries the session rows (their blocking ones named) and the commands.
    const timedOut = maintenanceNoticeOf({ cutex: { method: "cutex/host/maintenanceNotice", params: { eventId: "ev-7", hostId: "h", operationId: "op", stage: "drainTimedOut", phase: "draining", deadline: "2026-12-10T01:10:00Z", sessions: [{ sessionId: "a", name: "Alpha", blockingReason: "turn_end_only" }, { sessionId: "c", status: "held" }], allowedActions: [{ action: "extendWait", enabled: true }] } } })!;
    expect(timedOut).toMatchObject({ eventId: "ev-7", phase: "draining", blocking: ["Alpha"], allowedActions: [{ action: "extendWait", enabled: true }] });
    expect(timedOut.sessions.map((s) => s.sessionId)).toEqual(["a", "c"]);
    // An older payload: a plain list, and the eventId built from host, operation and stage.
    const old = maintenanceNoticeOf({ cutex: { method: "cutex/host/maintenanceNotice", params: { hostId: "h", operationId: "op", stage: "drainTimedOut", blockingSessions: [{ name: "Alpha" }, "Beta", { sessionId: "c" }] } } })!;
    expect(old.blocking).toEqual(["Alpha", "Beta", "c"]);
    expect(old.eventId).toBe("h:op:drainTimedOut");
    expect(maintenanceNoticeOf({ cutex: { method: "cutex/host/maintenanceNotice", params: { stage: "started" } } })).toBeNull();
    expect(readMaintenanceReceipt({ operationId: "op", revision: 3, phase: "preparing" }, "req-12345678")).toEqual({ requestId: "req-12345678", operationId: "op", revision: 3, phase: "preparing" });
  });
});

describe("what main sends", () => {
  it("start: a request id, a plan, the full current backend SHA, a mode, an optional deadline", () => {
    expect(checkMaintenanceStart({ requestId: "desk-12345678", planId: "p1", expectedBackend: SHA, mode: "backendOnly", extra: "x" })).toEqual({ requestId: "desk-12345678", planId: "p1", expectedBackend: SHA, mode: "backendOnly" });
    expect(checkMaintenanceStart({ requestId: "desk-12345678", planId: "p1", expectedBackend: "17bd1a9e", mode: "backendOnly" })).toBeNull();
    expect(checkMaintenanceStart({ requestId: "short", planId: "p1", expectedBackend: SHA, mode: "backendOnly" })).toBeNull();
    expect(checkMaintenanceStart({ requestId: "desk-12345678", planId: "../etc", expectedBackend: SHA, mode: "backendOnly" })).toBeNull();
    expect(checkMaintenanceStart({ requestId: "desk-12345678", planId: "p1", expectedBackend: SHA, mode: "backendOnly", deadline: "soon" })).toBeNull();
  });
  it("commands: only the three actions, each with its own fields", () => {
    const base = { requestId: "desk-12345678", expectedRevision: 4 };
    expect(checkMaintenanceCommand({ ...base, action: "cancel", deadline: "x" })).toEqual({ ...base, action: "cancel" });
    expect(checkMaintenanceCommand({ ...base, action: "extendWait" })).toBeNull();
    expect(checkMaintenanceCommand({ ...base, action: "interruptAgent", target: { sessionId: "b", generation: 3, turnId: "t-9", x: 1 } })).toEqual({ ...base, action: "interruptAgent", target: { sessionId: "b", generation: 3, turnId: "t-9" } });
    expect(checkMaintenanceCommand({ ...base, action: "interruptAgent", target: { sessionId: "b", turnId: "t-9" } })).toBeNull();
    expect(checkMaintenanceCommand({ ...base, action: "release" })).toBeNull();
    expect(checkMaintenanceCommand({ ...base, expectedRevision: -1, action: "cancel" })).toBeNull();
  });
  it("grants: only the three permissions (none = revoke)", () => {
    expect(checkMaintenanceGrant({ expectedRevision: 0, permissions: [] })).toEqual({ expectedRevision: 0, permissions: [] });
    expect(checkMaintenanceGrant({ expectedRevision: 2, permissions: ["maintenance.start", "maintenance.start", "maintenance.cancel"] })).toEqual({ expectedRevision: 2, permissions: ["maintenance.start", "maintenance.cancel"] });
    expect(checkMaintenanceGrant({ expectedRevision: 2, permissions: ["maintenance.release"] })).toBeNull();
  });
});

describe("the card", () => {
  const m = readHostMaintenance(raw);
  const op = m.operation!;
  it("marks the steps done, current and to do; a cancelled or rolled-back operation has no current step", () => {
    expect(stepStates("snapshotting")).toMatchObject({ preparing: "done", draining: "done", snapshotting: "current", applying: "todo", completed: "todo" });
    expect(Object.values(stepStates("completed")).every((s) => s === "done")).toBe(true);
    expect(Object.values(stepStates("cancelled")).every((s) => s === "todo")).toBe(true);
    expect(Object.values(stepStates("brandNew")).every((s) => s === "todo")).toBe(true);
  });
  it("words cancel as a rollback once the build was switched", () => {
    expect(cancelKind("draining")).toBe("cancel");
    expect(cancelKind("snapshotting")).toBe("cancel");
    expect(cancelKind("applying")).toBe("rollback");
    expect(cancelKind("restoring")).toBe("rollback");
  });
  it("finds a row's interrupt on the row or scoped to its turn", () => {
    expect(interruptOf(op, op.sessions[1]!)?.target?.turnId).toBe("t-9");
    expect(interruptOf(op, op.sessions[2]!)).toBeNull();
  });
  it("lists blocking agents first and sums the delivery counts", () => {
    expect(orderedSessions(op.sessions).map((s) => s.sessionId)).toEqual(["a", "b", "c"]);
    expect(totalsOf(op)).toEqual({ agents: 3, blocking: 2, released: 1, pending: 5, expired: 0, transferred: 2, quarantined: 0, ordinaryPending: 0, publicationFailed: 0 });
  });
  it("extends ten minutes after the deadline, or after now once it has passed", () => {
    const now = Date.parse("2026-12-10T01:05:00Z");
    expect(nextDeadline("2026-12-10T01:10:00Z", now)).toBe("2026-12-10T01:20:00.000Z");
    expect(nextDeadline("2026-12-10T01:00:00Z", now)).toBe("2026-12-10T01:15:00.000Z");
    expect(startDeadline(10, now)).toBeUndefined();
    expect(startDeadline(30, now)).toBe("2026-12-10T01:35:00.000Z");
  });
  it("says why it cannot start", () => {
    expect(startBlock(m, m.plans[0]!)).toBe("active");
    const idle = { ...m, operation: { ...op, phase: "completed" } };
    expect(startBlock(idle, m.plans[0]!)).toBeNull();
    expect(startBlock({ ...idle, health: "unavailable" }, m.plans[0]!)).toBe("health");
    expect(startBlock(idle, null)).toBe("noPlan");
    expect(startBlock(idle, { ...m.plans[0]!, fromBackend: null })).toBe("noBackend");
    expect(isActive(op)).toBe(true);
  });
  it("keeps start under interrupt and cancel; dropping start drops all", () => {
    expect(togglePermission([], "maintenance.interrupt", true)).toEqual(["maintenance.start", "maintenance.interrupt"]);
    expect(togglePermission(["maintenance.start", "maintenance.cancel"], "maintenance.start", false)).toEqual([]);
    expect(togglePermission(["maintenance.start", "maintenance.cancel"], "maintenance.cancel", false)).toEqual(["maintenance.start"]);
  });
});

describe("owner notices", () => {
  beforeEach(() => localStorage.clear());
  it("notify once per eventId (per host), also after a reconnect or restart", () => {
    expect(firstNotice("local", "ev-started")).toBe(true);
    expect(firstNotice("local", "ev-started")).toBe(false);
    expect(firstNotice("local", "ev-finished")).toBe(true);
    expect(firstNotice("other", "ev-started")).toBe(true);
    const text = noticeText({ eventId: "ev-finished", hostId: "local", operationId: "op-1", revision: 3, stage: "finished", phase: "mystery", deadline: null, blocking: [], sessions: [], allowedActions: [] }, null);
    expect(text.body).toContain("mystery");
  });
});
