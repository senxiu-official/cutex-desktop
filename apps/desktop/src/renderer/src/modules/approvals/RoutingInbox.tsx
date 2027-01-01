import { useEffect, useMemo, useRef, useState } from "react";
import type { AskDetail } from "../../../../shared/ipc";
import type { UpgradeApprovalRead } from "../../../../shared/delegationUpgradePreview";
import { useI18n } from "../../i18n";
import { hostApi } from "../../lib/hostLists";
import type { HostData } from "../../lib/hostScope";
import { captureHostAction } from "../../lib/hostSwitch";
import { ROUTING_REVIEW_FEATURE, onRoutingScope, retryRoutingReads, useRoutingRevision } from "../../lib/routingReviews";
import { INBOX_ROW, useInboxRows, useKeepRowFocus } from "../../lib/inboxRows";
import { useClosedDelegations } from "./askClosed";
import { RoutingDecision } from "../../components/RoutingReview";
import { isUpgradeApprovalRead } from "../../lib/delegationApprovalRead";
import { ProjectRef, Who } from "../../components/Parties";
import { delegationDisplayId } from "../../lib/shortIds";
import { askIdOf } from "../../lib/alarmText";
import { Tag } from "../../components/Tag";
import { CardHead, When, type CardHost } from "./CardHead";

const NO_MARK = (): CardHost => ({ look: null, mark: false, stale: false });

// Owner 2026-12-05: reviews a project's Director decides are information for the owner — a grey 「{{director}}会处理」
// group under the owner's own, not counted as pending for the owner (lib/approvalTier); the group says so with its count.
// Owner 2026-12-20: a decision removes its own card only; a refresh merges by card (lib/inboxRows) and never empties
// the list or shows the loading line again; the focus moves to the next card. A delegation already closed (an older
// host leaves its review pending) is not listed: nobody can decide it.
// Review 7dc3e66ea: a card whose project's read failed, or whose host's rights are being re-read, stays but cannot be
// decided until a later read succeeds; whose group it is follows the project's Director seat as it is now.
interface Row { host: string; project: string; projectId: string; record: UpgradeApprovalRead; ask: AskDetail | null }
const rowKey = (row: Row) => `r:${row.host}:${row.projectId}:${row.record.id}`;
const partOf = (host: string, project: string) => JSON.stringify([host, project]);
const rowPart = (row: Row) => partOf(row.host, row.projectId);
const hostOfPart = (part: string) => (JSON.parse(part) as [string])[0];
export function RoutingInbox({ hosts, cardHost = NO_MARK, onCount }: { hosts: readonly HostData[]; /** Each card's host mark and staleness (the page's scope). */ cardHost?: (hostId: string) => CardHost; onCount(count: number): void }) {
  const { t } = useI18n();
  const version = useRoutingRevision();
  const [notice, setNotice] = useState<string | null>(null);
  const projects = hosts.filter(host => host.features.has(ROUTING_REVIEW_FEATURE)).flatMap(host =>
    (host.sidebar?.projects?.projects ?? []).map(project => ({ host: host.hostId, id: project.project_id, name: project.presentation.display_name, director: !!project.director_cutex_session_id })));
  const scope = JSON.stringify(projects);
  const list = useInboxRows(rowKey, rowPart, hostOfPart);
  const { begin, apply, remove, keepParts, dropHost, hold, confirm } = list;
  const closed = useClosedDelegations();
  const { forgetHost } = closed;
  useEffect(() => onRoutingScope(({ kind, host }) => {
    if (kind === "reset") { dropHost(host); forgetHost(host); } else if (kind === "hold") hold(host); else confirm(host);
  }), [dropHost, forgetHost, hold, confirm]);
  // Only the projects in scope now: the others' cards go (switching back shows only what is read again).
  const inScope = useMemo(() => new Set(projects.map(project => partOf(project.host, project.id))), [scope]);
  useEffect(() => keepParts(inScope), [inScope, keepParts]);
  useEffect(() => {
    let live = true;
    const started = begin();
    const current = new Map(projects.map(project => [project.host, captureHostAction(project.host)]));
    void (async () => {
      const rows: Row[] = []; const failed = new Set<string>();
      // Bound the inbox fan-out: the daemon has no host-wide routing list.
      for (const project of projects) {
        if (!live || !current.get(project.host)!()) return;
        try {
          const api = hostApi(project.host);
          const records = await api.delegationRoutingApprovals(project.id);
          if (!live || !current.get(project.host)!()) return;
          for (const record of records) {
            if (!isUpgradeApprovalRead(record) || record.projectId !== project.id || record.state !== "pending") continue;
            const ask = await api.ask(record.delegationRef.id).catch(() => null);
            if (!live || !current.get(project.host)!()) return;
            const own = ask && askIdOf(ask.askId) === askIdOf(record.delegationRef.id) ? ask : null;
            // Closed (answered, failed before it ran, stopped): its review can no longer be decided. Without the
            // delegation's record (not readable now) the card stays, unless a close was announced (useClosedDelegations).
            if (own?.closed) continue;
            rows.push({ host: project.host, project: project.name, projectId: project.id, record, ask: own });
          }
        } catch { failed.add(partOf(project.host, project.id)); }
      }
      if (live) apply({ rows, parts: inScope, failed }, started);
    })();
    return () => { live = false; };
  }, [scope, version, begin, apply]); // `projects` / `inScope` are `scope`
  const directed = useMemo(() => new Set(projects.filter(project => project.director).map(project => partOf(project.host, project.id))), [scope]);
  const rows = list.rows.filter(row => inScope.has(rowPart(row)) && !closed.hidden(row.host, row.record.delegationRef.id, row.ask));
  const owners = rows.filter(row => !directed.has(rowPart(row))), directors = rows.filter(row => directed.has(rowPart(row)));
  useEffect(() => { if (list.loaded) onCount(owners.length); }, [list.loaded, owners.length, onCount]);
  const root = useRef<HTMLElement>(null), title = useRef<HTMLHeadingElement>(null);
  useKeepRowFocus(root, useMemo(() => [...owners, ...directors].map(rowKey), [rows]), title);
  const decided = (row: Row) => (notice: string) => { setNotice(notice); remove(other => rowKey(other) === rowKey(row)); };
  const stale = (row: Row) => list.stale.has(rowPart(row));
  return <section ref={root} className="mb-4" data-testid="routing-approvals-inbox">
    <h2 ref={title} tabIndex={-1} className="mb-2 text-sm font-medium outline-none">{t("delegation.routing.inbox")}</h2>
    {notice && <p role="status" className="mb-2 text-xs text-warn">{notice}</p>}
    {!list.loaded && <p className="text-xs text-subtle">{t("delegation.routing.loading")}</p>}
    {list.stale.size > 0 && <p className="mb-2 text-xs text-danger">{t("delegation.routing.unavailable")} <button onClick={retryRoutingReads} className="text-accent">{t("image.retry")}</button></p>}
    {owners.map(row => <InboxRow key={rowKey(row)} row={row} cardHost={cardHost(row.host)} stale={stale(row)} onDecided={decided(row)} />)}
    {directors.length > 0 && <div className="mt-3 opacity-70" data-testid="routing-inbox-director">
      <h3 className="mb-1 text-xs text-subtle">{t("delegation.routing.forDirector")} <span data-routing-director-count={directors.length}>· {t("delegation.routing.forDirectorNote", { n: directors.length })}</span></h3>
      {directors.map(row => <InboxRow key={rowKey(row)} row={row} cardHost={cardHost(row.host)} stale={stale(row)} onDecided={decided(row)} quiet />)}
    </div>}
    {list.loaded && !list.stale.size && !rows.length && <p className="text-xs text-subtle">{t("delegation.routing.empty")}</p>}
  </section>;
}

function InboxRow({ row, cardHost, stale, onDecided, quiet = false }: { row: Row; cardHost: CardHost; /** Not known to be current (lib/inboxRows): shown, not decidable. */ stale: boolean; onDecided(notice: string): void; quiet?: boolean }) {
  const { t } = useI18n();
  // One structure with the other cards on 审批 (docs/ui/item-with-actions.md, audit P1-8): head (host · type), title,
  // project and target, then the decision at the right.
  return <section tabIndex={-1} {...{ [INBOX_ROW]: rowKey(row) }} className={`mb-3 rounded-xl border border-border px-4 py-3 outline-none focus-visible:outline-2 focus-visible:outline-accent ${quiet ? "" : "bg-surface"}`} data-routing-inbox-row={quiet ? "director" : "owner"} data-inbox-stale={stale ? "" : undefined}>
      <CardHead host={cardHost} kind={<Tag fit className="max-w-full overflow-hidden text-ellipsis">{t("delegation.routing.title")}</Tag>} right={<When iso={row.record.createdAt} />} />
      {stale && <p className="mt-1 text-xs text-warn-text">{t("approvals.listStale")}</p>}
      <h3 className="mt-1.5 text-sm font-medium break-words">{row.ask?.title ?? delegationDisplayId(row.record.delegationRef.id)}</h3>
      {/* The project and the target as the app's references (icon / avatar, click opens them on that host). */}
      <p className="mt-0.5 mb-2 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-subtle">
        <span>{t("delegation.routing.project", { project: "" }).trim()}</span>
        <ProjectRef hostId={row.host} projectId={row.projectId} name={row.project} quiet />
        {row.ask && <>· <Who id={row.ask.targetCutexSessionId} name={row.ask.targetName ?? null} hostId={row.host} quiet /></>}
      </p>
      <div className="flex justify-end">
        <RoutingDecision host={row.host} record={row.record} label={false} blockReason={cardHost.stale ? t("approvals.staleReason") : stale ? t("approvals.listStaleReason") : null} onDecision={decision => onDecided(decision === "approve" ? `${t("delegation.routing.approved")} · ${t("delegation.routing.grantHint")}` : t("delegation.routing.denied"))} />
      </div>
      <p className="mt-1 text-right text-xs text-subtle">{t("delegation.routing.grantHint")}</p>
    </section>;
}
