// The 「{{agent}}」 page (./agentViewItem; owner 2026-12-17: the former 智能体动态 and the 个人助理 Shelf as one page).
// Two layouts, told apart at a glance: an agent a module owns (a personal assistant) gets that module's layout
// (`agent.layout`, renderer-internal), its 进展 given as one of its tabs; any other agent gets the ordinary layout —
// a header with its avatar, name and Profile, then 进展. 进展 (`AgentProgress`, formerly 智能体动态's body): every status panel of the agent as a section in the project overview's look
// (components/OverviewSection: the title and count, 「全部 ›」 on the right). Owner 2026-12-22 (方案 1, 少边框): 进展 is an
// overview — each section its count and first three rows on one line each (lib/statusListLimit `compact`: no options,
// no bodies), another section its start (a short fixed height, faded); no card per section, a hairline between them.
// 要处理 and 委托 are tabs of their own (the whole list, all it can do): their 「全部 ›」 goes to the tab; another
// section's opens it as 进展's own sub-page (‹ 进展; 「单独打开」 still puts it alone in the Shelf).
// The ordinary layout's tabs: 进展 · 要处理 · 委托 · 规则 · 用量 · 信息 · 管理 (./agentPageState, ./AgentPageTabs), each with
// its icon; when they do not fit, the other tabs show their icon only. The panels with nothing share one quiet line at the end.
// Owner 2026-12-14: 要处理 and 回退 are status categories too (placed `off`, so they show here only); the tool strip's
// lists with a count (书签, 批注: `conversation.gutter` items with `useCount`, docs §19.3) are one line of entries
// 「书签 3 · 批注 2」 under the sections, each opening its popover in the conversation; at 0 they join 「暂无」.
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { Icon, type IconName } from "@cutex-desktop/ui-icons";
import { create } from "zustand";
import type { AgentLayoutItem, SideBodyProps, SideTabProps, SideTabInfo, StatusItem } from "../slots";
import { useSlot } from "../react";
import { appModules } from "../app";
import { ItemBoundary } from "../Outlet";
import type { AppSlotEntry } from "../slots";
import type { ModuleId } from "../types";
import { Avatar } from "../../components/Avatar";
import { AgentProfileChip } from "../../components/AgentProfileChip";
import { ForkOrigin } from "../../components/ForkOrigin";
import { useAgentAvatar } from "../../lib/agentAvatar";
import type { ItemId } from "../types";
import { useI18n, type MessageKey } from "../../i18n";
import { OverviewSection } from "../../components/OverviewSection";
import { useStatusItems } from "../../lib/statusItemsView";
import { sideRegistry } from "../../lib/sideComponents";
import { STATUS_COMPONENT_PREFIX } from "../../lib/sideKinds";
import { openSide } from "../../lib/sideOpen";
import { useGutterItems, type GutterEntry } from "../../lib/gutterItems";
import { useHostEntryGate } from "../../lib/hostGatingView";
import { setGutterPopover } from "../../lib/gutterStore";
import { agentHost, sidebarOf, useApp } from "../../store";
import { StatusHostContext, StatusListLimitContext, type StatusListLimit } from "../../lib/statusListLimit";
import { resizeObserverFor } from "../../lib/ownerWindow";
import { lazyPage } from "../../lib/lazyPage";
import { REVERT_SUB } from "./revertNavigation";
import type { RevertPageProps } from "./RevertPage";
import type { ForkPageProps } from "./ForkPage";
import { AGENT_PAGE_TABS, FORK_SUB_PREFIX, agentPageKey, setAgentPageSub, setAgentPageTab, useAgentPageState, type AgentPageTab } from "../../lib/agentPageState";
import { AgentInfoTab, AgentManageTab, AgentRulesTab } from "./AgentPageTabs";
import { AgentPauseButton } from "./AgentPauseButton";
import { AgentPauseTag, OfflinePauseNote } from "../../components/AgentPauseParts";
import { CountBadge } from "../../components/Tag";
import { AgentUsageTab } from "./AgentUsageTab";

const RevertPage = lazyPage<RevertPageProps>(() => import("./RevertPage").then(m => m.RevertPage));
const ForkPage = lazyPage<ForkPageProps>(() => import("./ForkPage").then(m => m.ForkPage));

/** Rows a long list shows on 进展, one line each (owner 2026-12-22, 方案 1: 「计数和前 2–3 条单行摘要」). */
export const SECTION_ROWS = 3;
/** The height a section without such a list shows of itself (its start, faded): about three lines. */
const SECTION_CLIP = 112;
/** The sections that are tabs of their own (方案 1): their 「全部 ›」 goes to the tab. */
export const STATUS_TABS: Readonly<Partial<Record<AgentPageTab, string>>> = { pins: "bookmarks.pinsStatus", delegations: "delegations.status" };
const TAB_OF_ITEM: Readonly<Record<string, AgentPageTab>> = Object.fromEntries(Object.entries(STATUS_TABS).map(([tab, id]) => [id, tab as AgentPageTab]));
/** The page's sections (少边框): no card each — a hairline between them and space. */
const FLAT_STACK = "flex flex-col divide-y divide-border [&>*]:py-4 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0";
/** Sections whose list follows lib/statusListLimit (cut by rows, never by height). */
const ROW_LIMITED = new Set(["bookmarks.pinsStatus", "delegations.status", "alarms.status"]);

/** The layout each shown conversation's page drew (`host
session` → title key): the tab reads it, calling no item hook. */
const useShownLayout = create<Record<string, MessageKey>>(() => ({}));
const pageKey = (hostId: string | null, sessionId: string | null) => `${hostId ?? ""}
${sessionId ?? ""}`;

/** The tab's title: the drawn layout's (个人助理), else 「{{agent}}」. */
export function useAgentViewTab({ hostId, sessionId }: SideTabProps<null>): SideTabInfo {
  const { t } = useI18n();
  const selectedHost = useApp(agentHost);
  const key = useShownLayout((s) => s[pageKey(hostId ?? selectedHost, sessionId)]);
  return { title: t(key ?? "conversation.agentView") };
}


function openFull(item: StatusItem): (() => void) | undefined {
  const kind = `${STATUS_COMPONENT_PREFIX}${item.id}` as ItemId;
  let has = false;
  try {
    has = sideRegistry().has(kind);
  } catch {
    has = false;
  }
  return has ? () => void openSide(kind, {}, { focus: true, reveal: true }) : undefined;
}

type OnEmpty = (id: string, empty: boolean) => void;

const metaOf = (item: StatusItem, sessionId: string, data: unknown) => {
  const Meta = item.Meta;
  return Meta ? <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums [&>*]:inline-flex [&>*]:items-center"><Meta sessionId={sessionId} data={data} /></span> : undefined;
};

function Section({ item, sessionId, onEmpty, onAll }: { item: StatusItem; sessionId: string; onEmpty: OnEmpty; onAll(id: string): void }) {
  // (The overview: one line per row; the whole list is the tab or the sub-page.)
  const { t } = useI18n();
  const status = item.useStatus(sessionId);
  const title = t(item.titleKey);
  const empty = !status;
  useEffect(() => onEmpty(item.id, empty), [onEmpty, item.id, empty]);
  useEffect(() => () => onEmpty(item.id, false), [onEmpty, item.id]);
  const openAll = useCallback(() => onAll(item.id), [onAll, item.id]);
  const limit = useMemo<StatusListLimit>(() => ({ limit: SECTION_ROWS, openAll, compact: true }), [openAll]);
  if (!status) return null;
  const Body = item.Body;
  const body = (
    <div className="-mx-1.5 text-ui/[inherit]">
      <StatusListLimitContext.Provider value={limit}>
        <Body sessionId={sessionId} data={status.data} />
      </StatusListLimitContext.Provider>
    </div>
  );
  return (
    <OverviewSection flat data-agent-view-section={item.id} title={title} count={metaOf(item, sessionId, status.data)} link={item.id === REVERT_SUB ? undefined : t("conversation.agentView.all")} onLink={item.id === REVERT_SUB ? undefined : openAll}>
      {item.id === REVERT_SUB || ROW_LIMITED.has(item.id) ? body : <Clipped max={SECTION_CLIP} onAll={openAll}>{body}</Clipped>}
    </OverviewSection>
  );
}

/** A section's start at a fixed height, never a scroll box: taller content fades out over 「全部 ›」 (its sub-page). */
function Clipped({ max, onAll, children }: { max: number; onAll(): void; children: ReactNode }) {
  const { t } = useI18n();
  const inner = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => setOver(el.scrollHeight > max + 1);
    measure();
    // From the page's own window (a desk window's realm, lib/ownerWindow); none in tests.
    const ro = resizeObserverFor(el, measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [max]);
  return (
    <div className="relative" data-agent-view-clip={over ? "over" : ""}>
      <div className="overflow-hidden" style={{ maxHeight: max }}>
        <div ref={inner}>{children}</div>
      </div>
      {over && (
        <button type="button" onClick={onAll} data-agent-view-clip-more="" className="press relative -mt-8 flex h-8 w-full items-end justify-end bg-gradient-to-t from-background via-background/90 to-transparent px-0.5 pb-1 text-xs text-accent hover:underline">
          {t("conversation.agentView.all")} ›
        </button>
      )}
    </div>
  );
}

/** 进展's sub-page: one section whole (owner 2026-12-21), ‹ 进展 back; 「单独打开」 puts its own panel in the Shelf. */
function SubPage({ item, sessionId, onBack }: { item: StatusItem; sessionId: string; onBack(): void }) {
  const { t } = useI18n();
  const status = item.useStatus(sessionId);
  const full = openFull(item);
  const Body = item.Body;
  return (
    <div className="h-full overflow-y-auto px-3 pt-2 pb-3" data-agent-view-sub={item.id}>
      <div className="mb-2 flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
        <button type="button" onClick={onBack} data-tip={t("conversation.agentPage.backTip")} aria-label={t("conversation.agentPage.backTip")} data-agent-view-back="" className="press -ml-1 shrink-0 rounded-md px-1 py-0.5 text-xs text-accent hover:bg-hover">
          ‹ {t("conversation.agentPage.progress")}
        </button>
        <span aria-hidden className="text-subtle/70">/</span>
        <span className="min-w-0 truncate font-semibold">{t(item.titleKey)}</span>
        {status && <span className="min-w-0 text-subtle">{metaOf(item, sessionId, status.data)}</span>}
        {full && (
          <button type="button" onClick={full} data-tip={t("conversation.agentPage.openAloneTip")} data-agent-view-open-alone="" className="press ml-auto shrink-0 rounded-sm text-xs text-accent hover:underline">
            {t("conversation.agentPage.openAlone")}
          </button>
        )}
      </div>
      {status ? (
        <div className="-mx-1.5 text-ui/[inherit]">
          <Body sessionId={sessionId} data={status.data} />
        </div>
      ) : (
        <p className="px-0.5 text-xs text-subtle" data-agent-view-sub-empty="">{t("conversation.agentPage.subEmpty")}</p>
      )}
    </div>
  );
}

/** One count entry 「书签 3」: opens the item's popover in the conversation (the tool strip's list). 0 → 「暂无」. */
function CountEntry({ entry, hostId, sessionId, onEmpty }: { entry: GutterEntry; hostId: string; sessionId: string; onEmpty: OnEmpty }) {
  const { t } = useI18n();
  const count = entry.item.useCount!(hostId, sessionId);
  const id = entry.item.id;
  const empty = count === 0;
  useEffect(() => onEmpty(id, empty), [onEmpty, id, empty]);
  useEffect(() => () => onEmpty(id, false), [onEmpty, id]);
  if (count === null || count === 0) return null;
  const Glyph = entry.item.icon;
  return (
    <button type="button" className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-hover hover:text-foreground" onClick={() => setGutterPopover(id)} data-agent-view-count={id}>
      <Glyph size={12} aria-hidden className="shrink-0" />
      {t(entry.item.titleKey)}
      <span className="tabular-nums text-foreground">{count}</span>
    </button>
  );
}

/** 进展: the agent's status panels, then the counts line and 「暂无」 (the ordinary layout's body; a module layout's tab). */
export function AgentProgress({ sessionId, hostId: boundHost, onTab }: { sessionId: string | null; hostId: string | null; /** The ordinary layout: a section that is a tab goes there. */ onTab?(tab: AgentPageTab): void }) {
  const { t } = useI18n();
  const selectedHost = useApp(agentHost);
  const hostId = boundHost ?? selectedHost;
  const onHost = useHostEntryGate(hostId);
  // A category whose capabilities the agent's host lacks (要处理, 回退 on an older cutex) is not offered at all.
  const items = useStatusItems(sessionId).filter((p) => onHost({ moduleId: p.moduleId, item: p.item }));
  const gutter = useGutterItems(sessionId ?? "", hostId);
  const counted = [...gutter.left, ...gutter.right].filter((e) => !!e.item.useCount);
  const [empty, setEmpty] = useState<ReadonlySet<string>>(new Set());
  const onEmpty = useCallback((id: string, is: boolean) => setEmpty((prev) => (prev.has(id) === is ? prev : is ? new Set([...prev, id]) : new Set([...prev].filter((x) => x !== id)))), []);
  const key = agentPageKey(hostId, sessionId);
  const subId = useAgentPageState((s) => s.sub[key] ?? null);
  const onAll = useCallback((id: string) => {
    const tab = TAB_OF_ITEM[id];
    if (tab && onTab) onTab(tab);
    else setAgentPageSub(key, id);
  }, [key, onTab]);
  if (!sessionId) return <div className="px-3 py-4 text-xs text-subtle">{t("conversation.agentView.noAgent")}</div>;
  const sub = subId ? items.find((p) => p.item.id === subId) : undefined;
  if (sub) return <SubPage key={key} item={sub.item} sessionId={sessionId} onBack={() => setAgentPageSub(key, null)} />;
  const none = [...items.map((p) => p.item), ...counted.map((e) => e.item)].filter((i) => empty.has(i.id));
  const counts = counted.filter((e) => !empty.has(e.item.id));
  return (
    <div className="h-full overflow-y-auto px-3 py-3" data-agent-view="">
      <div className="flex flex-col gap-3">
        <div className={FLAT_STACK}>
          {items.map((p) => <Section key={p.item.id} item={p.item} sessionId={sessionId} onEmpty={onEmpty} onAll={onAll} />)}
        </div>
        <div className={`flex flex-wrap items-center gap-x-0.5 gap-y-1 px-0.5 ${counts.length ? "" : "hidden"}`} data-agent-view-counts="">
          {counted.map((e) => (
            <span key={e.item.id} className={`inline-flex items-center gap-0.5 ${empty.has(e.item.id) ? "hidden" : ""}`}>
              {counts[0] !== e && <span aria-hidden className="text-xs text-subtle/70">·</span>}
              <CountEntry entry={e} hostId={hostId} sessionId={sessionId} onEmpty={onEmpty} />
            </span>
          ))}
        </div>
        {none.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-0.5 text-xs text-subtle" data-agent-view-empty={none.map((i) => i.id).join(" ")}>
            <span className="font-medium">{t("conversation.agentView.none")}</span>
            {none.map((item, i) => (
              <span key={item.id} className="inline-flex items-center gap-1">
                {i > 0 && <span aria-hidden className="text-subtle/70">·</span>}
                {item.icon && <item.icon size={12} aria-hidden className="shrink-0" />}
                {t(item.titleKey)}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The page: the first matching module layout, else the ordinary one (Astra review of 1c05ebf31 §3). Only the layouts
 * whose module suits the agent's host take part (`useHostEntryGate`, docs §4); each item's `useMatch` runs in its own
 * probe and its `Body` in its own boundary, so one module's error is that module's (recorded, docs §5) and never
 * takes the page down: a probe that throws counts as no match.
 */
export function AgentViewBody(props: SideBodyProps<null>) {
  const selectedHost = useApp(agentHost);
  const hostId = props.hostId ?? selectedHost;
  const onHost = useHostEntryGate(hostId);
  const layouts = useSlot("agent.layout").filter((e) => onHost({ moduleId: e.moduleId, item: e.item }));
  return (
    <StatusHostContext.Provider value={hostId}>
      <AgentPage key={layouts.map((l) => l.item.id).join(" ")} layouts={layouts} {...props} hostId={hostId} />
    </StatusHostContext.Provider>
  );
}

type Hits = { conv: string; of: Readonly<Record<string, boolean>> };

function AgentPage({ layouts, sessionId, hostId, visible }: SideBodyProps<null> & { layouts: readonly AppSlotEntry<"agent.layout">[] }) {
  const { t } = useI18n();
  const conv = pageKey(hostId, sessionId);
  const [hits, setHits] = useState<Hits>({ conv, of: {} });
  const onHit = useCallback((id: string, hit: boolean) => setHits((h) => {
    const base = h.conv === conv ? h.of : {};
    return h.conv === conv && base[id] === hit ? h : { conv, of: { ...base, [id]: hit } };
  }), [conv]);
  const of = hits.conv === conv ? hits.of : {};
  // The first in order that matches, once every earlier one has answered (probes answer before paint).
  let layout: AppSlotEntry<"agent.layout"> | null = null;
  let pending = false;
  for (const e of layouts) {
    const hit = of[e.item.id];
    if (hit === undefined) { pending = true; break; }
    if (hit) { layout = e; break; }
  }
  const titleKey = layout?.item.titleKey ?? null;
  useEffect(() => {
    if (pending) return;
    useShownLayout.setState((s) => {
      if ((s[conv] ?? null) === titleKey) return s;
      const next = { ...s };
      if (titleKey) next[conv] = titleKey;
      else delete next[conv];
      return next;
    });
  }, [conv, titleKey, pending]);
  if (!sessionId || !hostId) return <div className="px-3 py-4 text-xs text-subtle">{t("conversation.agentView.noAgent")}</div>;
  const probes = (
    <div hidden data-agent-page-probes="">
      {layouts.map((e) => (
        <ProbeBoundary key={`${conv}\n${e.item.id}`} moduleId={e.moduleId} onError={() => onHit(e.item.id, false)}>
          <MatchProbe item={e.item} hostId={hostId} sessionId={sessionId} onHit={onHit} />
        </ProbeBoundary>
      ))}
    </div>
  );
  // The probes stay at one place in the tree whatever the page draws (a remount would run a failing match again).
  return <>{probes}{pending ? null : <PageLayout layout={layout} hostId={hostId} sessionId={sessionId} conv={conv} visible={visible} />}</>;
}

function PageLayout({ layout, hostId, sessionId, conv, visible }: { layout: AppSlotEntry<"agent.layout"> | null; hostId: string; sessionId: string; conv: string; visible: boolean }) {
  const onTab = useCallback((tab: AgentPageTab) => setAgentPageTab(conv, tab), [conv]);
  const sub = useAgentPageState(s => s.tab[conv] === "progress" ? s.sub[conv] : undefined);
  const revert = sub === REVERT_SUB;
  const fork = sub?.startsWith(FORK_SUB_PREFIX);
  const progress = fork && sub
    ? <ForkPage key={conv + sub} hostId={hostId} sessionId={sessionId} afterTurnId={sub.slice(FORK_SUB_PREFIX.length) || null}
        onBack={() => { if (useAgentPageState.getState().sub[conv] === sub) setAgentPageSub(conv, null); }} />
    : revert
    ? <RevertPage key={conv} hostId={hostId} sessionId={sessionId} visible={visible} onBack={() => setAgentPageSub(conv, null)} />
    : <AgentProgress sessionId={sessionId} hostId={hostId} onTab={layout ? undefined : onTab} />;
  // A custom layout may have its own default tab. Direct opens must still reach the review.
  if (layout && (revert || fork)) return progress;
  if (layout) {
    const Body = layout.item.Body;
    return (
      <div className="h-full min-h-0" data-agent-page={layout.item.id}>
        <ItemBoundary moduleId={layout.moduleId} resetKey={conv}>
          <Body hostId={hostId} sessionId={sessionId} progress={progress} visible={visible} />
        </ItemBoundary>
      </div>
    );
  }
  return <OrdinaryPage hostId={hostId} sessionId={sessionId} progress={progress} />;
}

const TAB_KEYS: Record<AgentPageTab, MessageKey> = {
  progress: "conversation.agentPage.progress",
  pins: "conversation.agentPage.pins",
  delegations: "conversation.agentPage.delegations",
  rules: "conversation.agentPage.rules",
  usage: "conversation.agentPage.usage",
  info: "conversation.agentPage.info",
  manage: "conversation.agentPage.manage",
};

/** Each tab's icon (owner 2026-12-22: 「图标都换一下，现在看不出来」 — one glyph per tab, the meaning it names). */
export const TAB_ICONS: Record<AgentPageTab, IconName> = {
  progress: "progress",
  pins: "pin",
  delegations: "delegation",
  rules: "agentRules",
  usage: "usage",
  info: "agentInfo",
  manage: "settings",
};

/** The status items the page's tabs show, as the agent's host offers them (a tab whose category it lacks is left out). */
function useTabItems(hostId: string, sessionId: string): Partial<Record<AgentPageTab, StatusItem>> {
  const onHost = useHostEntryGate(hostId);
  const items = useStatusItems(sessionId).filter((p) => onHost({ moduleId: p.moduleId, item: p.item }));
  const out: Partial<Record<AgentPageTab, StatusItem>> = {};
  for (const [tab, id] of Object.entries(STATUS_TABS) as [AgentPageTab, string][]) {
    const found = items.find((p) => p.item.id === id);
    if (found) out[tab] = found.item;
  }
  return out;
}

/** A tab's count: what its section counts (要处理: open 备忘; 委托: running both ways). Null: nothing to count. */
export function statusCount(data: unknown): number | null {
  const d = data as { total?: unknown; mine?: unknown; toMe?: unknown } | null;
  if (!d || typeof d !== "object") return null;
  if (typeof d.total === "number") return d.total;
  if (Array.isArray(d.mine) && Array.isArray(d.toMe)) return d.mine.length + d.toMe.length;
  return null;
}

/** 要处理 / 委托 as a tab: the whole section (all its rows, all it can do), 「单独打开」 for its own Shelf page. */
function StatusTab({ tab, item, sessionId }: { tab: AgentPageTab; item: StatusItem | undefined; sessionId: string }) {
  const { t } = useI18n();
  const status = item?.useStatus(sessionId) ?? null;
  const full = item ? openFull(item) : undefined;
  const Body = item?.Body;
  return (
    <div className="h-full overflow-y-auto px-3 py-3" data-agent-page-tab-body={tab}>
      {item && status && Body ? (
        <>
          <div className="mb-2 flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
            <span className="font-semibold">{t(item.titleKey)}</span>
            <span className="min-w-0 text-subtle">{metaOf(item, sessionId, status.data)}</span>
            {full && (
              <button type="button" onClick={full} data-tip={t("conversation.agentPage.openAloneTip")} data-agent-view-open-alone="" className="press ml-auto shrink-0 rounded-sm text-xs text-accent hover:underline">
                {t("conversation.agentPage.openAlone")}
              </button>
            )}
          </div>
          <div className="text-ui/[inherit]"><Body sessionId={sessionId} data={status.data} /></div>
        </>
      ) : (
        <p className="px-0.5 text-xs text-subtle" data-agent-page-empty={tab}>{t("conversation.agentPage.tabEmpty", { what: t(TAB_KEYS[tab]) })}</p>
      )}
    </div>
  );
}

/** The ordinary layout: header, then 进展 · 要处理 · 委托 · 规则 · 用量 · 信息 · 管理 (owner 2026-12-22 方案 1; the 个人助理 Shelf's tab look). */
function OrdinaryPage({ hostId, sessionId, progress }: { hostId: string; sessionId: string; progress: ReactNode }) {
  const key = agentPageKey(hostId, sessionId);
  const items = useTabItems(hostId, sessionId);
  const tabs = AGENT_PAGE_TABS.filter((id) => !STATUS_TABS[id] || items[id]);
  const chosen = useAgentPageState((s) => s.tab[key] ?? "progress");
  // A tab the agent's host does not offer (要处理 on an older cutex): 进展.
  const tab = tabs.includes(chosen) ? chosen : "progress";
  // 信息 stays mounted once shown for this agent (hidden on the other tabs): an unsaved edit survives a look at another tab
  // (review of 10a167393 P3-3; no confirm, nothing is lost).
  const [infoShown, setInfoShown] = useState<string | null>(null);
  useEffect(() => { if (tab === "info") setInfoShown(key); }, [tab, key]);
  const keepInfo = tab === "info" || infoShown === key;
  return (
    <div className="flex h-full min-h-0 flex-col" data-agent-page="ordinary" data-agent-page-tab={tab}>
      <OrdinaryHeader hostId={hostId} sessionId={sessionId} tab={tab} tabs={tabs} items={items} onTab={(next) => {
        // The shown tab again: back to its top (进展 leaves its sub-page).
        if (next === tab && next === "progress") setAgentPageSub(key, null);
        setAgentPageTab(key, next);
      }} />
      <div className="min-h-0 flex-1">
        {tab === "progress" ? progress
          : STATUS_TABS[tab] ? <StatusTab key={`${key}\n${tab}`} tab={tab} item={items[tab]} sessionId={sessionId} />
          : tab === "rules" ? <AgentRulesTab hostId={hostId} sessionId={sessionId} />
          : tab === "usage" ? <AgentUsageTab hostId={hostId} sessionId={sessionId} />
          : tab === "manage" ? <AgentManageTab key={key} hostId={hostId} sessionId={sessionId} />
          : null}
        {keepInfo && <div className="h-full" hidden={tab !== "info"} data-agent-page-info-keep=""><AgentInfoTab key={key} hostId={hostId} sessionId={sessionId} /></div>}
      </div>
    </div>
  );
}

/** A status tab's count badge (its section's own hook, in its own component). */
function TabCount({ item, sessionId }: { item: StatusItem; sessionId: string }) {
  const n = statusCount(item.useStatus(sessionId)?.data);
  return n ? <CountBadge count={n} tone={item.id === STATUS_TABS.pins ? "accent" : "neutral"} data-agent-page-tab-count={n} /> : null;
}

/** One tab: its icon and name (and count); `bare` (the bar does not fit): the name moves into the tooltip. */
function TabButton({ id, on, bare, compact, item, sessionId, onClick }: { id: AgentPageTab; on: boolean; bare: boolean; compact: boolean; item?: StatusItem; sessionId: string; onClick(): void }) {
  const { t } = useI18n();
  const label = t(TAB_KEYS[id]);
  return (
    <button role="tab" type="button" aria-selected={on} tabIndex={on ? 0 : -1} data-agent-page-tab-button={id} onClick={onClick}
      aria-label={bare ? label : undefined} data-tip={bare ? label : undefined}
      className={`press -mb-px flex items-center border-b-2 pb-1.5 text-xs whitespace-nowrap ${compact ? "flex-auto justify-center gap-0.5" : "shrink-0 gap-1 px-1.5"} ${on ? "border-accent font-medium text-foreground" : "border-transparent text-subtle hover:text-foreground"}`}>
      <Icon name={TAB_ICONS[id]} size="sm" />
      {!bare && <span>{label}</span>}
      {item && <TabCount item={item} sessionId={sessionId} />}
    </button>
  );
}

/** One layout's `useMatch`, in its own component (and boundary): its answer goes up before paint. */
function MatchProbe({ item, hostId, sessionId, onHit }: { item: AgentLayoutItem; hostId: string; sessionId: string; onHit(id: string, hit: boolean): void }) {
  const hit = item.useMatch(hostId, sessionId);
  useLayoutEffect(() => onHit(item.id, !!hit), [onHit, item.id, hit]);
  return null;
}

/** A probe's boundary: the error is the module's (recorded like any slot item's); the probe counts as no match. */
class ProbeBoundary extends Component<{ moduleId: ModuleId; onError(): void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, _info: ErrorInfo) {
    try {
      appModules().reportError(this.props.moduleId, error);
    } catch {
      // no module host (tests): the page still falls back
    }
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Tabs that keep their name longest when the bar is short: the ones the owner works in. */
const NAMED_FIRST: ReadonlySet<AgentPageTab> = new Set(["progress", "pins", "delegations"]);
/** A tab drawn as its icon alone (icon, padding), the gap between tabs, and room for a count badge. */
const ICON_TAB = 26;
const TAB_GAP = 4;
const COUNT_ROOM = 24;

/**
 * Which tabs show their name: all when they fit; else 进展 · 要处理 · 委托 and the shown tab; else the shown tab only (the
 * others their icon, named on hover). `full`: each tab's width with its name; `counted`: how many tabs may show a count.
 */
export function namedTabs(tabs: readonly AgentPageTab[], tab: AgentPageTab, full: readonly number[], counted: number, width: number): ReadonlySet<AgentPageTab> {
  const need = (named: (id: AgentPageTab) => boolean) => tabs.reduce((n, id, i) => n + (named(id) ? (full[i] ?? ICON_TAB) : ICON_TAB), 0) + TAB_GAP * Math.max(0, tabs.length - 1) + COUNT_ROOM * counted;
  if (!width || need(() => true) <= width) return new Set(tabs);
  const some = (id: AgentPageTab) => NAMED_FIRST.has(id) || id === tab;
  if (need(some) <= width) return new Set(tabs.filter(some));
  return need((id) => id === tab) <= width ? new Set([tab]) : new Set();
}

/**
 * The ordinary layout's header: avatar, name, Profile chip and 暂停 / 继续 (./AgentPauseButton); the tabs under it.
 * When the tabs with their names do not fit (a narrow Shelf), some show their icon only, named on hover (namedTabs).
 * Measured on a hidden copy with every name, so the bar never flips back and forth.
 */
function OrdinaryHeader({ hostId, sessionId, tab, tabs, items, onTab }: { hostId: string; sessionId: string; tab: AgentPageTab; tabs: readonly AgentPageTab[]; items: Partial<Record<AgentPageTab, StatusItem>>; onTab(tab: AgentPageTab): void }) {
  const { t } = useI18n();
  const session = useApp((s) => sidebarOf(s, hostId)?.active.find((r) => r.cutexSessionId === sessionId) ?? null);
  const avatar = useAgentAvatar(sessionId);
  const name = session?.displayName || sessionId;
  const profile = session ? (session.launchedProfile ?? session.configuredProfile) : null;
  const bar = useRef<HTMLDivElement>(null);
  const fullRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ full: number[]; width: number }>({ full: [], width: 0 });
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const measure = () => {
      const full = [...(fullRef.current?.children ?? [])].map((c) => (c as HTMLElement).offsetWidth);
      const width = el.clientWidth;
      setSizes((s) => (s.width === width && s.full.join() === full.join() ? s : { full, width }));
    };
    measure();
    const ro = resizeObserverFor(el, measure);
    ro?.observe(el);
    if (fullRef.current) ro?.observe(fullRef.current);
    return () => ro?.disconnect();
  }, [tabs.join(), t]);
  const named = namedTabs(tabs, tab, sizes.full, tabs.filter((id) => items[id]).length, sizes.width);
  return (
    <div className="shrink-0 border-b border-border px-3 pt-2.5" data-agent-page-header="">
      <div className="flex min-w-0 items-center gap-2">
        <Avatar name={name} avatar={avatar} seed={sessionId} size={20} />
        <span className="min-w-0 truncate text-ui/[inherit] font-medium" data-agent-page-name="">{name}</span>
        {profile && <span className="inline-flex min-w-0 max-w-[40%] shrink"><AgentProfileChip profile={profile} hostId={hostId} /></span>}
        <AgentPauseTag hostId={hostId} sessionId={sessionId} />
        <AgentPauseButton hostId={hostId} sessionId={sessionId} />
      </div>
      {/* 离线时的暂停: kept while offline, it holds the agent once it comes online (who paused it and when). */}
      <OfflinePauseNote hostId={hostId} sessionId={sessionId} />
      {/* 分叉自 X and its reminder (owner 2026-12-17): nothing when the agent is no fork or its source is unknown. */}
      <ForkOrigin hostId={hostId} sessionId={sessionId} />
      <div className="relative">
        <div aria-hidden className="pointer-events-none invisible absolute inset-0 overflow-hidden">
          <div ref={fullRef} className="flex w-max gap-1 whitespace-nowrap" data-agent-page-tabs-measure="">
            {tabs.map((id) => <span key={id} className="flex shrink-0 items-center gap-1 px-1.5 text-xs font-medium"><Icon name={TAB_ICONS[id]} size="sm" />{t(TAB_KEYS[id])}</span>)}
          </div>
        </div>
        <div ref={bar} role="tablist" aria-label={t("conversation.agentPage.tabs")} className={`mt-2 flex min-w-0 items-end ${named.size ? "gap-1" : "gap-0.5"}`} data-agent-page-tabs="" data-named={tabs.filter((id) => named.has(id)).join(" ")}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            const i = tabs.indexOf(tab);
            const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length] ?? "progress";
            onTab(next);
            (e.currentTarget.querySelector(`[data-agent-page-tab-button="${next}"]`) as HTMLElement | null)?.focus();
          }}>
          {tabs.map((id) => <TabButton key={id} id={id} on={tab === id} bare={!named.has(id)} compact={!named.size} item={items[id]} sessionId={sessionId} onClick={() => onTab(id)} />)}
        </div>
      </div>
    </div>
  );
}
