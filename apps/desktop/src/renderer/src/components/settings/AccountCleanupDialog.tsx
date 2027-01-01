import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@cutex-desktop/ui-icons";
import type { CleanupError, CleanupMember, CleanupPlan, CleanupPreview, CleanupStep, CleanupTarget } from "../../../../shared/accountCleanup";
import { apiFor } from "../../bridge";
import { useI18n, type MessageKey } from "../../i18n";
import { accountCleanupFlow, type CleanupView } from "../../lib/accountCleanup";
import { dialogNative } from "../../lib/dialogShell";
import { useTrackOverlay } from "../../lib/openOverlays";
import { useOwnerDocument } from "../../lib/ownerContext";
import { hostLabel } from "../../lib/stopIdle";
import { closeSettingsShelf } from "../../lib/settingsShelf";
import { useTargetSelect, useTargetSidebar } from "../../lib/targetHost";
import { knownCode, knownOr, messageWithCode } from "../../lib/unknownCode";
import { btn } from "../Button";
import { ReasonButton } from "../ReasonButton";
import { Tag } from "../Tag";

export interface CleanupDialogTarget {
  hostId: string;
  profileId: string;
  name: string;
  profiles: { id: string; name: string }[];
  onRemoved(): void;
}
type T = ReturnType<typeof useI18n>["t"];
type ProjectName = (id: string) => string;
const primary = btn({ variant: "primary", wrap: true });

function problem(t: T, error: CleanupError) {
  const text = knownCode("accountCleanup.error", error.code)
    ? knownOr(t, "accountCleanup.error", error.code, "accountCleanup.unknownCode") : error.message;
  return messageWithCode(t, text, error.code);
}

function Rows({ label, rows, tone = "neutral", latest = false }: {
  label: string; rows: ReactNode[]; tone?: "neutral" | "warning" | "danger"; latest?: boolean;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  if (!rows.length) return null;
  const color = tone === "danger" ? "text-danger-text" : tone === "warning" ? "text-warn-text" : "text-foreground";
  const shown = expanded ? rows : latest ? rows.slice(-5) : rows.slice(0, 4);
  return <section className="min-w-0">
    <h3 className={`mb-1 flex items-center gap-1.5 font-semibold ${color}`}>{label}<span className="font-normal text-subtle">{rows.length}</span></h3>
    <ul className="divide-y divide-border rounded-card border border-border bg-background px-3">
      {shown.map((row, i) => <li className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-meta" key={i}>{row}</li>)}
    </ul>
    {rows.length > (latest ? 5 : 4) && <button type="button" aria-expanded={expanded} className="mt-1 text-meta text-accent hover:underline" onClick={() => setExpanded(!expanded)}>
      {expanded ? t("accountCleanup.less") : t("accountCleanup.more", { count: rows.length })}
    </button>}
  </section>;
}

function Pair({ name, children, warn }: { name: string; children: ReactNode; warn?: boolean }) {
  return <><span className="min-w-0 grow font-medium">{name}</span>
    <span className={warn ? "text-warn-text" : "text-muted"}>{children}</span></>;
}

function Warning({ title, children }: { title: string; children: ReactNode }) {
  return <div role="alert" className="flex items-start gap-2 rounded-card border border-warn/50 bg-warn/10 px-3 py-2 text-warn-text">
    <Icon name="warning" size="sm" className="mt-0.5 shrink-0" />
    <div className="min-w-0"><strong>{title}</strong>{children}</div>
  </div>;
}

function activeChange(t: T, plan: CleanupPlan, target: CleanupDialogTarget) {
  const s = plan.settings;
  const fallback = target.profiles.find((p) => p.id === s.activeAccountFallbackId)?.name ?? s.activeAccountFallbackId;
  return s.clearsActiveAccount && (fallback ? t("accountCleanup.fallback", { name: fallback }) : t("accountCleanup.clear"));
}

function settings(t: T, plan: CleanupPlan, target: CleanupDialogTarget) {
  const s = plan.settings;
  return [
    plan.resetCreditSchedule && t("accountCleanup.schedule"),
    s.clearQuickChatDefault && t("accountCleanup.quick"),
    s.removeNewSessionDefaults && t("accountCleanup.session"),
    s.clearLastQuickRunProfile && t("accountCleanup.last"),
    ...s.clearQuickRunDirectories.map((dir) => t("accountCleanup.dir") + " · " + dir),
    !s.clearDefaultProfile && activeChange(t, plan, target),
  ].filter(Boolean);
}

function Review({ preview, target, project }: { preview: CleanupPreview; target: CleanupDialogTarget; project: ProjectName }) {
  const { t } = useI18n();
  const { plan, previewError } = preview;
  const { members, delegations, projectGrants, assistantGrants } = plan;
  const blockers = members.filter((m) => m.blocker);
  const archived = members.filter((m) => m.actions.includes("archive"));
  const offline = members.filter((m) => m.actions.includes("takeOffline") && !m.actions.includes("archive"));
  const interrupted = members.filter((m) => m.actions.includes("interruptTurn"));
  const opened = projectGrants.filter((g) => g.unrestrictedAfterRemoval || (g.removesExplicitAccess && g.accessAfterRemoval === "unrestricted"));
  const member = (m: CleanupMember) => (m.name || m.sessionId) + (m.visible ? "" : " · " + t("accountCleanup.hidden"));
  const name = (id: string) => members.find((m) => m.sessionId === id)?.name || id;
  const actionName = (action: string) => knownOr(t, "accountCleanup.step", action, "accountCleanup.unknownCode");
  const actionRow = (m: CleanupMember) => {
    const interrupt = m.actions.includes("interruptTurn");
    const keep = !m.actions.includes("archive");
    const words = interrupt ? t(keep ? "accountCleanup.keepRun" : "accountCleanup.run") :
      t(keep ? "accountCleanup.offlineOnly" : m.actions.includes("takeOffline") ? "accountCleanup.idle" : "accountCleanup.offlineNow");
    const extra = m.actions.filter((a) => !["interruptTurn", "archive", "takeOffline"].includes(a));
    return <Pair name={member(m)} warn={interrupt}>{[words, ...extra.map(actionName)].join(" · ")}</Pair>;
  };
  return <>
    <div>
      <p className="font-medium">{t("accountCleanup.warning")}</p>
      <p className="mt-1 text-meta text-muted">{t("accountCleanup.locking")}</p>
    </div>
    {previewError && <p role="alert" className="text-danger-text">{problem(t, previewError)}</p>}
    {plan.settings.clearDefaultProfile && <Warning title={t("accountCleanup.defaultTitle")}>
      <p data-cleanup-default="" className="mt-0.5 text-meta">{t("accountCleanup.defaultHelp")}</p>
      {plan.settings.clearsActiveAccount && <p className="mt-1 font-medium">{activeChange(t, plan, target)}</p>}
    </Warning>}
    {!!opened.length && <Warning title={t("accountCleanup.unlock")}>
      <p className="mt-0.5 text-meta">{t("accountCleanup.unlockHelp")}</p>
      <p data-unrestricted="" className="mt-1 font-medium">{opened.map((g) => project(g.projectId)).join(" · ")}</p>
    </Warning>}
    <Rows label={t("accountCleanup.blocked")} tone="danger" rows={blockers.map((m) =>
      <Pair name={member(m)}><span className="text-danger-text">{knownOr(t, "accountCleanup.block", m.blocker, "accountCleanup.unknownCode")}</span>
        {!!m.activeSideChats.length && <span className="block">{t("accountCleanup.sideChats")} · {m.activeSideChats.join(", ")}</span>}</Pair>)} />
    {!preview.ready && !blockers.length && !previewError && <p role="alert" className="text-danger-text">{t("accountCleanup.blockedReason")}</p>}
    {!!interrupted.length && <p className="text-meta text-warn-text"><strong>{t("accountCleanup.interrupt", { count: interrupted.length })}</strong> · {interrupted.map(member).join(" · ")}</p>}
    <Rows label={t("accountCleanup.archive")} rows={archived.map(actionRow)} />
    <Rows label={t("accountCleanup.offline")} rows={offline.map(actionRow)} />
    <Rows label={t("accountCleanup.archived")} rows={members.filter((m) => !m.blocker && m.state === "archived").map(member)} />
    <Rows label={t("accountCleanup.other")} rows={members.filter((m) => !m.blocker && m.state !== "archived" && !archived.includes(m) && !offline.includes(m))
      .map((m) => <Pair name={member(m)}>{[knownOr(t, "accountCleanup.state", m.state, "accountCleanup.unknownCode"), ...m.actions.map(actionName)].join(" · ")}</Pair>)} />
    {!members.length && <p className="text-meta text-muted">{t("accountCleanup.none")}</p>}
    <Rows label={t("accountCleanup.grants")} rows={[
      ...projectGrants.map((g) => <Pair name={t("accountCleanup.project") + " · " + project(g.projectId)} warn={opened.includes(g)}>
        {[g.removesDefault && t("accountCleanup.removeDefault"), g.removesExplicitAccess && t("accountCleanup.removeGrant"),
          g.accessAfterRemoval === "unrestricted" ? t("accountCleanup.unrestricted") : g.accessAfterRemoval === "allowlist" ? t("accountCleanup.restrict") : g.accessAfterRemoval].filter(Boolean).join(" · ")}
      </Pair>),
      ...assistantGrants.map((g) => <Pair name={t("accountCleanup.assistant") + " · " + (g.name || g.assistantId)}>{t("accountCleanup.removeGrant")}</Pair>),
    ]} />
    <Rows label={t("accountCleanup.delegations")} rows={delegations.map((d) => <Pair name={d.title || d.askId}>
      {knownOr(t, "accountCleanup.execution", d.execution, "accountCleanup.unknownCode")} · {name(d.action === "requesterGoesOffline" && d.requesterSessionId ? d.requesterSessionId : d.targetSessionId)} · {knownOr(t, "accountCleanup", d.action, "accountCleanup.unknownCode")}
    </Pair>)} />
    <Rows label={t("accountCleanup.settings")} rows={settings(t, plan, target)} />
  </>;
}

function pausedMembers(steps: CleanupStep[], phase: CleanupView["phase"]) {
  const unresolved = new Map<string, CleanupStep>();
  const partial = phase === "interrupted" || phase === "failed" || phase === "cancelled";
  for (const step of steps) {
    const id = step.sessionId;
    if (!id) continue;
    // An interrupted host may have saved only the hold. Archived members
    // never receive a release step and no longer need a resume action.
    if (partial && step.action === "holdDelegationDelivery") unresolved.set(id, step);
    if (step.action === "archive") unresolved.delete(id);
    if (step.action === "releaseTemporaryPauses") {
      if (step.errorCode) unresolved.set(id, step);
      else unresolved.delete(id);
    }
  }
  return Array.from(unresolved.values());
}

function Progress({ view, project, close }: { view: CleanupView; project: ProjectName; close(): void }) {
  const active = useTargetSidebar()?.active;
  const select = useTargetSelect();
  const { t } = useI18n();
  const { receipt, phase, preview, error } = view;
  const step = receipt?.currentStep;
  const running = phase === "running";
  const steps = receipt?.steps ?? [];
  const holds = pausedMembers(steps, phase);
  const deleted = steps.some((s) => s.action === "deleteAccount");
  const label = (row: CleanupTarget) => {
    if (row.sessionId) {
      const member = preview?.plan.members.find((m) => m.sessionId === row.sessionId);
      if (member && row === step) {
        // The host identifies the member. Only show the first action still missing from its receipt.
        const next = member.actions.find((a) => !steps.some((s) => s.sessionId === row.sessionId && s.action === a));
        return [member.name || row.sessionId, next && knownOr(t, "accountCleanup.step", next, "accountCleanup.unknownCode")].filter(Boolean).join(" · ");
      }
      return member?.name || active?.find((s) => s.cutexSessionId === row.sessionId)?.displayName || row.sessionId;
    }
    if (row.projectId) return project(row.projectId);
    if (row.assistantId) return preview?.plan.assistantGrants.find((a) => a.assistantId === row.assistantId)?.name || row.assistantId;
    return "";
  };
  const detail = running ? view.cancelling ? "accountCleanup.stopping" : "accountCleanup.locked" : phase === "completed" ? "accountCleanup.doneHelp" :
    view.canRepreview ? "accountCleanup.missing" : phase === "unknown" ? "accountCleanup.unknownHelp" : deleted ? "accountCleanup.afterDelete" : "accountCleanup.partial";
  return <>
    <div className="space-y-1.5" role="status">
      <p>{t(detail)}</p>
      {step && phase !== "completed" && phase !== "unknown" && <p className="font-medium">{[t(running ? "accountCleanup.current" : "accountCleanup.stoppedAt"),
        step.kind === "member" ? null : knownOr(t, "accountCleanup.step", step.kind, "accountCleanup.unknownCode"), label(step)].filter(Boolean).join(" · ")}</p>}
      {running && !step && <p className="text-meta text-muted">{t("accountCleanup.waiting")}</p>}
    </div>
    {error && (running || !holds.some((s) => s.errorCode === error.code)) && <p className="select-text text-danger-text" role="alert">{view.canRepreview ? error.code : problem(t, error)}</p>}
    {!!holds.length && !running && <Warning title={t("accountCleanup.pauseFailed")}>
      <p className="mt-0.5 text-meta">{t("accountCleanup.pauseHelp")}</p>
      {holds.map((s, i) => {
        const id = s.sessionId;
        return <div key={i} className="mt-1 flex flex-wrap items-center gap-2">
          <strong>{label(s)}</strong><span className="select-text text-meta">{s.errorCode}</span>
          {id && active?.some((member) => member.cutexSessionId === id) &&
            <button type="button" data-open-paused={id} className={btn({ wrap: true })} onClick={() => {
              close();
              closeSettingsShelf();
              void select(id);
            }}>{t("accountCleanup.open")}</button>}
        </div>;
      })}
    </Warning>}
    <Rows latest label={t("accountCleanup.finished")} rows={steps.map((s) => {
      const preserved = s.action === "releaseTemporaryPauses" && !s.errorCode
        && s.delegationDeliveryResumed === false && s.inputQueueResumed === false;
      const action = s.outcome === "alreadyFinished" ? "alreadyFinished" : s.action;
      return <><Icon name={s.errorCode ? "warning" : "ok"} size="xs" className={s.errorCode ? "text-warn-text" : "text-ok"} />
        <Pair name={knownOr(t, "accountCleanup.step", action, "accountCleanup.unknownCode")} warn={!!s.errorCode}>
          {[label(s), preserved && t("accountCleanup.step.pausePreserved"), s.delegationDeliveryResumed && t("accountCleanup.step.delegationResumed"), s.inputQueueResumed && t("accountCleanup.step.inputResumed"), s.errorCode].filter(Boolean).join(" · ")}
        </Pair></>;
    })} />
    {!steps.length && <p className="text-meta text-muted">{t("accountCleanup.noSteps")}</p>}
    <p className="select-text text-caption text-subtle">{t("accountCleanup.request")} · {view.requestId}</p>
  </>;
}

const titles: Record<CleanupView["phase"], MessageKey> = {
  loading: "accountCleanup.title", preview: "accountCleanup.title", running: "accountCleanup.running", completed: "accountCleanup.completed",
  failed: "accountCleanup.failed", cancelled: "accountCleanup.cancelled", interrupted: "accountCleanup.interrupted",
  unknown: "accountCleanup.unknown", loadError: "accountCleanup.loadError",
};

export function AccountCleanupDialog({ target, onClose }: { target: CleanupDialogTarget; onClose(): void }) {
  const { t } = useI18n();
  const doc = useOwnerDocument();
  const title = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const flow = useRef<ReturnType<typeof accountCleanupFlow> | null>(null);
  const [view, setView] = useState<CleanupView>({ phase: "loading" });
  const projects = useTargetSidebar()?.projects?.projects;
  const project = (id: string) => projects?.find((p) => p.project_id === id)?.presentation.display_name || id;
  const { phase, preview, receipt } = view;
  const running = phase === "running";
  const done = phase === "completed";
  const deleted = done || receipt?.steps.some((s) => s.action === "deleteAccount");
  const name = preview?.plan.profileName || target.name;
  const close = () => {
    if (running) return;
    onClose();
    if (deleted || view.error?.code === "profile_not_found") target.onRemoved();
  };
  useTrackOverlay(true);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const controller = accountCleanupFlow(target.hostId, target.profileId, (r) => apiFor(target.hostId).accountCleanup(r), setView);
    flow.current = controller;
    controller.read();
    return () => { controller.dispose(); dialog.close(); };
  }, [target.hostId, target.profileId]);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [phase]);
  const cancelReason = view.cancelling ? t("accountCleanup.stopping") :
    receipt?.currentStep?.kind === "accountDeletion" || deleted ? t("accountCleanup.stopReason") : null;
  return createPortal(<dialog ref={ref} data-account-cleanup={phase} aria-labelledby={title}
    className={dialogNative({ width: "xl", scroll: false, className: "flex flex-col overflow-hidden p-0" })}
    onCancel={(e) => { e.preventDefault(); close(); }}>
    <header className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
      <Icon name={running || phase === "loading" ? "loading" : done ? "ok" : "delete"} size="sm"
        className={running || phase === "loading" ? "animate-spin text-accent" : done ? "text-ok" : "text-danger-text"} />
      <h2 id={title} className="min-w-0 flex-1 text-title [overflow-wrap:anywhere]">{t(deleted && phase === "failed" ? "accountCleanup.cleanupFailed" : titles[phase])} · {name}</h2>
      <Tag tone="neutral">{hostLabel(target.hostId)}</Tag>
    </header>
    <div ref={body} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 [overflow-wrap:anywhere]">
      {phase === "loading" ? <p role="status">{t("accountCleanup.loading")}</p>
        : phase === "loadError" ? <p role="alert" className="text-danger-text">{view.error && problem(t, view.error)}</p>
        : phase === "preview" && preview ? <Review preview={preview} target={target} project={project} />
        : <Progress view={view} project={project} close={close} />}
    </div>
    <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
      {!running && <button type="button" className={done ? primary : btn()} onClick={close}>{t(phase === "preview" || phase === "loading" ? "accountCleanup.back" : "accountCleanup.close")}</button>}
      {phase === "preview" && preview?.ready && <button type="button" data-cleanup-confirm="" className={btn({ variant: "primary", danger: true, wrap: true })} onClick={() => flow.current?.execute()}>
        {t("accountCleanup.confirm")}
      </button>}
      {running && <ReasonButton data-cleanup-cancel="" className={btn({ wrap: true })} reason={cancelReason} onClick={() => void flow.current?.cancel()}>{t("accountCleanup.stop")}</ReasonButton>}
      {!running && !deleted && phase !== "loading" && !(phase === "preview" && preview?.ready) &&
        <button type="button" data-cleanup-retry="" className={primary} onClick={() => flow.current?.read()}>
          <Icon name="retry" size="xs" />{t(phase === "unknown" ? "accountCleanup.query" : phase === "loadError" || phase === "preview" ? "accountCleanup.refresh" : "accountCleanup.retry")}
        </button>}
      {view.canRepreview && !deleted && <button type="button" data-cleanup-repreview="" className={btn({ wrap: true })}
        onClick={() => flow.current?.repreview()}>{t("accountCleanup.repreview")}</button>}
    </footer>
  </dialog>, doc.body);
}
