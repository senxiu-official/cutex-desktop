// Mock cutex host maintenance (maintenance-mode-v1) for the browser preview. Two verified plans, no operation, one
// granted agent. 开始维护升级 runs a scripted operation: preparing → draining (agents with different reasons; Kimi waits
// for the end of its turn) → … → completed, about 4 s per step once nothing blocks; 中断 ends that agent's turn, 再等
// moves the deadline, 取消 cancels before cutover or rolls back after it. Query:
//   ?maint=draining   start in draining with three blocking agents (the deadline passed)
//   ?maint=releasing  start in releasing with held / released counts
//   ?maint=recovering the new build failed verification (rollback restoring)
//   ?maint=rolledBack / ?maint=cancelled / ?maint=completed  a finished operation
//   ?maint=down       the host's maintenance GET fails (stale snapshot after a first read); ?maintDown with another mode
//   ?maint=sup        the supervisor is unavailable (health)
//   ?maint=none       no plans
import type { ModuleMock } from "../../dev/mockTypes";
import { HOST_MAINTENANCE_FEATURE, MAINTENANCE_CHANGED_EVENT, MAINTENANCE_NOTICE_EVENT, TERMINAL_PHASES, type AllowedAction, type HostMaintenance, type MaintenanceGrant, type MaintenanceOperation, type MaintenanceSession } from "../../../../shared/hostMaintenance";

const q = () => (typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams());
const FROM = "0.2.8-r327";
const TO = "0.2.8-r328";
const FROM_SHA = "17bd1a9e5c0f3d2b8a4e6f71c9d0b2a3e4f5a6b7";
const TO_SHA = "25c47c91aa0b3c4d5e6f708192a3b4c5d6e7f809";
const iso = (ms: number) => new Date(ms).toISOString();

type Row = MaintenanceSession;
const ok = (action: string, target: AllowedAction["target"] = null): AllowedAction => ({ action, enabled: true, reasonCode: null, target });
const no = (action: string, reasonCode: string): AllowedAction => ({ action, enabled: false, reasonCode, target: null });
const delivery = (released = 0, pending = 0, expired = 0, transferred = 0) => ({ released, pending, expired, transferred });

export const mock: ModuleMock = {
  features: { new: [HOST_MAINTENANCE_FEATURE] },
  api(core) {
    const mode = q().get("maint");
    let revision = 7;
    let op: MaintenanceOperation | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let reads = 0;
    const receipts = new Map<string, { body: string; receipt: unknown }>();
    // `?longLists=N` (MockCore.longLists, docs/ui/long-list.md §6): N agents in an operation in all (five on the card,
    // 「全部」 for the rest).
    const agents = () => {
      const own = core.projectRecords().active.slice(0, 5).map((s) => ({ id: s.cutexSessionId, name: s.displayName }));
      return [...own, ...Array.from({ length: core.longLists?.extra(own.length) ?? 0 }, (_, i) => ({ id: `list-agent-${i + 1}`, name: `lab-agent-${String(i + 1).padStart(3, "0")}` }))];
    };
    const grants: MaintenanceGrant[] = [];
    const seedGrants = () => {
      if (grants.length || !agents()[0]) return;
      grants.push({ hostId: "local", sessionId: agents()[0]!.id, revision: 3, permissions: ["maintenance.start", "maintenance.interrupt"] });
    };
    const plans = mode === "none" ? [] : [
      { planId: "plan-r328", fromVersion: FROM, toVersion: TO, fromBackend: FROM_SHA, toBackend: TO_SHA, mode: "backendOnly" },
      { planId: "plan-r328-claude", fromVersion: FROM, toVersion: `${TO} · Claude r69`, fromBackend: FROM_SHA, toBackend: TO_SHA, mode: "runtimeUpgrade" },
    ];
    const RUNTIMES = ["codex", "claude", "kimi", "claude", "antigravity"];
    const REASONS = ["at_tool_gate", "model_generating", "turn_end_only", "connection_unknown", null];
    const rowsFor = (phase: string, now: number): Row[] =>
      agents().map((a, i) => {
        const waiting = phase === "draining" || phase === "preparing";
        const reason = waiting ? REASONS[i % REASONS.length] ?? null : phase === "restoring" && i === 3 ? "not_ready" : null;
        const status = waiting ? (reason ? "waitingForTurn" : "held") : phase === "restoring" ? (i === 3 ? "restoring" : "ready") : phase === "releasing" ? "ready" : phase === "completed" || phase === "rolledBack" ? "ready" : "held";
        const turnId = reason && reason !== "connection_unknown" ? `turn-${i + 1}` : null;
        const target = turnId ? { sessionId: a.id, generation: 2, turnId } : null;
        const released = phase === "releasing" ? [3, 1, 0, 2, 0][i % 5]! : phase === "completed" || phase === "rolledBack" ? [4, 2, 1, 3, 0][i % 5]! : 0;
        const pending = phase === "releasing" ? [1, 2, 0, 0, 1][i % 5]! : waiting || phase === "restoring" ? [1, 0, 2, 0, 0][i % 5]! : 0;
        return {
          sessionId: a.id,
          name: a.name,
          runtime: RUNTIMES[i % RUNTIMES.length]!,
          generation: 2,
          turnId,
          status,
          blockingReason: reason,
          blockedSince: reason ? iso(now - (i + 2) * 95_000) : null,
          nextDeadline: reason === "at_tool_gate" ? iso(now + 6 * 86_400_000) : null,
          lastEvidenceAt: iso(now - 4_000),
          delivery: delivery(released, pending, phase === "completed" && i === 1 ? 1 : 0, phase === "completed" && i === 4 ? 2 : 0),
          allowedActions: waiting ? [turnId ? ok("interruptAgent", target) : no("interruptAgent", reason === "connection_unknown" ? "target_changed" : "active_turn_required")] : [],
        };
      });
    const build = (phase: string, startedAt: number, deadline: number, now: number): MaintenanceOperation => {
      const before = phase === "preparing" || phase === "draining" || phase === "snapshotting";
      const after = phase === "applying" || phase === "verifying" || phase === "restoring";
      const terminal = TERMINAL_PHASES.has(phase);
      return {
        operationId: "op-mock-1",
        hostId: "local",
        revision,
        phase,
        planId: "plan-r328",
        mode: "backendOnly",
        fromVersion: FROM,
        toVersion: TO,
        actor: { kind: "owner", id: "owner", displayName: null },
        startedAt: iso(startedAt),
        deadline: iso(deadline),
        abortDeadline: phase === "preparing" || phase === "draining" ? iso(deadline + 5 * 60_000) : null,
        readinessDeadline: phase === "restoring" || phase === "releasing" ? iso(now + 3 * 60_000) : null,
        finishedAt: terminal ? iso(now - 60_000) : null,
        rollbackState: phase === "recovering" ? "restoring" : phase === "rolledBack" ? "restored" : after ? "available" : "none",
        allowedActions: terminal ? [] : [
          ...(phase === "draining" || phase === "preparing" ? [ok("extendWait")] : []),
          ...(phase === "recovering" ? [] : [before || after ? ok("cancel") : no("cancel", "phase_not_cancellable")]),
        ],
        sessions: rowsFor(phase, now),
        blockers: phase === "draining" ? [{ kind: "process", reasonCode: "background_task", firstSeenAt: iso(now - 200_000), lastEvidenceAt: iso(now - 3_000), sessionId: null, turnId: null, toolName: null, pid: 41872, image: "cargo.exe", paths: ["D:\\at\\delivery-queue\\target\\debug\\.cargo-lock"] }] : [],
      };
    };
    // A seeded operation for the query modes.
    const seeded = mode && (TERMINAL_PHASES.has(mode) || ["draining", "releasing", "recovering", "restoring", "verifying"].includes(mode)) ? mode : null;
    if (seeded) {
      const now = Date.now();
      op = build(seeded, now - 9 * 60_000, seeded === "draining" ? now - 90_000 : now - 4 * 60_000, now);
    }
    const snapshot = (): HostMaintenance => {
      seedGrants();
      if (op) op = { ...op, revision, sessions: op.phase === "draining" ? op.sessions : op.sessions };
      return { hostId: "local", health: mode === "sup" ? "unavailable" : "available", revision, plans, operation: op, grants: grants.map((g) => ({ ...g })) };
    };
    const changed = () => {
      revision++;
      if (op) op = { ...op, revision };
      core.emitHost(MAINTENANCE_CHANGED_EVENT, { hostId: "local", operationId: op?.operationId ?? null, revision, phase: op?.phase ?? null });
    };
    const notice = (stage: string, extra: Record<string, unknown> = {}) => core.emitHost(MAINTENANCE_NOTICE_EVENT, { eventId: `ev:local:${op?.operationId ?? "op"}:${stage}`, hostId: "local", operationId: op?.operationId ?? "op", revision, phase: op?.phase ?? null, stage, ...extra });
    let timedOutSent = false;
    const ORDER = ["preparing", "draining", "snapshotting", "applying", "verifying", "restoring", "releasing", "completed"];
    const advance = () => {
      timer = null;
      if (!op) return;
      const now = Date.now();
      if (op.phase === "draining" && !timedOutSent && op.deadline && Date.parse(op.deadline) < now) {
        timedOutSent = true;
        notice("drainTimedOut", { deadline: op.deadline, sessions: op.sessions, allowedActions: op.allowedActions });
      }
      if (op.phase === "draining" && op.sessions.some((s) => s.blockingReason)) {
        // One agent finishes its turn each step (the interrupted ones are already gone).
        const i = op.sessions.findIndex((s) => s.blockingReason);
        op = { ...op, sessions: op.sessions.map((s, j) => (j === i ? { ...s, blockingReason: null, status: "held", turnId: null, allowedActions: [] } : s)) };
        changed();
        timer = setTimeout(advance, 4_000);
        return;
      }
      const at = ORDER.indexOf(op.phase);
      const next = op.phase === "recovering" ? "rolledBack" : ORDER[at + 1] ?? null;
      if (!next) return;
      const kept = op.phase === "draining" ? op.sessions : null;
      op = { ...build(next, Date.parse(op.startedAt ?? iso(now)), Date.parse(op.deadline ?? iso(now)), now), ...(kept && next === "snapshotting" ? { sessions: kept } : {}) };
      changed();
      if (next === "completed" || next === "rolledBack") notice("finished", { phase: next });
      else timer = setTimeout(advance, 4_000);
    };
    const receipt = (requestId: string, body: unknown, make: () => unknown) => {
      const key = JSON.stringify(body);
      const prev = receipts.get(requestId);
      if (prev) {
        if (prev.body !== key) throw Object.assign(new Error("maintenance_request_conflict"), { code: "maintenance_request_conflict" });
        return prev.receipt;
      }
      const r = make();
      receipts.set(requestId, { body: key, receipt: r });
      return r;
    };
    const refuse = (status: number, code: string, message: string, operationId?: string) => ({ ok: false as const, error: { status, code, message, ...(operationId ? { operationId } : {}) } });
    return {
      async hostMaintenance() {
        reads++;
        if ((mode === "down" || q().has("maintDown")) && reads > 1) throw new Error("connect ECONNREFUSED 127.0.0.1:24270");
        return snapshot();
      },
      async hostMaintenanceStart(request) {
        if (op && !TERMINAL_PHASES.has(op.phase)) return refuse(409, "maintenance_in_progress", "an operation is active", op.operationId);
        const plan = plans.find((p) => p.planId === request.planId);
        if (!plan) return refuse(404, "maintenance_plan_unavailable", "plan");
        const value = receipt(request.requestId, request, () => {
          const now = Date.now();
          revision++;
          op = build("preparing", now, request.deadline ? Date.parse(request.deadline) : now + 10 * 60_000, now);
          op = { ...op, toVersion: plan.toVersion, mode: plan.mode };
          notice("started");
          timer = setTimeout(advance, 1_500);
          return { requestId: request.requestId, operationId: op.operationId, revision, phase: op.phase };
        });
        changed();
        return { ok: true as const, value: value as never };
      },
      async hostMaintenanceCommand(operationId, command) {
        if (!op || op.operationId !== operationId) return refuse(404, "not_found", "operation");
        if (command.expectedRevision !== op.revision) return refuse(409, "maintenance_revision_conflict", "stale revision");
        const value = receipt(command.requestId, command, () => {
          const now = Date.now();
          if (command.action === "extendWait") op = {
            ...op!, deadline: command.deadline, abortDeadline: iso(Date.parse(command.deadline) + 5 * 60_000),
          };
          else if (command.action === "interruptAgent") {
            const t = command.target;
            op = { ...op!, sessions: op!.sessions.map((s) => (s.sessionId === t.sessionId && s.turnId === t.turnId ? { ...s, blockingReason: null, status: "held", turnId: null, allowedActions: [] } : s)) };
          } else if (command.action === "forceRelease") {
            if (timer) clearTimeout(timer);
            op = { ...op!, emergencyRelease: "ownerForceRelease" };
            timer = setTimeout(() => {
              if (!op || op.operationId !== operationId) return;
              const before = op.phase;
              const phase = before === "recovering" ? "releasedUnverified"
                : ["preparing", "draining", "snapshotting"].includes(before) ? "cancelled" : "completed";
              const finished = iso(Date.now());
              op = { ...op, phase, abortDeadline: null, finishedAt: finished,
                daemonRelease: { backend: null, phase: before, reason: "ownerSelected", at: finished } };
              changed();
              notice("finished", { phase });
            }, 1_000);
          } else if (command.action === "cancel" || command.action === "abort") {
            if (timer) clearTimeout(timer);
            const after = ["applying", "verifying", "restoring"].includes(op!.phase);
            op = after ? { ...build("recovering", Date.parse(op!.startedAt ?? iso(now)), Date.parse(op!.deadline ?? iso(now)), now) } : { ...build("cancelled", Date.parse(op!.startedAt ?? iso(now)), Date.parse(op!.deadline ?? iso(now)), now), finishedAt: iso(now) };
            if (after) timer = setTimeout(advance, 4_000);
            else notice("finished", { phase: "cancelled" });
          }
          return { requestId: command.requestId, operationId, revision: revision + 1, phase: op!.phase };
        });
        changed();
        return { ok: true as const, value: value as never };
      },
      async hostMaintenanceGrant(sessionId, change) {
        seedGrants();
        const g = grants.find((x) => x.sessionId === sessionId);
        if ((g?.revision ?? 0) !== change.expectedRevision) return refuse(409, "maintenance_revision_conflict", "stale grant");
        const next = { hostId: "local", sessionId, revision: change.expectedRevision + 1, permissions: [...change.permissions] };
        if (g) Object.assign(g, next);
        else grants.push(next);
        changed();
        return { ok: true as const, value: next };
      },
    };
  },
};
