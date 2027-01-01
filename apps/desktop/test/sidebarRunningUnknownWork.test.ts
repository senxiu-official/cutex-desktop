// Owner 2026-12-28 (r355): the conversation said 「推理中」 but its sidebar row showed no 运行中 (only the time, or a
// hollow presence dot). cutex r355 reports `workState: "unknown"` for an open turn whenever its observer has no fresh
// proof — the model thinking without streamed deltas, the gap right after a tool call (app_server/work_state.rs). The
// desktop treated that as unconfirmed (no running mark). No verdict on an open turn is still a running turn.
import { describe, expect, it } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { SidebarSnapshot } from "../src/shared/ipc";
import { agentStatus, buildSidebar } from "../src/renderer/src/lib/sidebar";
import { agentSignal, showsRunningRing } from "../src/renderer/src/lib/agentAttention";
import { composerWork, projectWork, sessionBusy, workBusy, workShownRunning } from "../src/renderer/src/lib/workState";
import { delivery } from "../src/renderer/src/lib/inputLedger/testkit";

function session(id: string, runtime: Partial<SessionResource["runtime"]>, workState?: SessionResource["workState"]): SessionResource {
  return {
    contractVersion: 2, cutexSessionId: id, revision: 1, lifecycle: "active", retiredAt: null, hostId: "h", displayName: id, threadName: null, cwd: null,
    profile: null, configuredProfile: null, launchedProfile: null, effectiveNextLaunch: { profile: null, source: "unavailable" }, groups: [], registrationClass: null, visible: true,
    native: { threadId: "thr", schema: null },
    runtime: { backend: "managed", status: "online", appServerConnected: true, connectionReason: null, runtimeGeneration: 3, runtimeAgentId: null, activeTurnId: null, activeTurnObservedAt: null, threadStatus: null, threadSettings: null, requiresVisibleTerminal: false, tuiAttached: false, lastEventAt: null, lastError: null, ...runtime },
    runtimeDefaults: null, activity: null, focus: null, management: null, createdAt: null, updatedAt: null,
    ...(workState ? { workState } : {}),
  } as SessionResource;
}

const snapshot = (rows: SessionResource[]): SidebarSnapshot => ({
  active: rows, retired: [], projects: { schema: "x", projects: [] },
  hostRows: Object.fromEntries(rows.map(r => [r.cutexSessionId, { id: r.cutexSessionId, name: r.cutexSessionId, kind: "Agent", hostId: "h", profile: null, projectId: null, cwd: null, state: "", generation: 3, nativeId: null }])),
} as unknown as SidebarSnapshot);

describe("an open turn the host has no verdict for shows as running", () => {
  // The r355 SessionResource of a turn whose model is thinking (no deltas yet, or just after 14 commands).
  const thinking = session("phoebe-a", { activeTurnId: "turn-1", workState: "unknown" }, "unknown");

  it("sidebar row status, signal and running ring", () => {
    expect(agentStatus(thinking, false)).toBe("running");
    const row = buildSidebar(snapshot([thinking])).groups.flatMap(g => g.online).find(r => r.id === "phoebe-a");
    expect(row?.status).toBe("running");
    expect(agentSignal(row!, undefined, undefined)).toBe("running");
    expect(showsRunningRing("running", thinking)).toBe(true);
    expect(sessionBusy(thinking)).toBe(true);
  });

  it("a turn the desktop learnt from the input ledger before the sidebar caught up is running too", () => {
    const stale = session("phoebe-a", { lastEventAt: "2026-12-28T05:50:00Z" }, "idle");
    const turn = { turnId: "turn-1", kind: "owner" as const, startedAt: "2026-12-28T05:51:00Z", inputIds: [], askId: null };
    const projected = projectWork(stale, delivery("turn", 2, { turn, runtimeGeneration: 3, observedAt: "2026-12-28T05:51:01Z" }));
    expect(projected.runtime.activeTurnId).toBe("turn-1");
    expect(agentStatus(projected, false)).toBe("running");
  });

  it("still not running: no open turn, a held turn, a turn paused at a tool, or a disconnected runtime", () => {
    expect(agentStatus(session("a", { workState: "unknown" }, "unknown"), false)).toBe("unknown");
    expect(agentStatus(session("b", { activeTurnId: "t", workState: "held" }, "held"), false)).toBe("idle");
    expect(agentStatus(session("c", { activeTurnId: "t", workState: "unknown", pausedAtTool: true } as Partial<SessionResource["runtime"]>, "unknown"), false)).toBe("idle");
    const gone = session("d", { activeTurnId: "t", workState: "unknown", appServerConnected: false, connectionReason: "disconnected" } as Partial<SessionResource["runtime"]>, "unknown");
    expect(agentStatus(gone, false)).not.toBe("running");
    expect(workShownRunning(gone, true)).toBe(false);
    // Send decisions stay strict: no verdict is not busy without the ledger.
    expect(workBusy(thinking, true)).toBe(false);
    expect(workShownRunning(thinking, false)).toBe(false);
  });

  it("the composer keeps deciding an unknown turn from the ledger", () => {
    const turn = { turnId: "turn-1", kind: "owner" as const, startedAt: null, inputIds: [], askId: null };
    expect(composerWork(thinking, delivery("turn", 2, { turn, runtimeGeneration: 3 }), false).busy).toBe(true);
    expect(composerWork(thinking, delivery("idle", 2, { runtimeGeneration: 3 }), true).busy).toBe(false);
  });
});
