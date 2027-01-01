// r296 continuation approvals (cutex docs/continuation-approval.md): a delegation whose auto-continue expired waits for
// the owner or the project's Director. The owner's list on the approvals page, beside the routing approvals: per
// project, plus the host's project-less ones. Decisions go through lib/continuationResume (the approval's CAS; deny
// needs a reason). approval_changed re-reads the list and says so; an unknown outcome keeps its fence until 核对结果.
// delegation-continuation-stall-v1 (owner 2026-11-28): the cards are paused continuations (reason stall / quota) and
// read 自动继续已暂停 with 继续 / 停止; a card with an older reason (rounds / elapsed) keeps the r296 words.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AskDetail } from "../../../../shared/ipc";
import type { ContinuationApprovalRead } from "../../../../shared/delegationUpgradePreview";
import { useI18n, type MessageKey } from "../../i18n";
import { hostApi } from "../../lib/hostLists";
import type { HostData } from "../../lib/hostScope";
import { captureHostAction } from "../../lib/hostSwitch";
import { onRoutingScope, retryRoutingReads, useRoutingRevision } from "../../lib/routingReviews";
import { INBOX_ROW, useInboxRows, useKeepRowFocus } from "../../lib/inboxRows";
import { useClosedDelegations } from "./askClosed";
import { refreshDelegation } from "../../lib/delegationStore";
import { checkContinuationResume, decideContinuationApproval, pendingResume, subscribePendingResume, type ResumeOutcome } from "../../lib/continuationResume";
import { ProjectRef, Who } from "../../components/Parties";
import { CONTINUATION_APPROVAL_FEATURE } from "./continuationApprovalFeature";
import { DELEGATION_CAPABILITIES } from "@cutex-desktop/protocol";
import { STALL_WAKES } from "../../lib/continuationWait";
import { delegationDisplayId } from "../../lib/shortIds";
import { askIdOf } from "../../lib/alarmText";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { Tag } from "../../components/Tag";
import { CardHead, When, type CardHost } from "./CardHead";

interface Row { host: string; projectId: string | null; project: string | null; approval: ContinuationApprovalRead; ask: AskDetail | null }
// Owner 2026-12-20: like the routing cards (lib/inboxRows) — a decision removes its card, a refresh merges by card.
const rowKey = (row: Row) => `c:${row.host}:${row.approval.id}`;
const partOf = (host: string, project: string | null) => JSON.stringify([host, project]);
const rowPart = (row: Row) => partOf(row.host, row.projectId);
const hostOfPart = (part: string) => (JSON.parse(part) as [string])[0];
const OUTCOME: Record<ResumeOutcome, MessageKey> = {
  allowed: "delegation.cont.allowed", denied: "delegation.cont.denied", confirmed: "delegation.cont.confirmed", notApplied: "delegation.cont.notApplied",
  changed: "delegation.cont.approvalChanged", unknown: "delegation.cont.allowUnknown",
};
const PAUSED_OUTCOME: Record<ResumeOutcome, MessageKey> = { ...OUTCOME, allowed: "delegation.cont.resumed", denied: "delegation.cont.stopped" };
const GOOD: ReadonlySet<MessageKey> = new Set(["delegation.cont.allowed", "delegation.cont.denied", "delegation.cont.confirmed", "delegation.cont.resumed", "delegation.cont.stopped"]);
const NO_MARK = (): CardHost => ({ look: null, mark: false, stale: false });
/** A paused card (stall / quota) rather than an expired one. */
const isPaused = (a: ContinuationApprovalRead) => a.reason === "stall" || a.reason === "quota";

export function ContinuationInbox({ hosts, cardHost = NO_MARK, onCount }: { hosts: readonly HostData[]; /** Each card's host mark and staleness (the page's scope). */ cardHost?: (hostId: string) => CardHost; onCount(count: number): void }) {
  const { t } = useI18n();
  const version = useRoutingRevision(); // cutex/delegation/routingApprovalChanged also covers continuation approvals
  const [again, setAgain] = useState(0);
  const sources = hosts.filter((host) => host.features.has(CONTINUATION_APPROVAL_FEATURE)).flatMap((host) => [
    ...(host.sidebar?.projects?.projects ?? []).map((project) => ({ host: host.hostId, id: project.project_id as string | null, name: project.presentation.display_name as string | null })),
    { host: host.hostId, id: null, name: null }, // the host's project-less delegations
  ]);
  const scope = JSON.stringify(sources);
  // Every listed host pauses instead of the fixed cap: the section reads 自动继续已暂停 (mixed hosts keep the r296 title).
  const stallOnly = hosts.filter((host) => host.features.has(CONTINUATION_APPROVAL_FEATURE)).every((host) => host.features.has(DELEGATION_CAPABILITIES.continuationStall));
  const list = useInboxRows(rowKey, rowPart, hostOfPart);
  const { begin, apply, remove, keepParts, dropHost, hold, confirm } = list;
  const [notice, setNotice] = useState<{ text: MessageKey; good: boolean } | null>(null);
  const closed = useClosedDelegations();
  const { forgetHost } = closed;
  // Review 7dc3e66ea: one host's reset drops that host's cards only (a reason typed on another host's card stays).
  useEffect(() => onRoutingScope(({ kind, host }) => {
    if (kind === "reset") { dropHost(host); forgetHost(host); } else if (kind === "hold") hold(host); else confirm(host);
  }), [dropHost, forgetHost, hold, confirm]);
  const inScope = useMemo(() => new Set(sources.map((s) => partOf(s.host, s.id))), [scope]);
  useEffect(() => keepParts(inScope), [inScope, keepParts]);
  useEffect(() => {
    let live = true;
    const started = begin();
    const current = new Map(sources.map((s) => [s.host, captureHostAction(s.host)]));
    void (async () => {
      const rows: Row[] = []; const failed = new Set<string>();
      for (const source of sources) {
        if (!live || !current.get(source.host)!()) return;
        try {
          const api = hostApi(source.host);
          const approvals = await api.delegationContinuationApprovals(source.id);
          for (const approval of approvals) {
            if (approval.projectId !== source.id) continue;
            const ask = await api.ask(approval.delegationId).catch(() => null);
            if (!live || !current.get(source.host)!()) return;
            const own = ask && askIdOf(ask.askId) === askIdOf(approval.delegationId) ? ask : null;
            if (own?.closed) continue; // closed: nothing to continue
            rows.push({ host: source.host, projectId: source.id, project: source.name, approval, ask: own });
          }
        } catch { failed.add(partOf(source.host, source.id)); }
      }
      if (live) apply({ rows, parts: inScope, failed }, started);
    })();
    return () => { live = false; };
  }, [scope, version, again, begin, apply]); // `sources` / `inScope` are `scope`
  const rows = list.rows.filter((row) => inScope.has(rowPart(row)) && !closed.hidden(row.host, row.approval.delegationId, row.ask));
  useEffect(() => { if (list.loaded) onCount(rows.length); }, [list.loaded, rows.length, onCount]);
  const root = useRef<HTMLElement>(null), title = useRef<HTMLHeadingElement>(null);
  useKeepRowFocus(root, useMemo(() => rows.map(rowKey), [rows]), title);
  // Settled here (continued / stopped / already decided): this card goes, the outcome is said above the list.
  const done = (row: Row) => (text: MessageKey) => { setNotice({ text, good: GOOD.has(text) }); remove((other) => rowKey(other) === rowKey(row)); };
  if (!sources.length || (list.loaded && !rows.length && !list.stale.size && !notice)) return null;
  return <section ref={root} className="mb-4" data-testid="continuation-approvals-inbox">
    <h2 ref={title} tabIndex={-1} className="mb-1 text-sm font-medium outline-none">{t(stallOnly ? "delegation.cont.inboxPaused" : "delegation.cont.inbox")}</h2>
    <p className="mb-2 text-xs text-subtle">{t(stallOnly ? "delegation.cont.inboxPausedHint" : "delegation.cont.inboxHint")}</p>
    {notice && <p role="status" className={`mb-2 text-xs ${notice.good ? "text-ok-text" : "text-warn-text"}`} data-continuation-notice="">{t(notice.text)}</p>}
    {list.stale.size > 0 && <p className="mb-2 text-xs text-danger">{t("delegation.routing.unavailable")} <button type="button" onClick={() => { retryRoutingReads(); setAgain((n) => n + 1); }} className="text-accent">{t("image.retry")}</button></p>}
    {rows.map((row) => <ContinuationApprovalCard key={`${rowKey(row)}:${row.approval.revision}`} row={row} cardHost={cardHost(row.host)} stale={list.stale.has(rowPart(row))} reread={() => setAgain((n) => n + 1)} done={done(row)} />)}
  </section>;
}

function ContinuationApprovalCard({ row, cardHost, stale, reread, done }: { row: Row; cardHost: CardHost; /** Not known to be current (lib/inboxRows): shown, not decidable. */ stale: boolean; reread(): void; /** Settled: the card leaves the list. */ done(note: MessageKey): void }) {
  const { t } = useI18n();
  const { host, approval, ask } = row;
  const fence = useSyncExternalStore(subscribePendingResume, () => pendingResume(host, row.projectId, approval.delegationId)?.action.actionId ?? "");
  const tracked = fence ? pendingResume(host, row.projectId, approval.delegationId) : null;
  const [busy, setBusy] = useState(false);
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<MessageKey | null>(null);
  const paused = isPaused(approval);
  const settle = (outcome: ResumeOutcome) => {
    // 核对结果 confirmed an earlier action of this delegation; this card, if it stays after the re-read, is a new request
    // still waiting (review 04e10a217 F3: 「已确认生效」 beside live buttons read as this round done).
    const said = outcome === "confirmed" ? "delegation.cont.confirmedEarlier" : (paused ? PAUSED_OUTCOME : OUTCOME)[outcome];
    setNote(said);
    if (outcome === "unknown") return;
    setDenying(false); void refreshDelegation(host, approval.delegationId);
    // Decided from this card (its approval id and revision went with the request): this card is done. A receipt found by
    // 核对结果 belongs to the delegation's earlier action, maybe an earlier approval (review 7dc3e66ea P1: it removed
    // the next round's card): re-read the list instead. Not applied / changed: re-read too.
    if (outcome === "allowed" || outcome === "denied") done(said);
    else reread();
  };
  const decide = async (decision: "approve" | "deny") => {
    setBusy(true); setNote(null);
    try { settle(await decideContinuationApproval(host, approval, decision, decision === "deny" ? reason.trim() : null)); } finally { setBusy(false); }
  };
  const check = async () => {
    if (!tracked) return;
    setBusy(true);
    try { settle(await checkContinuationResume(host, tracked)); } finally { setBusy(false); }
  };
  // An action whose outcome is not known yet holds the others until 核对结果 (its fence); said on each button.
  // A disconnected host (its list is an older copy) decides nothing until it reconnects (review P1-8 r1 P2-2).
  const hostReason = cardHost.stale ? t("approvals.staleReason") : null;
  // A list that could not be refreshed: no decision from it; 核对结果 only reads a receipt and stays available.
  const staleReason = hostReason ?? (stale ? t("approvals.listStaleReason") : null);
  const blockedReason = staleReason ?? (tracked ? t("delegation.cont.checkFirst") : null);
  // 取消 gives the focus back to the first step (docs/ui/item-with-actions.md rule 7).
  const denyButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const cancelDeny = () => { refocus.current = true; setDenying(false); setReason(""); };
  useEffect(() => {
    if (denying || !refocus.current) return;
    refocus.current = false;
    denyButton.current?.focus();
  }, [denying]);
  const trimmed = reason.trim();
  // One structure with the other cards on 审批 (docs/ui/item-with-actions.md, audit P1-8): head (host · type), title,
  // why it paused and whose it is, the brief, then the actions at the right, the recommended one last.
  return <section tabIndex={-1} {...{ [INBOX_ROW]: rowKey(row) }} className="mb-3 rounded-xl border border-border bg-surface px-4 py-3 text-xs outline-none focus-visible:outline-2 focus-visible:outline-accent" data-continuation-approval={approval.id} data-inbox-stale={stale ? "" : undefined}>
    <CardHead host={cardHost} kind={<Tag tone="attention" fit className="max-w-full overflow-hidden text-ellipsis" data-continuation-kind="">{t(paused ? "delegation.status.continuationPaused" : "delegation.status.continuationLimited")}</Tag>} right={<When iso={approval.requestedAt} />} />
    {stale && <p className="mt-1 text-warn-text">{t("approvals.listStale")}</p>}
    <h3 className="mt-1.5 text-sm font-medium break-words">{ask?.title ?? delegationDisplayId(approval.delegationId)}</h3>
    <p className="mt-0.5 mb-2 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-subtle">
      <span data-continuation-reason={approval.reason}>{paused
        ? approval.reason === "stall" ? t("delegation.cont.pausedStall", { n: STALL_WAKES }) : t("delegation.cont.pausedQuota")
        : t(approval.reason === "rounds" ? "delegation.cont.reasonRounds" : "delegation.cont.reasonElapsed")}</span>
      <span>·</span>
      {row.projectId ? <ProjectRef hostId={host} projectId={row.projectId} name={row.project} quiet /> : <span>{t("delegation.cont.noProject")}</span>}
      {ask && <>· <Who id={ask.targetCutexSessionId} name={ask.targetName ?? null} hostId={host} quiet /></>}
    </p>
    <dl className="mb-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      <dt className="text-subtle">{t("delegation.cont.brief")}</dt><dd className="whitespace-pre-wrap break-words">{approval.briefPreview}</dd>
      {approval.progressPreview && <><dt className="text-subtle">{t("delegation.cont.progress")}</dt><dd className="whitespace-pre-wrap break-words">{approval.progressPreview}</dd></>}
    </dl>
    {/* The outcome line and 核对结果 stay visible while the deny form is open: an unknown denial is checked from here,
        never by closing the form first (review P1-8 r1 P2-1). */}
    {(!denying || tracked || note) && <div className={`flex flex-wrap items-center justify-end gap-1.5 ${denying ? "mb-2" : ""}`} data-continuation-actions="">
      {tracked && !note && <span role="status" className="mr-auto text-warn-text">{t("delegation.cont.allowUnknown")}</span>}
      {note && <span role="status" className={`mr-auto ${GOOD.has(note) ? "text-ok-text" : "text-warn-text"}`}>{t(note)}</span>}
      {tracked && <ReasonButton data-continuation-decision="check" reason={hostReason} disabled={busy} onClick={() => void check()} className={btn({ size: "sm" })}>{t("delegation.cont.checkResult")}</ReasonButton>}
      {!denying && approval.allowedActions.deny && <ReasonButton ref={denyButton} data-continuation-decision="deny" reason={blockedReason} disabled={busy} title={t(paused ? "delegation.cont.stopHint" : "delegation.cont.denyHint")}
        onClick={() => setDenying(true)} className={btn({ size: "sm" })}>{t(paused ? "delegation.cont.stop" : "delegation.cont.deny")}</ReasonButton>}
      {!denying && approval.allowedActions.approve && <ReasonButton data-continuation-decision="approve" reason={blockedReason} disabled={busy} title={t(paused ? "delegation.cont.resumeHint" : "delegation.cont.allowHint")}
        onClick={() => void decide("approve")} className={btn({ variant: "primary", size: "sm" })}>{t(paused ? "delegation.cont.resume" : "delegation.cont.allow")}</ReasonButton>}
    </div>}
    {denying && <div className="flex flex-col gap-1.5" data-continuation-deny="">
      <label className="text-subtle" htmlFor={`deny-${approval.id}`}>{t(paused ? "delegation.cont.stopReason" : "delegation.cont.denyReason")}</label>
      <textarea id={`deny-${approval.id}`} value={reason} maxLength={200} rows={2} autoFocus onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); cancelDeny(); } }}
        className="w-full resize-none rounded-md border border-border bg-transparent px-2 py-1 text-xs" />
      <div className="flex items-center justify-end gap-1.5">
        <span className="mr-auto text-subtle tabular-nums">{trimmed.length}/200</span>
        <button type="button" onClick={cancelDeny} className={btn({ variant: "ghost", size: "sm" })}>{t("delegation.cont.cancel")}</button>
        <ReasonButton data-continuation-decision="denyConfirm" reason={blockedReason ?? (trimmed ? null : t("delegation.cont.reasonNeeded"))} disabled={busy} onClick={() => void decide("deny")}
          className={btn({ variant: "primary", size: "sm", danger: true })}>{t(paused ? "delegation.cont.stopConfirm" : "delegation.cont.denyConfirm")}</ReasonButton>
      </div>
    </div>}
  </section>;
}
