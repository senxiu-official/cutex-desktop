// 委托 (project page v2, owner 2026-12-03: 委托 and 委托树 on one page). Filters (进行中 · 需要你 · 已完成 · 全部) and
// search over the project's delegations, nested by the tree snapshot's parent links (delegation-tree-stop-v1; without
// it, a flat list); the picked one's detail beside the tree, under it when the page is narrow (prototype
// proto/project-page-ab). Only what concerns the delegations themselves (owner 2026-12-03): the routing requests to
// approve over the list, the picked one's stop / continuation under its detail; the members' archive and retirement are
// on 成员, run control and the routing policy on 设置 › 委托与审核. Old links with focus "tree" land here. 助理请求 (focus
// "requests") stays one chip away where that tab exists. The records, statuses and detail are the existing ones
// (delegation store, DelegationStatusMark, the side detail, cutex's tree snapshot); nothing here decides a state.
import { useEffect, useMemo, useState } from "react";
import { FAMILIES, Icon } from "@cutex-desktop/ui-icons";
import type { AskSummary } from "../../../../../shared/ipc";
import { useI18n, type MessageKey } from "../../../i18n";
import { Avatar } from "../../../components/Avatar";
import { PeerParty } from "../../../components/PeerParty";
import { DelegationTag } from "../../../components/DelegationParts";
import { DelegationContextLines } from "../../../components/DelegationContext";
import { DelegationStatusMarkFor } from "../../../components/DelegationStatusMarkFor";
import { contextMenu } from "../../../lib/contextMenu";
import { delegationMenu } from "../../../lib/delegationMenu";
import { openDelegationDetail } from "../../../lib/delegationOpen";
import { ASKS_FEATURE, delegationBucket, delegationStatus, formatSpan, peerPartyText, peerSideOf, requesterName, rowSeconds } from "../../../lib/delegations";
import { hasDelegationViews, loadClosedDelegations, useHostDelegations } from "../../../lib/delegationStore";
import { useDelegationContext } from "../../../lib/delegationsView";
import { useCachedRowFacts } from "../../../lib/continuationReads";
import { useProjectTabs } from "../../../lib/projectTabsView";
import { taskTag } from "../../../lib/tasks";
import { formatWhen, useClock } from "../../../lib/time";
import { featuresOf, sidebarOf, useApp } from "../../../store";
import { DelegationDetail } from "../../delegations/DetailView";
import { NodeActions, UpgradeApprovals, UpgradeNotices, useUpgradeWorkspace } from "../../delegations/UpgradeWorkspace";
import { DELEGATION_FILTERS, delegationSignals, delegationTreeRows, inFilter, parentLinks, treeIndent, type DelegationFilter, type DelegationSignals } from "./delegationsPageModel";
import { useSizeFlags, widthAtLeast, widthBelow } from "../../../lib/sizeFlags";
import { Tag } from "../../../components/Tag";
import { ModuleTabBody } from "./ModuleTabBody";
import type { ProjectPageProps } from "./types";
import { delegationDisplayId } from "../../../lib/shortIds";

/** The page's own width (owner 2026-12-03, not the 720 px column any more): the detail beside the list once both fit. */
const PAGE_FLAGS = { split: widthAtLeast(50) };
const NO_FOLDS: ReadonlySet<string> = new Set();
/**
 * The tree's width: it never scrolls sideways. Tight rows indent less, the status word gives way first and the signal
 * tags drop (they stay in the row's tooltip); roomy rows also show the delegation's tag.
 */
const TREE_FLAGS = { tight: widthBelow(28), roomy: widthAtLeast(40) };

const PARTS = [{ focus: "requests", tab: "assistant-requests" }, { focus: "member-requests", tab: "member-requests" }] as const;
const chipClass = (on: boolean) => `press shrink-0 rounded-md px-2 py-1 text-xs ${on ? "bg-surface-2 font-medium text-foreground" : "text-muted hover:bg-surface-2/60"}`;
const FILTER_KEY: Record<DelegationFilter, MessageKey> = {
  open: "projects.delegations.filter.open", needs: "projects.delegations.filter.needs", issues: "projects.delegations.filter.issues", done: "projects.delegations.filter.done", all: "projects.delegations.filter.all",
};

export function DelegationsPage({ hostId, projectId, focus, open }: ProjectPageProps) {
  const { t } = useI18n();
  const enabled = useApp((s) => featuresOf(s, hostId).has(ASKS_FEATURE));
  const moduleTabs = useProjectTabs(hostId, projectId);
  const parts = PARTS.flatMap((p) => {
    const slot = moduleTabs.find((x) => x.tab === p.tab && x.entry);
    return slot?.entry ? [{ ...p, slot, entry: slot.entry }] : [];
  });
  const part = parts.find((p) => p.focus === focus) ?? null;
  const partChips = parts.map((p) => (
    <button key={p.focus} type="button" role="tab" aria-selected={part?.focus === p.focus} onClick={() => open("delegations", part?.focus === p.focus ? undefined : p.focus)} data-delegation-part={p.focus} className={chipClass(part?.focus === p.focus)}>
      {t(p.slot.titleKey)}
    </button>
  ));
  if (part) return (
    <div data-project-page="delegations">
      <div className="mb-4 flex min-h-7 items-center gap-2" role="tablist">
        <button type="button" role="tab" aria-selected={false} onClick={() => open("delegations")} className={chipClass(false)}>{t("projects.page.delegations")}</button>
        {partChips}
      </div>
      <ModuleTabBody entry={part.entry} hostId={hostId} projectId={projectId} />
    </div>
  );
  if (!enabled) return <p className="text-sm text-subtle" data-project-page="delegations">{t("delegations.unavailable")}</p>;
  return <Page hostId={hostId} projectId={projectId} extra={partChips.length ? <><span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden />{partChips}</> : null} />;
}

function Page({ hostId, projectId, extra }: { hostId: string; projectId: string; extra: React.ReactNode }) {
  const { t } = useI18n();
  const [pageRef, { split: wide }] = useSizeFlags(PAGE_FLAGS);
  const [treeRef, fit] = useSizeFlags(TREE_FLAGS);
  const features = useApp((s) => featuresOf(s, hostId));
  const views = hasDelegationViews(features);
  // cutex's tree snapshot: the parent links, the routing requests and the picked delegation's operations.
  const work = useUpgradeWorkspace(hostId, projectId);
  const { snapshot } = work;
  const parentOf = useMemo(() => parentLinks(snapshot?.nodes ?? []), [snapshot]);
  // Per delegation: what the snapshot says is off (异常 filter, the row's quiet / recovered tags). Same-host nodes only.
  const clock = useClock();
  const signalsOf = useMemo(() => {
    const m = new Map<string, DelegationSignals>();
    for (const n of snapshot?.nodes ?? []) if (n.kind === "delegation" && n.hostId === hostId) m.set(n.id, delegationSignals(n, clock));
    return m;
  }, [snapshot, hostId, clock]);
  const byId = useHostDelegations(hostId);
  const ctxOf = useDelegationContext();
  // r357: a row's facts when its tree node was already read elsewhere (no read for the list).
  const cached = useCachedRowFacts(hostId);
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  const party = useMemo(() => {
    const m = new Map([...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].map((s) => [s.cutexSessionId, s]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [sidebar]);
  const nameOf = (id: string) => party(id)?.displayName ?? id;

  const [filter, setFilter] = useState<DelegationFilter>("open");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [picked, setPicked] = useState<string | null>(null);
  // Ended delegations (the store keeps open ones): loaded once here, so 已完成 / 全部 count them.
  useEffect(() => { void loadClosedDelegations(); }, []);

  const scoped = useMemo(() => Object.values(byId).filter((d) => d.projectId === projectId), [byId, projectId]);
  const bucketOf = (d: AskSummary) => delegationBucket(d, ctxOf(d));
  const q = query.trim().toLowerCase();
  const targetName = (d: AskSummary) => d.remote ? peerPartyText(d.remote.targetName || d.targetName, d.target, d.remote.label) : d.targetName ?? nameOf(d.target);
  const searchHit = (d: AskSummary) => !q || `${taskTag(d.askId).label} ${d.title} ${targetName(d)} ${requesterName(d.requester) ?? ""}`.toLowerCase().includes(q);
  // The filtered tree already contains only matches and their visible paths. Reveal those paths
  // in 需要你 without changing the folds the owner chose for ordinary browsing.
  const reveal = filter === "needs";
  const rows = delegationTreeRows(scoped, parentOf, bucketOf, (d) => inFilter(filter, bucketOf(d), signalsOf.get(d.askId)) && searchHit(d), reveal ? NO_FOLDS : collapsed);
  const counts = Object.fromEntries(DELEGATION_FILTERS.map((f) => [f, scoped.filter((d) => inFilter(f, bucketOf(d), signalsOf.get(d.askId))).length])) as Record<DelegationFilter, number>;
  // The picked one, else the first that needs the user, else the first row.
  const selection = picked && byId[picked]?.projectId === projectId && (!reveal || rows.some(r => r.d.askId === picked)) ? picked : null;
  const shown = selection ?? rows.find((r) => bucketOf(r.d) === "needsYou")?.d.askId ?? rows[0]?.d.askId ?? null;
  const toggle = (id: string) => setCollapsed((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const detail = shown && (
    <aside className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface ${wide ? "max-h-[70vh] self-start" : ""}`} data-delegations-page-detail="">
      <DelegationDetail hostId={hostId} askId={shown} onOpenDelegation={(id) => (byId[id]?.projectId === projectId ? setPicked(id) : openDelegationDetail(hostId, id))} />
      <div className="shrink-0 border-t border-border px-3 py-2 empty:hidden"><NodeActions key={shown} work={work} hostId={hostId} askId={shown} /></div>
    </aside>
  );
  return (
    // Side by side: the list leads, the detail about 2/5 (22–32rem).
    <div ref={pageRef} className={`min-w-0 gap-6 ${wide ? "grid grid-cols-[minmax(0,1fr)_clamp(22rem,40%,32rem)] items-start" : "flex flex-col"}`} data-delegations-layout={wide ? "split" : "stacked"} data-project-page="delegations" data-delegations-page="" data-project-id={projectId}>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-4 space-y-3 empty:hidden" data-delegations-requests=""><UpgradeNotices work={work} panel={work.panel} /><UpgradeApprovals work={work} /></div>
        {/* The page's toolbar row (PageToolbar's spacing, docs/ui/page-layout.md), a tab list of its own. */}
        <div className="mb-4 flex min-h-7 min-w-0 items-center gap-2" role="tablist" aria-label={t("delegations.nav")}>
          {DELEGATION_FILTERS.map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} data-delegations-filter={f}
              className={`press shrink-0 rounded-md px-2 py-1 text-xs ${filter === f ? "bg-surface-2 font-medium text-foreground" : "text-muted hover:bg-surface-2/60"}`}>
              {t(FILTER_KEY[f])} <span className="text-subtle tabular-nums">{counts[f]}</span>
            </button>
          ))}
          {extra}
          <label className="ml-auto flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-subtle ring-1 ring-border focus-within:ring-accent">
            <Icon name="search" size="xs" className="shrink-0" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("delegations.search")} aria-label={t("delegations.search")} className="w-28 min-w-0 bg-transparent text-foreground outline-none placeholder:text-subtle" />
          </label>
        </div>
        <div ref={treeRef} className={`min-h-0 overflow-x-hidden overflow-y-auto rounded-xl border border-border bg-surface p-1 ${wide ? "max-h-[70vh]" : "max-h-[360px]"}`} data-delegations-tree="" data-tree-fit={fit.tight ? "tight" : fit.roomy ? "roomy" : "medium"}>
          {rows.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-6 text-sm text-subtle"><FAMILIES.delegation.all size={16} aria-hidden />{t(scoped.length ? "projects.delegations.noMatch" : "delegations.none")}</p>
          ) : rows.map(({ d, depth, hasChildren, open }) => (
            <Row key={d.askId} hostId={hostId} d={d} depth={depth} hasChildren={hasChildren && !reveal} open={open} picked={d.askId === shown} tight={fit.tight} roomy={fit.roomy}
              status={<DelegationStatusMarkFor status={delegationStatus(cached(d), ctxOf(d))} name={targetName(d)} error={d.attempt?.lastError ?? d.remote?.lastError ?? null} ask={{ hostId, askId: d.askId }} className="max-w-full text-xs" />}
              target={d.remote ? undefined : party(d.target)} bucket={bucketOf(d)} signals={signalsOf.get(d.askId)}
              onPick={() => setPicked(d.askId)} onToggle={() => toggle(d.askId)}
              onContextMenu={contextMenu(() => delegationMenu(d, t, nameOf, { host: hostId, views }))} />
          ))}
        </div>
      </div>
      {detail}
    </div>
  );
}

function Row({ hostId, d, depth, hasChildren, open, picked, tight, roomy, status, target, bucket, signals, onPick, onToggle, onContextMenu }: {
  hostId: string; d: AskSummary; depth: number; hasChildren: boolean; open: boolean; picked: boolean; tight: boolean; roomy: boolean; status: React.ReactNode;
  target: { displayName: string; avatar?: import("@cutex-desktop/protocol").SessionAvatar | null } | undefined;
  bucket: ReturnType<typeof delegationBucket>; signals?: DelegationSignals; onPick(): void; onToggle(): void; onContextMenu(e: React.MouseEvent): void;
}) {
  const { t } = useI18n();
  const peer = peerSideOf(d);
  const name = d.targetName ?? target?.displayName ?? d.target;
  const quiet = signals && signals.quietMinutes !== null ? t("delegations.upgrade.tree.quiet", { n: signals.quietMinutes }) : null;
  const recovered = signals?.recovered ? t("delegations.upgrade.tree.recovered") : null;
  return (
    <div role="button" tabIndex={0} aria-current={picked || undefined} onClick={onPick} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(); } }} onContextMenu={onContextMenu}
      data-delegation-row={d.askId} data-depth={depth}
      className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-lg py-1.5 pr-2 text-sm ${picked ? "bg-surface-2" : "hover:bg-surface-2/60"}`} style={{ paddingLeft: treeIndent(depth, tight) }}>
      {hasChildren ? (
        <button type="button" aria-expanded={open} aria-label={t(open ? "projects.delegations.collapse" : "projects.delegations.expand")} onClick={(e) => { e.stopPropagation(); onToggle(); }} className="shrink-0 text-subtle hover:text-foreground">
          <Icon name={open ? "expand" : "collapsed"} size="sm" />
        </button>
      ) : <span className="w-3.5 shrink-0" />}
      {/* The status gives way before the title (a long 「等 … 结束当前回合」 truncates); the title always keeps 4rem. */}
      <span className={`flex min-w-0 shrink overflow-hidden ${tight ? "max-w-[35%]" : "max-w-[45%]"}`} data-delegation-row-status="">{status}</span>
      <span className="min-w-16 flex-1 truncate" title={[d.title, recovered, quiet].filter(Boolean).join(" · ")} data-delegation-row-title="">{d.title || delegationDisplayId(d.askId)}</span>
      {!tight && recovered && <Tag tone="attention">{recovered}</Tag>}
      {!tight && quiet && <Tag tone="attention">{quiet}</Tag>}
      {!tight && <DelegationContextLines hostId={hostId} askId={d.askId} projectId={d.projectId ?? null} place="row" />}
      {roomy && <DelegationTag askId={d.askId} />}
      <span className={`flex items-center gap-1.5 text-xs text-subtle ${peer?.side === "target" ? "min-w-0 max-w-[40%]" : "shrink-0"}`}>
        {peer?.side === "target" ? <PeerParty text={peer.name} label={peer.label} size={16} instanceId={peer.instanceId} peerId={peer.peerId} sessionId={peer.sessionId} hostId={hostId} />
          : <span title={name}><Avatar name={name} avatar={target?.avatar} seed={d.target} size={16} /></span>}
        <When d={d} bucket={bucket} />
      </span>
    </div>
  );
}

function When({ d, bucket }: { d: AskSummary; bucket: ReturnType<typeof delegationBucket> }) {
  const { locale } = useI18n();
  const now = useClock();
  const s = rowSeconds(d, bucket, now);
  const at = d.closedAt ?? d.updatedAt;
  const text = s !== null ? formatSpan(s) : at ? formatWhen(Date.parse(at) / 1000, now, locale) : "";
  return <span className="min-w-9 whitespace-nowrap text-right tabular-nums">{text}</span>;
}
