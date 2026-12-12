// Settings → 后端更新 → 维护升级 (owner 2026-12-10, cutex maintenance-mode-v1): the host's maintenance operation as one
// card — the step it is on, from → to, who started it, the wait deadline; per agent what it still waits for, since when,
// and what was released / is still held — with 继续等, 打断它 (one confirmation: the agent sees its turn interrupted) and
// 取消升级 (no confirmation: memory feedback-confirm-only-irreversible). A disabled action says why. With no operation
// running: start one on a verified plan, and the per-agent maintenance permissions (owner only). Shown while the daemon
// restarts, from the last snapshot read.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { AllowedAction, HostMaintenance, MaintenancePermission, MaintenanceBlocker, MaintenanceGrant, MaintenanceOperation, MaintenancePlan, MaintenanceSession } from "../../../../shared/hostMaintenance";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { EmptyState, InfoTip, Loading, Notice, Section, SettingsGroup } from "../../components/settings/Form";
import { settingsAnchorId } from "../../lib/settingsNav";
import { Tag } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import { confirmDialog } from "../../lib/contextMenu";
import { useHostData } from "../../lib/useHostScope";
import { useSettingsHost } from "../../lib/settingsHost";
import { formatAt, formatWhen, useNow } from "../../lib/time";
import { knownOr, messageWithCode } from "../../lib/unknownCode";
import { actionOf, cancelKind, DRAIN_CHOICES, interruptOf, isActive, nextDeadline, newRequestId, orderedSessions, shortSha, startBlock, startDeadline, STEPS, stepStates, togglePermission, totalsOf, TURN_END_RUNTIMES } from "./model";
import { MAINTENANCE_ANCHOR } from "./open";
import { changeMaintenanceGrant, commandMaintenance, EMPTY_MAINTENANCE, startMaintenance, useMaintenanceStore, type ActionOutcome } from "./store";

type T = ReturnType<typeof useI18n>["t"];
const unix = (iso: string | null) => (iso ? Math.floor(Date.parse(iso) / 1000) : null);

function Code({ code }: { code: string }) {
  const { t } = useI18n();
  return <span className="font-mono text-caption text-subtle">{t("host-maintenance.code", { code })}</span>;
}

/** Why an action cannot be used (its code kept when this app has no words for it). */
function disabledReason(t: T, a: AllowedAction | null): string | null {
  if (!a || a.enabled) return null;
  return knownOr(t, "host-maintenance.disabled", a.reasonCode ?? "unknown", "host-maintenance.disabled.other");
}

const PHASE_TONE: Record<string, "ok" | "attention" | "neutral" | "danger" | "accent"> = { completed: "ok", rolledBack: "attention", cancelled: "neutral", recovering: "danger" };

export function MaintenanceSection() {
  const hostId = useSettingsHost();
  const { t } = useI18n();
  const s = useMaintenanceStore((st) => st.byHost[hostId] ?? EMPTY_MAINTENANCE);
  const now = useNow(isActive(s.snapshot?.operation));
  if (s.snapshot === null) return null;
  const title = t("host-maintenance.title");
  if (s.snapshot === undefined) {
    return (
      <Section id={settingsAnchorId(MAINTENANCE_ANCHOR)} title={title} info={t("host-maintenance.info")}>
        {s.error ? <Notice tone="warn">{t("host-maintenance.readFailed", { error: s.error })}</Notice> : <Loading rows={2} />}
      </Section>
    );
  }
  const m = s.snapshot;
  return (
    <div data-host-maintenance="" data-phase={m.operation?.phase ?? ""}>
      <Section id={settingsAnchorId(MAINTENANCE_ANCHOR)} title={title} info={t("host-maintenance.info")}>
        {s.error && (
          <Notice tone="warn">
            <span data-host-maintenance-stale="">{t("host-maintenance.stale", { at: s.readAt ? formatAt(Math.floor(s.readAt / 1000), now) : "" })}</span>
          </Notice>
        )}
        {m.health !== "available" && (
          <Notice tone="warn">
            {knownOr(t, "host-maintenance.health", m.health, "host-maintenance.health.other")}
          </Notice>
        )}
        {m.operation ? <OperationCard hostId={hostId} op={m.operation} now={now} /> : null}
        {!isActive(m.operation) && <StartPanel hostId={hostId} m={m} />}
      </Section>
      {m.grants !== null && <GrantsSection hostId={hostId} m={m} />}
    </div>
  );
}

/** The result of the last action on the card: refused (words + code) or not confirmed (retry the same request). */
function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ key: string; outcome: Extract<ActionOutcome, { ok: false }>; retry(): void } | null>(null);
  const run = async (key: string, send: () => Promise<ActionOutcome>) => {
    setBusy(key);
    setFailed(null);
    const out = await send();
    setBusy(null);
    if (!out.ok) setFailed({ key, outcome: out, retry: () => void run(key, send) });
  };
  return { busy, failed, run, clear: () => setFailed(null) };
}

function ActionError({ action }: { action: ReturnType<typeof useAction> }) {
  const { t } = useI18n();
  const f = action.failed;
  if (!f) return null;
  const e = f.outcome.error;
  const known = knownOr(t, "host-maintenance.error", e.code, "host-maintenance.error.other");
  return (
    <p className="text-meta text-danger" role="alert" data-host-maintenance-error={e.code}>
      {f.outcome.uncertain ? t("host-maintenance.uncertain", { error: e.message }) : messageWithCode(t, known === e.code ? e.message : known, e.code)}{" "}
      {f.outcome.uncertain && (
        <button type="button" className={`${btn({ size: "sm" })} align-middle`} onClick={f.retry} data-host-maintenance-retry="">
          {t("host-maintenance.retry")}
        </button>
      )}
    </p>
  );
}

function OperationCard({ hostId, op, now }: { hostId: string; op: MaintenanceOperation; now: number }) {
  const { t, locale } = useI18n();
  const action = useAction();
  const active = isActive(op);
  const totals = totalsOf(op);
  const steps = stepStates(op.phase);
  const extend = actionOf(op.allowedActions, "extendWait");
  const cancel = actionOf(op.allowedActions, "cancel");
  const deadline = unix(op.deadline);
  const readiness = unix(op.readinessDeadline);
  const late = deadline !== null && deadline * 1000 < now;
  const actor = op.actor ? (op.actor.kind === "owner" ? t("host-maintenance.actor.owner") : op.actor.displayName ?? op.actor.id ?? op.actor.kind) : null;
  const mode = op.mode ? knownOr(t, "host-maintenance.mode", op.mode, "host-maintenance.mode.other") : null;
  const send = (key: string, body: Parameters<typeof commandMaintenance>[2]) => action.run(key, () => commandMaintenance(hostId, op.operationId, body));
  const sessions = orderedSessions(op.sessions);
  const blockers = op.blockers.filter((b) => b.kind !== "session");
  return (
    <div className="space-y-3" data-host-maintenance-operation={op.operationId}>
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone={PHASE_TONE[op.phase] ?? (active ? "accent" : "neutral")} data-host-maintenance-phase={op.phase}>
          {active && op.phase !== "recovering" && <Icon name="loading" size="xs" className="animate-spin" />}
          {knownOr(t, "host-maintenance.phase", op.phase, "host-maintenance.phase.other")}
        </Tag>
        <span className="text-ui font-semibold text-foreground">{t("host-maintenance.fromTo", { from: op.fromVersion ?? "?", to: op.toVersion ?? "?" })}</span>
        {mode && <span className="text-meta text-muted">{mode}</span>}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-meta">
        {actor && (
          <>
            <dt className="text-subtle">{t("host-maintenance.startedBy")}</dt>
            <dd className="text-foreground">{actor}{op.startedAt ? ` · ${formatWhen(unix(op.startedAt)!, now, locale)}` : ""}</dd>
          </>
        )}
        {active && deadline !== null && (op.phase === "preparing" || op.phase === "draining") && (
          <>
            <dt className="text-subtle">{t("host-maintenance.deadline")}</dt>
            <dd className={late ? "text-warn-text" : "text-foreground"} data-host-maintenance-deadline="">
              {late ? t("host-maintenance.deadlinePassed", { at: formatAt(deadline, now) }) : t("host-maintenance.deadlineAt", { at: formatAt(deadline, now), min: Math.max(1, Math.round((deadline * 1000 - now) / 60_000)) })}
              <InfoTip>{t("host-maintenance.deadlineInfo")}</InfoTip>
            </dd>
          </>
        )}
        {active && readiness !== null && (op.phase === "restoring" || op.phase === "releasing") && (
          <>
            <dt className="text-subtle">{t("host-maintenance.readiness")}</dt>
            <dd className="text-foreground">{t("host-maintenance.readinessAt", { at: formatAt(readiness, now) })}<InfoTip>{t("host-maintenance.readinessInfo")}</InfoTip></dd>
          </>
        )}
        {op.finishedAt && (
          <>
            <dt className="text-subtle">{t("host-maintenance.finishedAt")}</dt>
            <dd className="text-foreground">{formatWhen(unix(op.finishedAt)!, now, locale)}</dd>
          </>
        )}
        {op.rollbackState !== "none" && (
          <>
            <dt className="text-subtle">{t("host-maintenance.rollback")}</dt>
            <dd className={op.rollbackState === "failed" ? "text-danger" : "text-foreground"} data-host-maintenance-rollback={op.rollbackState}>{knownOr(t, "host-maintenance.rollbackState", op.rollbackState, "host-maintenance.rollbackState.other")}</dd>
          </>
        )}
      </dl>
      {op.phase === "recovering" || op.phase === "rolledBack" || op.phase === "cancelled" ? (
        <p className="text-meta text-muted" data-host-maintenance-outcome="">{knownOr(t, "host-maintenance.outcome", op.phase, "host-maintenance.outcome.other")}</p>
      ) : (
        <ol className="flex flex-wrap gap-1" aria-label={t("host-maintenance.steps")} data-host-maintenance-steps="">
          {STEPS.map((step) => (
            <li key={step} data-step={step} data-state={steps[step]} className={`flex items-center gap-1 rounded-chip border px-1.5 py-0.5 text-caption ${steps[step] === "current" ? "border-accent bg-accent/10 text-foreground" : steps[step] === "done" ? "border-border text-muted" : "border-border text-subtle"}`}>
              {steps[step] === "done" && <Icon name="ok" size="xs" className="text-ok" />}
              {t(STEP_KEY[step])}
            </li>
          ))}
        </ol>
      )}
      {op.sessions.length > 0 && (
        <p className="text-meta text-muted" data-host-maintenance-totals="">
          {t("host-maintenance.totals", { n: totals.agents, blocking: totals.blocking, released: totals.released, pending: totals.pending })}
          {totals.expired > 0 && t("host-maintenance.totalsExpired", { n: totals.expired })}
          {totals.transferred > 0 && t("host-maintenance.totalsTransferred", { n: totals.transferred })}
          <InfoTip>{t("host-maintenance.totalsInfo")}</InfoTip>
        </p>
      )}
      {blockers.length > 0 && <Blockers blockers={blockers} now={now} />}
      {(extend || cancel) && active && (
        <div className="flex flex-wrap items-center gap-2">
          {extend && (
            <ReasonButton reason={disabledReason(t, extend)} className={`${btn({ size: "sm" })} aria-disabled:opacity-50`} disabled={action.busy !== null} data-host-maintenance-extend="" onClick={() => void send("extend", { requestId: newRequestId(), expectedRevision: op.revision, action: "extendWait", deadline: nextDeadline(op.deadline, Date.now()) })}>
              {action.busy === "extend" && <Icon name="loading" size="xs" className="animate-spin" />}
              {t("host-maintenance.extend")}
            </ReasonButton>
          )}
          {cancel && (
            <ReasonButton reason={disabledReason(t, cancel)} className={`${btn({ size: "sm", danger: true })} aria-disabled:opacity-50`} disabled={action.busy !== null} data-host-maintenance-cancel={cancelKind(op.phase)} onClick={() => void send("cancel", { requestId: newRequestId(), expectedRevision: op.revision, action: "cancel" })}>
              {action.busy === "cancel" && <Icon name="loading" size="xs" className="animate-spin" />}
              {t(cancelKind(op.phase) === "rollback" ? "host-maintenance.cancelRollback" : "host-maintenance.cancel")}
            </ReasonButton>
          )}
          {cancel && <InfoTip>{t(cancelKind(op.phase) === "rollback" ? "host-maintenance.cancelRollbackInfo" : "host-maintenance.cancelInfo")}</InfoTip>}
        </div>
      )}
      <ActionError action={action} />
      {sessions.length > 0 && (
        <ul className="divide-y divide-border rounded-inner border border-border" data-host-maintenance-sessions="">
          {sessions.map((row) => (
            <SessionRow key={row.sessionId} hostId={hostId} op={op} row={row} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}

const STEP_KEY: Record<(typeof STEPS)[number], MessageKey> = {
  preparing: "host-maintenance.phase.preparing",
  draining: "host-maintenance.phase.draining",
  snapshotting: "host-maintenance.phase.snapshotting",
  applying: "host-maintenance.phase.applying",
  verifying: "host-maintenance.phase.verifying",
  restoring: "host-maintenance.phase.restoring",
  releasing: "host-maintenance.phase.releasing",
  completed: "host-maintenance.phase.completed",
};

const STATUS_TONE: Record<string, "ok" | "attention" | "neutral" | "danger" | "accent"> = { ready: "ok", held: "neutral", waitingForTurn: "attention", restoring: "accent", unavailable: "danger", offline: "neutral" };

function runtimeLabel(t: T, runtime: string | null): string | null {
  return runtime ? knownOr(t, "host-maintenance.runtime", runtime, "host-maintenance.runtime.other") : null;
}

function SessionRow({ hostId, op, row, now }: { hostId: string; op: MaintenanceOperation; row: MaintenanceSession; now: number }) {
  const { t, locale } = useI18n();
  const action = useAction();
  const interrupt = interruptOf(op, row);
  const name = row.name ?? row.sessionId;
  const since = unix(row.blockedSince);
  const next = unix(row.nextDeadline);
  const d = row.delivery;
  const target = interrupt?.target ?? (row.turnId && row.generation !== null ? { sessionId: row.sessionId, generation: row.generation, turnId: row.turnId } : null);
  const reason = disabledReason(t, interrupt) ?? (interrupt && !target ? t("host-maintenance.disabled.active_turn_required") : null);
  const doInterrupt = async () => {
    if (!target) return;
    const ok = await confirmDialog(t("host-maintenance.interruptConfirm", { name }), true, { ok: t("host-maintenance.interrupt"), cancel: t("host-maintenance.interruptBack") });
    if (ok) await action.run("interrupt", () => commandMaintenance(hostId, op.operationId, { requestId: newRequestId(), expectedRevision: op.revision, action: "interruptAgent", target }));
  };
  return (
    <li className="space-y-1 px-3 py-2 text-meta" data-host-maintenance-session={row.sessionId} data-status={row.status} data-blocking={row.blockingReason ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 truncate font-medium text-foreground">{name}</span>
        {runtimeLabel(t, row.runtime) && <span className="text-subtle">{runtimeLabel(t, row.runtime)}</span>}
        <Tag tone={STATUS_TONE[row.status] ?? "neutral"}>{knownOr(t, "host-maintenance.status", row.status, "host-maintenance.status.other")}</Tag>
        <span className="ml-auto flex items-center gap-2 text-subtle tabular-nums" data-host-maintenance-delivery="">
          {t("host-maintenance.delivery", { released: d.released, pending: d.pending })}
          {d.expired > 0 && <span>{t("host-maintenance.deliveryExpired", { n: d.expired })}</span>}
          {d.transferred > 0 && <span>{t("host-maintenance.deliveryTransferred", { n: d.transferred })}</span>}
        </span>
      </div>
      {row.blockingReason && (
        <div className="flex flex-wrap items-center gap-2">
          <Icon name="warning" size="xs" className="text-warn-text" />
          <span className="text-foreground">{knownOr(t, "host-maintenance.blocking", row.blockingReason, "host-maintenance.blocking.other")}</span>
          {row.blockingReason === "turn_end_only" && row.runtime && TURN_END_RUNTIMES.has(row.runtime) && <InfoTip>{t("host-maintenance.turnEndInfo", { runtime: runtimeLabel(t, row.runtime) ?? row.runtime })}</InfoTip>}
          {since !== null && <span className="text-subtle">{t("host-maintenance.since", { when: formatWhen(since, now, locale) })}</span>}
          {next !== null && <span className="text-subtle">{t("host-maintenance.nextDeadline", { at: formatAt(next, now) })}</span>}
          {interrupt && (
            <ReasonButton reason={reason} className={`${btn({ size: "sm" })} ml-auto aria-disabled:opacity-50`} disabled={action.busy !== null} data-host-maintenance-interrupt={row.sessionId} onClick={() => void doInterrupt()}>
              {action.busy && <Icon name="loading" size="xs" className="animate-spin" />}
              {t("host-maintenance.interrupt")}
            </ReasonButton>
          )}
        </div>
      )}
      <ActionError action={action} />
    </li>
  );
}

function Blockers({ blockers, now }: { blockers: readonly MaintenanceBlocker[]; now: number }) {
  const { t, locale } = useI18n();
  return (
    <ul className="space-y-1 rounded-inner border border-border px-3 py-2 text-meta" data-host-maintenance-blockers="">
      {blockers.map((b, i) => (
        <li key={`${b.kind}:${b.reasonCode}:${i}`} className="flex flex-wrap items-center gap-2" data-blocker-kind={b.kind} data-blocker-reason={b.reasonCode}>
          <Icon name="warning" size="xs" className="text-warn-text" />
          <span className="text-subtle">{knownOr(t, "host-maintenance.blockerKind", b.kind, "host-maintenance.blockerKind.other")}</span>
          <span className="text-foreground">{knownOr(t, "host-maintenance.blocking", b.reasonCode, "host-maintenance.blocking.other")}</span>
          {b.toolName && <span className="font-mono text-caption">{b.toolName}</span>}
          {b.pid !== null && <span className="font-mono text-caption">{t("host-maintenance.pid", { pid: b.pid, image: b.image ?? "" })}</span>}
          {b.paths.length > 0 && <InfoTip>{b.paths.join("\n")}</InfoTip>}
          {b.firstSeenAt && <span className="text-subtle">{t("host-maintenance.since", { when: formatWhen(unix(b.firstSeenAt)!, now, locale) })}</span>}
        </li>
      ))}
    </ul>
  );
}

function StartPanel({ hostId, m }: { hostId: string; m: HostMaintenance }) {
  const { t } = useI18n();
  const action = useAction();
  const [planId, setPlanId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number>(DRAIN_CHOICES[0]);
  const plan = m.plans.find((p) => p.planId === planId) ?? m.plans[0] ?? null;
  const block = startBlock(m, plan);
  const reason = block ? (block === "health" ? knownOr(t, "host-maintenance.health", m.health, "host-maintenance.health.other") : t(START_BLOCK[block])) : null;
  const start = () => {
    if (!plan?.fromBackend) return;
    const body = { requestId: newRequestId(), planId: plan.planId, expectedBackend: plan.fromBackend, mode: plan.mode, ...(startDeadline(minutes, Date.now()) ? { deadline: startDeadline(minutes, Date.now())! } : {}) };
    void action.run("start", () => startMaintenance(hostId, body));
  };
  return (
    <div className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0" data-host-maintenance-start="">
      <p className="text-meta text-muted">{t("host-maintenance.start.lead")}</p>
      {m.plans.length === 0 ? (
        <EmptyState>{t("host-maintenance.start.noPlans")}</EmptyState>
      ) : (
        <div className="space-y-1" role="radiogroup" aria-label={t("host-maintenance.start.plans")}>
          {m.plans.map((p) => (
            <PlanRow key={p.planId} plan={p} on={p.planId === plan?.planId} onPick={() => setPlanId(p.planId)} />
          ))}
        </div>
      )}
      <SettingsGroup agents="now" source="host">
      <label className="flex flex-wrap items-center gap-2 text-meta text-muted">
        {t("host-maintenance.start.wait")}
        <select className="rounded-inner border border-border bg-background px-1.5 py-0.5 text-meta text-foreground" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} data-host-maintenance-wait="">
          {DRAIN_CHOICES.map((n) => (
            <option key={n} value={n}>{t("host-maintenance.start.minutes", { n })}</option>
          ))}
        </select>
        <InfoTip>{t("host-maintenance.deadlineInfo")}</InfoTip>
      </label>
      </SettingsGroup>
      <div className="flex flex-wrap items-center gap-2">
        <ReasonButton reason={reason} className={`${btn({ variant: "primary", size: "sm" })} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`} disabled={action.busy !== null} data-host-maintenance-start-button="" onClick={start}>
          {action.busy === "start" && <Icon name="loading" size="xs" className="animate-spin" />}
          {t("host-maintenance.start.button")}
        </ReasonButton>
        <span className="text-caption text-subtle">{t("host-maintenance.start.after")}</span>
      </div>
      <ActionError action={action} />
    </div>
  );
}

const START_BLOCK: Record<"active" | "noPlan" | "noBackend", MessageKey> = {
  active: "host-maintenance.start.blocked.active",
  noPlan: "host-maintenance.start.blocked.noPlan",
  noBackend: "host-maintenance.start.blocked.noBackend",
};

function PlanRow({ plan, on, onPick }: { plan: MaintenancePlan; on: boolean; onPick(): void }) {
  const { t } = useI18n();
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} data-host-maintenance-plan={plan.planId} className={`flex w-full items-center gap-2 rounded-inner border px-2.5 py-1.5 text-left text-meta ${on ? "border-accent bg-accent/5" : "border-border hover:bg-hover"}`}>
      <span aria-hidden className={`size-3 shrink-0 rounded-full border-2 ${on ? "border-accent bg-accent" : "border-border"}`} />
      <span className="font-medium text-foreground">{t("host-maintenance.fromTo", { from: plan.fromVersion ?? "?", to: plan.toVersion ?? "?" })}</span>
      <span className="text-muted">{knownOr(t, "host-maintenance.mode", plan.mode, "host-maintenance.mode.other")}</span>
      {plan.toBackend && <span className="ml-auto font-mono text-caption text-subtle">{shortSha(plan.toBackend)}</span>}
    </button>
  );
}

const PERMS = ["maintenance.start", "maintenance.interrupt", "maintenance.cancel"] as const;
const PERM_KEY: Record<(typeof PERMS)[number], MessageKey> = {
  "maintenance.start": "host-maintenance.perm.start",
  "maintenance.interrupt": "host-maintenance.perm.interrupt",
  "maintenance.cancel": "host-maintenance.perm.cancel",
};

/** 智能体的维护权限: grant / revoke per session (exact session; a new Director does not inherit). */
function GrantsSection({ hostId, m }: { hostId: string; m: HostMaintenance }) {
  const { t } = useI18n();
  const data = useHostData(hostId);
  const agents = data?.sidebar?.active ?? [];
  const nameOf = (id: string) => agents.find((a) => a.cutexSessionId === id)?.displayName ?? m.operation?.sessions.find((s) => s.sessionId === id)?.name ?? id;
  const [adding, setAdding] = useState("");
  const grants = (m.grants ?? []).filter((g) => g.permissions.length > 0);
  const candidates = agents.filter((a) => !grants.some((g) => g.sessionId === a.cutexSessionId));
  return (
    <Section
      title={t("host-maintenance.grants.title")}
      info={t("host-maintenance.grants.info")}
      tools={[
        { name: "host_maintenance_status", desc: t("host-maintenance.tool.status") },
        { name: "host_maintenance_start", desc: t("host-maintenance.tool.start") },
        { name: "host_maintenance_command", desc: t("host-maintenance.tool.command") },
      ]}
    >
      <div className="space-y-2" data-host-maintenance-grants="">
        {grants.length === 0 && <p className="text-meta text-subtle">{t("host-maintenance.grants.none")}</p>}
        {grants.map((g) => (
          <GrantRow key={g.sessionId} hostId={hostId} grant={g} name={nameOf(g.sessionId)} />
        ))}
        {candidates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-meta">
            <SettingsGroup agents="none" source="host" navigation>
            <select className="min-w-40 rounded-inner border border-border bg-background px-1.5 py-0.5 text-meta" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label={t("host-maintenance.grants.pick")} data-host-maintenance-grant-pick="">
              <option value="">{t("host-maintenance.grants.pick")}</option>
              {candidates.map((a) => (
                <option key={a.cutexSessionId} value={a.cutexSessionId}>{a.displayName}</option>
              ))}
            </select>
            </SettingsGroup>
            {adding && <GrantRow hostId={hostId} grant={{ hostId, sessionId: adding, revision: 0, permissions: [] }} name={nameOf(adding)} fresh onDone={() => setAdding("")} />}
          </div>
        )}
      </div>
    </Section>
  );
}

function GrantRow({ hostId, grant, name, fresh, onDone }: { hostId: string; grant: MaintenanceGrant; name: string; fresh?: boolean; onDone?(): void }) {
  const { t } = useI18n();
  const action = useAction();
  const save = (permissions: MaintenancePermission[]) =>
    void action.run("grant", async () => {
      const out = await changeMaintenanceGrant(hostId, grant.sessionId, { expectedRevision: grant.revision, permissions });
      if (out.ok) onDone?.();
      return out;
    });
  const has = (p: string) => grant.permissions.includes(p);
  return (
    <SettingsGroup agents="now" source="host">
    <div className={fresh ? "flex flex-wrap items-center gap-2" : "flex flex-wrap items-center gap-3 text-meta"} data-host-maintenance-grant={grant.sessionId}>
      {!fresh && <span className="min-w-0 truncate font-medium text-foreground">{name}</span>}
      {PERMS.map((p) => (
        <label key={p} className="flex items-center gap-1 text-meta text-muted">
          <input type="checkbox" checked={has(p)} disabled={action.busy !== null} onChange={(e) => save(togglePermission(grant.permissions, p, e.target.checked))} data-perm={p} />
          {t(PERM_KEY[p])}
        </label>
      ))}
      {!fresh && (
        <button type="button" className={`${btn({ size: "sm" })} ml-auto`} disabled={action.busy !== null} onClick={() => save([])} data-host-maintenance-revoke={grant.sessionId}>
          {t("host-maintenance.grants.revoke")}
        </button>
      )}
      <ActionError action={action} />
    </div>
    </SettingsGroup>
  );
}

