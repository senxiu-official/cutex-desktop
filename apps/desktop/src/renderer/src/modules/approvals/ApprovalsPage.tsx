// Owner approvals inbox (cutex `owner-approvals`): agent actions waiting for the owner — a managed
// service (runs unsandboxed as the owner) or an agent launched on a profile marked "needs approval".
// Pending requests are cards with the request facts and 拒绝 / 批准; the approve button names the
// authority it grants. 已处理 lists recent decisions. Live from `cutex/approvals/changed`.
// Multi-host (RFC §9.2): the scope's connected hosts, merged by time; each card / row carries its host
// (HostMark when the scope shows host marks) and decisions go to that host.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { INBOX_ROW, useKeepRowFocus } from "../../lib/inboxRows";
import { knownOr, withCode } from "../../lib/unknownCode";
import type { ApprovalRecord } from "../../../../shared/ipc";
import { useI18n, type MessageKey } from "../../i18n";
import { APPROVALS_FEATURE, approvalPeer, sortApprovals } from "../../lib/approvals";
import { approvalHeading } from "../../lib/approvalTitle";
import { useListHosts } from "../../lib/hostLists";
import { usePagedApprovalHistory } from "../../lib/usePagedApprovalHistory";
import { mergeHostLists, type HostItem, type HostLook } from "../../lib/hostScope";
import { useApp } from "../../store";
import { Button } from "../../components/Button";
import { MissingHosts, RowHost } from "../../components/HostListParts";
import { PageBody, PageEmpty, PageFixed, PageToolbar } from "../../components/Page";
import { Loading, Segmented } from "../../components/settings/Form";
import { useLongList } from "../../lib/longList";
import { rowsOf } from "../../lib/viewHost";
import { FilterNone, LongListBar } from "../../components/LongListBar";
import { PendingCard, Requester, When, type Origin } from "./PendingApprovalCard";
import { CONTINUATION_APPROVAL_FEATURE } from "./continuationApprovalFeature";

type Scope = "pending" | "decided";
/** The skeleton and the empty note share one height, so the page does not jump when a read settles (review P1-11). */
const STATE_BOX = "min-h-36";
const RoutingInbox = lazy(() => import("./RoutingInbox").then(m => ({ default: m.RoutingInbox })));
const ContinuationInbox = lazy(() => import("./ContinuationInbox").then(m => ({ default: m.ContinuationInbox })));

const STATE_TONE: Record<ApprovalRecord["state"], string> = { pending: "text-warn", approved: "text-ok-text", consumed: "text-ok-text", denied: "text-danger", expired: "text-subtle" };

function DecidedRow({ record, origin }: { record: ApprovalRecord; origin: Origin }) {
  const { t } = useI18n();
  const heading = approvalHeading(record, t);
  return (
    <div className="flex items-start gap-3 border-b border-border py-2 last:border-b-0">
      <span className={`flex w-14 shrink-0 items-center gap-1.5 pt-px text-xs ${STATE_TONE[record.state]}`}>
        <RowHost host={origin.look} show={origin.mark} />
        {knownOr(t, "approvals.state", record.state, "approvals.state.other")}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <span className="min-w-0 flex-1 truncate text-sm" title={heading.detail ? `${heading.title}\n${heading.detail}` : heading.title}>{heading.title}</span>
          <When iso={record.decidedAt ?? record.createdAt} />
        </div>
        <Requester record={record} hostId={origin.hostId} sidebar={origin.sidebar} />
        {record.autoDecision && record.matchedRuleId && <p className="mt-0.5 text-xs text-accent">{t("approvals.rules.autoDecided", { rule: record.matchedRuleId })}</p>}
        {record.note && <p className="mt-0.5 text-xs text-subtle">“{record.note}”</p>}
      </div>
    </div>
  );
}

const newestFirst = (at: (a: ApprovalRecord) => string | null | undefined) => (a: HostItem<ApprovalRecord>, b: HostItem<ApprovalRecord>) =>
  (Date.parse(at(b.item) ?? "") || 0) - (Date.parse(at(a.item) ?? "") || 0) || b.item.approvalId.localeCompare(a.item.approvalId);
const NO_HISTORY_HOSTS: never[] = [];

export function ApprovalsPage() {
  const { t } = useI18n();
  const hosts = useListHosts();
  const refresh = useApp((s) => s.refreshApprovals);
  const retry = useApp((s) => s.refreshApprovalsOn);
  const reads = useApp((s) => s.approvalReads);
  const [scope, setScope] = useState<Scope>("pending");
  const [routingCount, setRoutingCount] = useState(0);
  const [continuationCount, setContinuationCount] = useState(0);

  // Hosts whose cutex has owner approvals (RFC §9.1: the page shows when any host of the scope has it).
  const supported = useMemo(() => hosts.data.filter((d) => d.features.has(APPROVALS_FEATURE)), [hosts.data]);
  const unsupported = hosts.multi ? hosts.data.filter((d) => !d.features.has(APPROVALS_FEATURE)).map((d) => hosts.look(d.hostId)).filter((h): h is HostLook => !!h) : [];
  const origin = useMemo(() => {
    const byHost = new Map(hosts.data.map((d) => [d.hostId, { hostId: d.hostId, sidebar: d.sidebar, services: d.services, look: hosts.look(d.hostId), mark: hosts.marks, stale: hosts.stale.has(d.hostId) } satisfies Origin]));
    return (hostId: string): Origin => byHost.get(hostId) ?? { hostId, sidebar: null, look: hosts.look(hostId), mark: hosts.marks, stale: true };
  }, [hosts]);

  // The focus host's pending list is (re)read here; the other hosts' are followed by the store (byHost).
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const pending = useMemo(() => mergeHostLists(supported.map((d) => ({ hostId: d.hostId, items: d.approvals })), (a) => a.approvalId, newestFirst((a) => a.createdAt)), [supported]);
  const incomplete = supported.filter(({ hostId, approvals }) => approvals === null || reads[hostId] || hosts.stale.has(hostId));
  const complete = incomplete.length === 0 && hosts.missing.length === 0;
  // A decided card leaves the store's list alone (store decideApproval): the focus moves to the next card (lib/inboxRows).
  const pendingRoot = useRef<HTMLDivElement>(null);
  useKeepRowFocus(pendingRoot, useMemo(() => pending.map((a) => `p:${a.key}`), [pending]));

  // History, per host: re-read whenever a pending list changes (a decision moves a record there).
  const historyHosts = scope === "decided" ? supported : NO_HISTORY_HOSTS;
  const { pages: history, loadMore, reload } = usePagedApprovalHistory(historyHosts, hosts.focus);
  const decided = useMemo(
    () => mergeHostLists(historyHosts.map(({ hostId }) => ({ hostId, items: sortApprovals((history[hostId]?.value ?? []).filter((a) => a.state !== "pending")) })), (a) => a.approvalId, newestFirst((a) => a.decidedAt ?? a.createdAt)),
    [history, historyHosts],
  );
  // 长列表 C (docs/ui/long-list.md): a filter over the loaded history on what a row shows — title, state, who asked,
  // the rule and note; with more pages on a host, it says it only looks at what is loaded.
  // Who asked and the project as Requester shows them (components/Parties Who / ProjectRef): their current names on
  // the row's host, besides the name the record kept (review baad8760d).
  const search = useLongList(decided, { page: Infinity, text: ({ item: r, hostId }) => {
    const sidebar = origin(hostId).sidebar;
    const agent = r.requesterCutexSessionId ? rowsOf(sidebar).find((x) => x.cutexSessionId === r.requesterCutexSessionId) : undefined;
    const project = r.projectId ? sidebar?.projects?.projects.find((p) => p.project_id === r.projectId) : undefined;
    return [
      approvalHeading(r, t).title, approvalHeading(r, t).detail, knownOr(t, "approvals.state", r.state, "approvals.state.other"),
      r.requesterName, agent?.displayName, agent?.formalAgentName, approvalPeer(r)?.name,
      r.projectId ? project?.presentation.display_name || r.projectId : null, r.matchedRuleId, r.note,
    ];
  } });
  const historyMore = historyHosts.some(({ hostId }) => history[hostId]?.nextCursor != null);
  // 「最近没有处理过的请求」 only when every host read its first page and it was empty; a host still on its first read
  // keeps the skeleton, and a failed one says so in its line below (review P1-11: a failure is not an empty history).
  const historyWaiting = historyHosts.some(({ hostId }) => { const page = history[hostId]; return !page || (page.value == null && !page.error); });
  // A failed continuation keeps its earlier page (all pending, say) but has not shown the history is empty (review P1-11 r2).
  const historyEmpty = historyHosts.every(({ hostId }) => history[hostId]?.value != null && !history[hostId]?.error);

  // A list the page no longer shows (its capability gone) counts nothing (review 7dc3e66ea: 待处理 6 over 3 cards).
  const routingOn = supported.some((host) => host.features.has("delegation-review-refs"));
  const continuationOn = supported.some((host) => host.features.has(CONTINUATION_APPROVAL_FEATURE));
  const count = pending.length + (routingOn ? routingCount : 0) + (continuationOn ? continuationCount : 0);
  const pendingLabel = complete ? t("approvals.scope.pending", { n: count })
    : count > 0 ? t("approvals.scope.partial", { n: count }) : t("approvals.state.pending");
  const waiting = incomplete.some(({ hostId }) => {
    const read = reads[hostId];
    return !hosts.stale.has(hostId) && (!read || read === "loading");
  }) || (!hosts.multi && hosts.missing.length > 0);
  if (supported.length === 0 && hosts.missing.length === 0) {
    return (
      <PageBody width="wide">
        <PageEmpty>{t("approvals.unsupported")}</PageEmpty>
      </PageBody>
    );
  }
  return (
    <PageBody width="wide">
      {/* Status and the history filter stay above the list (owner 12-31 scroll audit); a card's own buttons move with it. */}
      <PageToolbar fixed>
        <span className="mr-auto text-xs text-subtle">{t("approvals.hint")}</span>
        <Segmented<Scope>
          value={scope}
          options={[
            { value: "pending", label: pendingLabel },
            { value: "decided", label: t("approvals.scope.decided") },
          ]}
          onChange={setScope}
        />
      </PageToolbar>
      {hosts.multi && <MissingHosts hosts={hosts.missing} unsupported={unsupported} />}
      {scope === "pending" && incomplete.map(({ hostId, approvals }) => {
        const name = hosts.look(hostId)?.label ?? hostId;
        const offline = hosts.stale.has(hostId);
        const read = reads[hostId];
        const failure = !offline && read !== "loading" ? read : undefined;
        const failedText = t("approvals.pendingFailed");
        return (
          <div key={hostId} role="group" aria-label={name} data-approvals-read={hostId} className="mb-3 flex flex-wrap items-center gap-2 text-xs text-subtle">
            <span className="font-medium [overflow-wrap:anywhere]">{name}</span>
            {offline ? <span>{t("host.status.disconnected")}</span> : failure ?
              <span role="alert" className="text-danger-text">{failure.code ? withCode(t, failedText, failure.code) : failedText}</span> :
              <span role="status">{t("common.loading")}</span>}
            {approvals !== null && <span>{t("approvals.pendingStale")}</span>}
            {failure && <Button type="button" variant="ghost" size="sm" onClick={() => void retry(hostId)}>{t("hostAction.retry")}</Button>}
          </div>
        );
      })}
      {scope === "pending" && routingOn && <Suspense fallback={<Loading rows={1} />}><RoutingInbox hosts={supported} cardHost={origin} onCount={setRoutingCount} /></Suspense>}
      {scope === "pending" && continuationOn && <Suspense fallback={null}><ContinuationInbox hosts={supported} cardHost={origin} onCount={setContinuationCount} /></Suspense>}
      {scope === "pending" ? (
        waiting && count === 0 ? (
          <div className={STATE_BOX}><Loading rows={3} /></div>
        ) : pending.length === 0 ? (!complete || count > 0 ? null :
          <PageEmpty className={STATE_BOX}>{t("approvals.empty")}</PageEmpty>
        ) : (
          <div ref={pendingRoot}>{pending.map((a) => <div key={a.key} tabIndex={-1} {...{ [INBOX_ROW]: `p:${a.key}` }} className="rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-accent"><PendingCard record={a.item} origin={origin(a.hostId)} /></div>)}</div>
        )
      ) : decided.length === 0 ? (
        <>
        {/* Emptied under a query (review baad8760d): the filter stays so the query can be cleared; one empty notice. */}
        {search.query && <PageFixed><LongListBar list={search} loadedOnly={historyMore} /></PageFixed>}
        {historyWaiting ? <div className={STATE_BOX}><Loading rows={3} /></div> : historyEmpty ? <PageEmpty className={STATE_BOX}>{t("approvals.noHistory")}</PageEmpty> : null}
        </>
      ) : (
        <>
        <PageFixed><LongListBar list={search} loadedOnly={historyMore} /></PageFixed>
        {search.query && !search.matched.length && <FilterNone loadedOnly={historyMore} />}
        {search.matched.length > 0 && <div className="rounded-xl border border-border bg-surface px-4 py-1">
          {search.matched.map((a) => (
            <DecidedRow key={a.key} record={a.item} origin={origin(a.hostId)} />
          ))}
        </div>}
        </>
      )}
      {scope === "decided" && <div className="pb-[var(--tray-room,52px)]">{historyHosts.map(({ hostId }) => {
        const page = history[hostId];
        return (
          <div key={hostId} className="mt-3 flex flex-wrap items-center gap-3 text-xs" aria-busy={page?.loading}>
            {hosts.multi && <span className="text-subtle">{hosts.look(hostId)?.label ?? hostId}</span>}
            {page?.error && <span role="alert" data-approvals-history-failed={hostId} className="min-w-0 text-danger [overflow-wrap:anywhere]">{t("approvals.historyFailed", { message: page.error })}</span>}
            {(page?.nextCursor != null || page?.error) && (
              <button className="text-accent hover:underline disabled:opacity-50" disabled={page.loading} onClick={() => void loadMore(hostId)}>
                {page.loading ? t("common.loading") : page.error ? t("hostAction.retry") : t("delegation.loadMore")}
              </button>
            )}
            <button className="text-subtle hover:underline" onClick={() => reload(hostId)}>{t("approvals.rules.refresh")}</button>
            {page?.loading && page.nextCursor == null && !page.error && <span className="text-subtle">{t("common.loading")}</span>}
          </div>
        );
      })}</div>}
    </PageBody>
  );
}
