// One pending owner approval as a card (cutex owner-approvals): the 审批 page's cards and the card in the
// requesting agent's conversation (BrowserClaimOverlay → dock) share it, so both decide the same way.
import { useState } from "react";
import { Boxes, FolderOpen, Globe, Hourglass, Server, ShieldAlert, Workflow } from "lucide-react";
import type { ApprovalDecision, ApprovalDecisionOrigin, ApprovalRecord, ServiceView, SidebarSnapshot } from "../../../../shared/ipc";
import { PA_PERMANENT_DELETE_KIND } from "../../../../shared/personalAssistants";
import { useI18n, type MessageKey } from "../../i18n";
import { approvalDecisionTrace, approvalFacts, approvalPeer, APPROVAL_DECIDED_BY_FEATURE, KNOWN_GRANTS, APPROVAL_NOTICE_FEATURE, decisionInput, formatHold, grantKind, holdLeftMs, RETRYING_KINDS } from "../../lib/approvals";
import { peerPartyText } from "../../lib/delegations";
import { localizedApprovalTitle, pendingApprovalHeading, titleAgent } from "../../lib/approvalTitle";
import { ClaimedCaps, PeerParty } from "../../components/PeerParty";
import { ProjectRef, Who } from "../../components/Parties";
import { sendApprovalDecision } from "../../lib/approvalDecision";
import type { HostLook } from "../../lib/hostScope";
import { refusalText } from "../../lib/profileCreate";
import { useNow } from "../../lib/time";
import { featuresOf, useApp } from "../../store";
import { HostMark } from "../../components/HostMark";
import { CardHead, When } from "./CardHead";
import { ReasonButton } from "../../components/ReasonButton";
import { btn } from "../../components/Button";
import { ApprovalSource } from "../../components/ApprovalSource";
import { bridge } from "../../bridge";
import { UnconfirmedSteps } from "./UnconfirmedSteps";
import { unconfirmedRetryRun } from "./workflowRetry";
import { ApprovalDifferences } from "./ApprovalDifferences";
import { browserErrorText } from "../../lib/browserErrorText";
import { Tag } from "../../components/Tag";
import { ProjectCreationCard } from "../../components/ProjectCreationCard";
import { isProjectCreation, readCreationCard } from "../../lib/paProjectCreation";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import { projectRolesCard } from "../../lib/paProjectRoles";
import { ProjectRolesTitle } from "./ProjectRolesTitle";
import { workflowProposal } from "../../lib/workflowProposal";
import { WorkflowProposalLine } from "../../components/WorkflowProposalLine";

export { When } from "./CardHead";

export function KindChip({ kind }: { kind: ApprovalRecord["kind"] }) {
  const { t } = useI18n();
  const Icon = kind === "managed_service" || kind === "service_lifetime" ? Server : kind === "static_root" ? FolderOpen : kind === "agent_profile" ? Boxes : kind === "browser_claim" || kind === "browser_open" ? Globe : kind === "workflow_run" ? Workflow : ShieldAlert;
  const key = `approvals.kind.${kind}` as MessageKey;
  const label = t(key) === key ? kind : t(key);
  // A long label ellipsizes in a narrow card (full text on hover) instead of wrapping.
  return (
    <span className="flex min-w-0 items-center" title={label}>
      <Tag fit className="max-w-full">
        <Icon size={12} strokeWidth={1.75} className="mr-1 inline-block shrink-0 align-[-2px]" />
        {label}
      </Tag>
    </span>
  );
}

/** "Requested by <agent> · <project>" with a link to the agent. */
export function Requester({ record, hostId, showProject = true }: { record: ApprovalRecord; hostId: string; showProject?: boolean; /** Kept for callers; names resolve through the host's sidebar in components/Parties. */ sidebar?: SidebarSnapshot | null }) {
  const { t } = useI18n();
  const peer = approvalPeer(record);
  if (peer) {
    // A delegation from an agent on a paired host: 「name @ label」, never a local link, never the owner.
    return (
      <div className="flex min-w-0 flex-col gap-0.5 text-xs text-muted">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0">{t("approvals.requestedBy")}</span>
          <PeerParty text={peerPartyText(peer.name, null, peer.label || "?")} label={peer.label || "?"} size={16} hostId={hostId} peerId={peer.peerId} sessionId={peer.sessionId} />
        </div>
        <ClaimedCaps caps={peer.claimedCaps} />
      </div>
    );
  }
  // The app's agent / project references (components/Parties): avatar or project icon, click opens it on this host.
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
      <span className="shrink-0">{t("approvals.requestedBy")}</span>
      <span data-approval-requester="" className="inline-flex min-w-0 font-medium">
        <Who id={record.requesterCutexSessionId} name={record.requesterName ?? null} hostId={hostId} />
      </span>
      {showProject && record.projectId && (
        <span className="inline-flex min-w-0 items-center gap-1 text-subtle">
          · {t("approvals.inProject", { project: "" }).trim()} <ProjectRef hostId={hostId} projectId={record.projectId} />
        </span>
      )}
    </div>
  );
}

export function Facts({ record, hostId, title }: { record: ApprovalRecord; hostId: string; title: string }) {
  const { t } = useI18n();
  // A delegation's target is an agent reference (avatar, click opens it): one row, its name row folded in.
  const target = record.kind === "ask_delivery" && typeof record.details?.target === "string" ? record.details.target : null;
  const targetName = typeof record.details?.targetName === "string" ? record.details.targetName : null;
  const permanentDelete = record.kind === PA_PERMANENT_DELETE_KIND;
  const memoIdInTitle = permanentDelete && record.details?.operation === "memo" && title === localizedApprovalTitle(record, t);
  const facts = approvalFacts(record.details, record.kind, record.projectId).filter((f) =>
    !(target && f.key === "targetName") && !(memoIdInTitle && f.key === "memoId"));
  if (facts.length === 0) return null;
  return (
    <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-lg bg-surface-2/60 px-3 py-2 text-xs">
      {facts.map((f) => {
        const key = `approvals.field.${f.key}` as MessageKey;
        return (
          <div key={f.key} className="contents">
            <dt className="text-subtle">{t(key) === key ? f.key : t(key)}</dt>
            {target && f.key === "target" ? (
              <dd data-approval-target="" className="flex min-w-0"><Who id={target} name={targetName} hostId={hostId} /></dd>
            ) : permanentDelete && f.key === "targetSessionId" ? (
              <dd className="flex min-w-0"><Who id={f.value} name={null} hostId={hostId} /></dd>
            ) : permanentDelete && f.key === "projectId" ? (
              <dd className="flex min-w-0"><ProjectRef projectId={f.value} hostId={hostId} /></dd>
            ) : (
              <dd className={`min-w-0 break-words ${f.mono ? "font-mono text-caption/[inherit]" : ""}`}>{f.checked ? <Icon name="checked" size="sm" inline /> : f.key === "grants" && KNOWN_GRANTS[f.value] ? t(KNOWN_GRANTS[f.value]!) : f.value}</dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

/** The title, with the agent it names (a delegation's target) as an agent reference. */
function TitleText({ title, record, hostId }: { title: string; record: ApprovalRecord; hostId: string }) {
  const agent = titleAgent(record);
  const at = agent ? title.indexOf(agent.text) : -1;
  if (!agent || at < 0) return <>{title}</>;
  return (
    <>
      {title.slice(0, at)}
      <span className="inline-flex max-w-full align-bottom"><Who id={agent.id} name={agent.name} hostId={hostId} /></span>
      {title.slice(at + agent.text.length)}
    </>
  );
}

/** Where a card / row belongs: its host, that host's sidebar (requester names), its look and state. */
export interface Origin {
  hostId: string;
  sidebar: SidebarSnapshot | null;
  /** The host's cutex services (a claim without urlHint matches its agent's own service). */
  services?: ServiceView[] | null;
  look: HostLook | null;
  /** Show the host mark (scope.showHostMarks). */
  mark: boolean;
  /** The host's daemon is gone (RFC §8.5): an older snapshot, no actions. */
  stale: boolean;
}

/**
 * A pending approval with its facts and 拒绝 / 批准. `inline`: the card in the requesting agent's own
 * conversation (BrowserClaimOverlay dock) — no requester line (it is this agent), a link to 审批, and
 * what happens after the decision (cutex approval-decision-notice tells the agent to retry).
 */
export function PendingCard({ record, origin, variant = "page" }: { record: ApprovalRecord; origin: Origin; variant?: "page" | "inline" }) {
  // r307 a personal assistant's project creation: its own card (the owner edits the proposal in place).
  if (isProjectCreation(record) && readCreationCard(record)) return <ProjectCreationCard record={record} hostId={origin.hostId} variant={variant} stale={origin.stale} mark={origin.mark && origin.look ? <HostMark host={origin.look} className="shrink-0" /> : undefined} />;
  return <GenericPendingCard record={record} origin={origin} variant={variant} />;
}

function GenericPendingCard({ record, origin, variant }: { record: ApprovalRecord; origin: Origin; variant: "page" | "inline" }) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const grant = grantKind(record);
  const permanentDelete = record.kind === PA_PERMANENT_DELETE_KIND;
  const retryRun = unconfirmedRetryRun(record);
  const heading = pendingApprovalHeading(record, t);
  // r318 a personal assistant's project role change: said in words, names as references (lib/paProjectRoles); what
  // happens to a replaced Director is the line under it. Incomplete details: the generic card.
  const roles = projectRolesCard(record);
  const rolesDetail = roles?.operation.kind === "replaceDirector" ? t(`approvals.projectRoles.predecessor.${roles.operation.predecessor}`) : null;
  const openApprovalsPage = useApp((s) => s.openPage);
  // The agent retries itself after the decision (services, agent profiles, browser opens); with
  // approval-decision-notice cutex tells it to.
  const retrying = RETRYING_KINDS.has(record.kind);
  const notice = useApp((s) => featuresOf(s, origin.hostId).has(APPROVAL_NOTICE_FEATURE));
  const decidedBy = useApp((s) => featuresOf(s, origin.hostId).has(APPROVAL_DECIDED_BY_FEATURE));
  const reasonKey = `approvals.reason.${permanentDelete ? record.kind : record.reason}` as MessageKey;
  // cutex approval-wait: the agent's call is holding for this decision right now (counts down each second).
  const holdLeft = holdLeftMs(record, Date.now());
  useNow(holdLeft !== null);
  // The focus host's decision also updates the store's list at once; another host's list follows its
  // `cutex/approvals/changed` event.
  const decide = (decision: ApprovalDecision, how: ApprovalDecisionOrigin) => {
    // approval-decided-by: cutex records where / how (an older cutex refuses the extra field).
    const where = decidedBy ? how : undefined;
    if (record.kind === "browser_claim" || record.kind === "browser_open") {
      // These new approvals never use the focus-host fallback of an older preload.
      if (!bridge.apiFor) throw new Error("browser_unavailable");
      return bridge.apiFor(origin.hostId).decideApproval(record.approvalId, decision, note, where);
    }
    return sendApprovalDecision(origin.hostId, record.approvalId, decision, note, where);
  };
  const run = async (decision: ApprovalDecision, event: { detail: number; nativeEvent?: unknown }) => {
    if (note.length > 1000) return;
    if (record.kind === "browser_claim" && decision === "approve") return; // Only exact owner-tab selection can grant a claim.
    const how: ApprovalDecisionOrigin = { surface: variant, input: decisionInput(event) };
    // r243 acceptance 7 (a denial nobody remembered): every decision made here leaves one local line.
    bridge.shell?.logError({ kind: "reported", message: approvalDecisionTrace(record, decision, how, origin.hostId) }).catch(() => {});
    setBusy(decision);
    setError(null);
    try {
      const r = await decide(decision, how);
      if (!r.ok) setError(r.error.code === "approval_not_pending" ? t("approvals.alreadyDecided") : (record.kind === "browser_claim" || record.kind === "browser_open") ? browserErrorText(t, r.error.code) : refusalText(r.error, t));
    } catch (e) {
      setError((record.kind === "browser_claim" || record.kind === "browser_open") ? browserErrorText(t, e) : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  // Why 拒绝 / 批准 cannot act now (ReasonButton): the host is not connected, or the note is too long.
  const blockReason = origin.stale ? t("approvals.staleReason") : note.length > 1000 ? t("approvals.noteTooLong") : null;
  return (
    <section data-approval-card={variant} data-approval-stale={origin.stale ? "" : undefined} className={variant === "inline" ? "pr-5" : "mb-3 rounded-xl border border-border bg-surface px-4 py-3"}>
      {/* Row 1: what kind of request (ellipsized when narrow) and, on the right, its source and time. Below it the
          title and cutex's summary at the card's full width, so a long chip never squeezes them into a column. */}
      {/* A stale host (RFC §8.5) says so in the head and on each action instead of greying the whole card (audit P1-8). */}
      <CardHead host={origin} kind={<KindChip kind={record.kind} />} right={<><ApprovalSource source="cutex" /><When iso={record.createdAt} /></>} />
      <h3 data-approval-title className="mt-1.5 text-sm font-medium break-words">{roles ? <ProjectRolesTitle card={roles} record={record} hostId={origin.hostId} /> : <TitleText title={heading.title} record={record} hostId={origin.hostId} />}</h3>
      {(roles ? rolesDetail : heading.detail) && <p data-approval-summary className="mt-0.5 text-xs text-subtle break-words">{roles ? rolesDetail : heading.detail}</p>}
      {/* A workflow run plan: why it was asked for (cutex workflow-agent-proposal; nothing from an older host). */}
      {record.kind === "workflow_run" && <WorkflowProposalLine proposal={workflowProposal(record.details)} className="mt-1" />}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {variant === "page" ? <Requester record={record} hostId={origin.hostId} sidebar={origin.sidebar} showProject={!permanentDelete} /> : holdLeft === null && <span className="text-xs text-muted">{t("approvals.inline.asks")}</span>}
        {holdLeft !== null && (
          <Tag tone="attention" data-approval-hold="" className="tabular-nums">
            <Hourglass size={12} aria-hidden />
            {t("approvals.hold.waiting", { time: formatHold(holdLeft) })}
          </Tag>
        )}
        <span className="text-xs text-subtle">· {t(reasonKey) === reasonKey ? record.reason : t(reasonKey)}</span>
        {variant === "inline" && (
          <button type="button" onClick={() => openApprovalsPage("approvals.page")} className="ml-auto flex shrink-0 items-center gap-0.5 rounded px-1 text-xs text-accent hover:underline">
            {t("approvals.inline.openPage")}
            <ICONS.go size={12} />
          </button>
        )}
      </div>
      {record.autoDecision && record.matchedRuleId && <p className="mt-1 text-caption/[inherit] text-accent">{t("approvals.rules.autoDecided", { rule: record.matchedRuleId })}</p>}
      {!roles && <Facts record={record} hostId={origin.hostId} title={heading.title} />}
      {/* A retry after steps whose outcome is unconfirmed (r295 Z3): which steps to look at before approving. */}
      {retryRun && <UnconfirmedSteps hostId={origin.hostId} runId={retryRun} />}
      {record.kind !== "browser_claim" && record.kind !== "browser_open" && <ApprovalDifferences value={record.details?.differences} />}
      {grant !== "other" && grant !== "claimBrowser" && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-warn">
          <ShieldAlert size={14} className="mt-px shrink-0" />
          {t(grant === "runAsOwner" ? "approvals.warn.runAsOwner" : grant === "openBrowser" ? "approvals.browser.agentLogin" : grant === "runWorkflow" ? "approvals.warn.runWorkflow" : grant === "serveRoot" ? "approvals.warn.serveRoot" : "approvals.warn.useProfile")}
        </p>
      )}
      <div className="mt-2.5 flex items-center gap-2">
        <input
          value={note}
          disabled={origin.stale}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t(grant === "claimBrowser" ? "approvals.browser.denyNote" : "approvals.notePlaceholder")}
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent"
        />
        <ReasonButton className={btn({ size: "sm" })} data-approval-decision="deny" reason={blockReason} disabled={!!busy} onClick={(e) => void run("deny", e)}>{t("approvals.deny")}</ReasonButton>
        {grant !== "claimBrowser" && <ReasonButton className={btn({ variant: "primary", size: "sm", danger: permanentDelete, wrap: permanentDelete })} data-approval-decision="approve" reason={blockReason} disabled={!!busy} onClick={(e) => void run("approve", e)} title={t(grant === "openBrowser" ? "approvals.browser.retryHint" : grant === "runWorkflow" ? "approvals.runWorkflowHint" : "approvals.retryHint")}>
          {t(permanentDelete ? "approvals.approve.paDelete" : grant === "runAsOwner" ? "approvals.approve.runAsOwner" : grant === "useProfile" ? "approvals.approve.useProfile" : grant === "openBrowser" ? "approvals.browser.approveOpen" : grant === "runWorkflow" ? "approvals.approve.runWorkflow" : grant === "serveRoot" ? "approvals.approve.serveRoot" : "approvals.approve")}
        </ReasonButton>}
      </div>
      {holdLeft !== null ? <p className="mt-1 text-caption/[inherit] text-subtle">{t("approvals.hold.hint")}</p>
        : variant === "inline" && retrying && <p className="mt-1 text-caption/[inherit] text-subtle">{t(notice ? "approvals.inline.noticeHint" : "approvals.inline.retryYourself")}</p>}
      {/* One reserved line: an error appearing never moves the next card. */}
      <p className="mt-1 h-4 truncate text-xs text-danger" title={error ?? undefined}>{error}</p>
    </section>
  );
}
