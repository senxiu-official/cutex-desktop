// 工作流步骤待确认 (cutex r349): the approvals of a workflow run's hidden steps, opened from its 需要你 item
// (lib/attentionActivate → lib/workflowStepDialog). The steps are the 需要你 list's own item for the run (lib/needsYouView:
// the same scope, sidebar and owner filters). Each step's session is read like any agent's (store.retainView: the
// owner's session read, its pending native requests and runtime generation), and only the request the host linked
// (`activityLink`, same id and type, same runtime generation) is shown, with the usual approval card (InteractionDock)
// and reply (store.respond → the existing `respond` bridge call). A request that is gone, or of another runtime
// generation, is not answered: the host's state is read again. What this device may answer follows the usual rules
// (lib/interactions approvalReach: a 对话和查看 device answers single decisions on a newer host; the card says why a
// choice is closed). The focus starts on 关闭, so Esc closes and never declines a step.
// Mounted once (components/Overlays).
import { useEffect, useRef } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { useApprovalReach } from "../lib/useApprovalReach";
import { hostKey } from "../lib/hostKeys";
import { refreshHostAttention, useHostAttention } from "../lib/hostAttention";
import { isImeComposing } from "../lib/ime";
import { useNeedsYouView } from "../lib/needsYouView";
import { useOwnerWindow } from "../lib/ownerContext";
import { closeWorkflowStepApprovals, useWorkflowStepDialog } from "../lib/workflowStepDialog";
import { stepRequestState, stepWords, WORKFLOW_NEED_PREFIX, type WorkflowStepNeed } from "../lib/workflowStepNeeds";
import { useApp, viewOf } from "../store";
import { DialogShell } from "./DialogShell";
import { InteractionDock } from "./InteractionDock";

export function WorkflowStepApprovals() {
  const open = useWorkflowStepDialog();
  if (!open) return null;
  return <Dialog hostId={open.hostId} runId={open.runId} />;
}

function Dialog({ hostId, runId }: { hostId: string; runId: string }) {
  const { t } = useI18n();
  const win = useOwnerWindow();
  const state = useHostAttention(hostId);
  const { items } = useNeedsYouView();
  const key = hostKey(hostId, `${WORKFLOW_NEED_PREFIX}${runId}`);
  const group = items.find((i) => i.key === key)?.workflow ?? null;
  const steps = group?.steps ?? [];
  // Shown until nothing of the run waits any more (answered here, elsewhere, or dismissed).
  const seen = useRef(false);
  if (steps.length) seen.current = true;
  useEffect(() => {
    if (state && !steps.length && seen.current) closeWorkflowStepApprovals();
  }, [state, steps.length]);
  useEffect(() => {
    // A card that took the key (its own Esc = decline, as in the composer dock) keeps it; elsewhere Esc closes.
    const onKey = (e: KeyboardEvent) => !isImeComposing(e) && e.key === "Escape" && !e.defaultPrevented && closeWorkflowStepApprovals();
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [win]);
  // The focus goes into the dialog (Tab and screen readers stay in it), on 关闭: a first Esc closes, never declines.
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);
  return (
    <DialogShell width="lg" padded={false} onDismiss={closeWorkflowStepApprovals} aria-label={t("workflowNeeds.title")} data-workflow-step-approvals={runId}>
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Icon name="workflow" className="text-muted" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{group?.name ?? t("workflowNeeds.title")}</span>
          <span className="text-meta text-muted">{t("workflowNeeds.title")}</span>
        </div>
        <button ref={close} type="button" data-workflow-steps-close="" onClick={closeWorkflowStepApprovals} aria-label={t("workflowNeeds.close")} data-tip={t("workflowNeeds.close")} className="flex size-6 items-center justify-center rounded-chip text-subtle hover:bg-hover hover:text-foreground">
          <Icon name="close" />
        </button>
      </div>
      <div className="flex flex-col gap-3 overflow-y-auto px-4 py-3">
        {!state && <p className="text-meta text-muted">{t("workflowNeeds.loading")}</p>}
        {state && !steps.length && <p className="text-meta text-muted" data-workflow-steps-none="">{t("workflowNeeds.none")}</p>}
        {steps.map((step) => <StepRequest key={step.itemKey} hostId={hostId} step={step} />)}
      </div>
    </DialogShell>
  );
}

function StepRequest({ hostId, step }: { hostId: string; step: WorkflowStepNeed }) {
  const { t } = useI18n();
  const id = step.agentId;
  const ready = useApp((s) => (hostId === (s.hosts?.active ?? "local") ? s.daemon : s.byHost[hostId]?.daemon)?.kind === "connected");
  // The step's session, read while this card is open (its pending requests and runtime generation).
  useEffect(() => (ready ? useApp.getState().retainView(hostId, id) : undefined), [ready, hostId, id]);
  useApp((s) => viewOf(s, hostId, id)?.version);
  const view = useApp((s) => viewOf(s, hostId, id));
  const reach = useApprovalReach(hostId);
  const phase = stepRequestState(view, step);
  const request = phase === "open" || phase === "stale" ? view!.timeline.pending.get(String(step.link.requestId)) : undefined;
  const gone = phase === "gone";
  useEffect(() => {
    if (gone) refreshHostAttention(hostId, 0);
  }, [gone, hostId]);
  return (
    <section data-workflow-step={step.step.stepKey} data-workflow-step-phase={phase} className="flex flex-col gap-1.5">
      {/* The step; the card under it says what it asks (the host title repeats the workflow and step). */}
      <span className="truncate font-medium">{stepWords(step.step, t)}</span>
      {phase === "loading" && <p className="text-meta text-muted">{t("workflowNeeds.loading")}</p>}
      {phase === "failed" && <p className="text-meta text-danger-text">{t("workflowNeeds.readFailed")}</p>}
      {phase === "answering" && <p className="text-meta text-muted">{t("workflowNeeds.answering")}</p>}
      {gone && <p className="text-meta text-muted" data-workflow-step-gone="">{t("workflowNeeds.gone")}</p>}
      {request && (
        <>
          <InteractionDock
            pending={[request]}
            readOnly={phase === "stale"}
            // A choice this device may not send says why (a lasting rule, an older host, a 只查看 device …).
            reach={reach}
            takeFocus={false}
            // The focus is on 关闭, not on the card: its keys (Esc = decline) do not apply until the owner picks it.
            keyHints={false}
            // The step's runtime is not known here (no sidebar row): no source badge rather than a wrong one.
            runtime={null}
            draftScope={{ hostId, sessionId: id, runtimeGeneration: view!.runtimeGeneration }}
            onReply={(r, reply) => void useApp.getState().respond(r.id, reply, id, hostId).then(() => refreshHostAttention(hostId))}
          />
        </>
      )}
    </section>
  );
}
