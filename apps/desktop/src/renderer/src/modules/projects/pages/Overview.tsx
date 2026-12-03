// 项目 › 概览 v2 (owner 2026-12-03, project page v2 stage 2; design: settings-sweep-ui's prototype, proto/project-page-ab
// @3c16dac0c). The owner likes 「管理 › 概览」: a title outside each card, 「全部 →」 at its right. The lists fill the page's
// height (owner 2026-12-03): 3 to 10 rows each, the room going to the lists with more (./overviewFill); the rest 「还有 N 个」.
//   wide    left: 需要你 (only when there is something) → 进行中 → 最近完成 → 最新成果
//           right: 成员 (Director + who is working, the rest as counts) → 花费 → 服务 · 记忆
//   narrow  one column: 需要你 → 进行中 → 成员 → 最近完成 → 最新成果 → 花费 → 服务 · 记忆
// Modules' `project.overviewCard` cards (v1.35, §32) follow in the main column: left when wide, last when narrow.
// The project page's 概览 page (pages/registry).
// Data: useOverviewData; links open the other pages with `open` (ProjectPageProps).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@cutex-desktop/ui-icons";
import type { AskSummary, ProjectMemoryView, ServiceView } from "../../../../../shared/ipc";
import type { ArtifactSummary } from "../../../../../shared/artifactStore";
import { useI18n, type MessageKey } from "../../../i18n";
import { AgentRowButton } from "../../../components/AgentRows";
import { OverviewCard, OverviewFooter, OverviewHeading, OverviewSection } from "../../../components/OverviewSection";
import { InfoMark } from "../../../components/InfoMark";
import { Who } from "../../../components/Parties";
import { openDelegationDetail } from "../../../lib/delegationOpen";
import { delegationStatus } from "../../../lib/delegations";
import { useDelegationContext, useStatusWord } from "../../../lib/delegationsView";
import { formatAbsolute, formatWhen, useClock } from "../../../lib/time";
import { onlineCount } from "../../../lib/sidebar";
import { useProjectTabs } from "../../../lib/projectTabsView";
import { useUiPrefs } from "../../../lib/prefs";
import { editProjectRemark } from "../../../lib/projectMenus";
import { hostKey } from "../../../lib/hostKeys";
import { spendAmount, useProjectSpend } from "../../../lib/spend";
import { openUsageFor } from "../../../lib/usageScope";
import { services as app } from "../../app";
import { busyMembers, closedKind, FILL_MAX, idleMembers, memoryNeeds, serviceProblems, type ClosedKind } from "../overviewModel";
import { ItemBoundary } from "../../Outlet";
import type { ProjectTabEntry } from "../../../lib/projectTabs";
import type { ProjectTabProps } from "../../slots";
import { landing } from "./registry";
import type { ProjectPageProps } from "./types";
import { useOverviewData, type OverviewData } from "./useOverviewData";
import { useOverviewFill, type FillSpec } from "./overviewFill";
import { useProjectSlotProps } from "./addonSummary";
import { AddonOverviewCards } from "./ProjectAddons";

type Go = (page: string) => void;

export function OverviewPage({ hostId, projectId, project, narrow, open, pick }: ProjectPageProps) {
  const d = useOverviewData(hostId, projectId);
  const tabs = useProjectTabs(hostId);
  const tabNames = new Set(tabs.map((x) => x.tab));
  const name = project.presentation.display_name;
  const go: Go = (page) => open(page);
  const directorId = project.director_cutex_session_id ?? null;

  const latest = useLatestArtifacts(hostId, projectId, tabNames.has("artifacts"));
  const busyTotal = busyMembers(d.team.online, directorId, FILL_MAX).total;
  const main = narrow ? "one" : "main";
  const side = narrow ? "one" : "side";
  const specs: FillSpec[] = [
    { key: "needs", total: d.needs.length, col: main },
    { key: "active", total: d.active.length, col: main },
    { key: "done", total: d.closed.rows.length, col: main },
    { key: "artifacts", total: latest?.items.length ?? 0, col: main },
    { key: "team", total: busyTotal, col: side },
  ];
  const fill = useOverviewFill(specs);

  const needs = <NeedsSection d={d} hostId={hostId} setTab={go} shown={fill.shown("needs", d.needs.length)} />;
  const active = <ActiveSection d={d} hostId={hostId} setTab={go} shown={fill.shown("active", d.active.length)} />;
  const done = <DoneSection d={d} hostId={hostId} setTab={go} shown={fill.shown("done", d.closed.rows.length)} />;
  const artifacts = latest ? <ArtifactsSection list={latest} setTab={go} shown={fill.shown("artifacts", latest.items.length)} /> : null;
  const members = <MembersSection d={d} directorId={directorId} setTab={go} actions={<TeamActions pick={pick} />} shown={fill.shown("team", busyTotal)} />;
  const spend = <SpendSection hostId={hostId} projectId={projectId} projectName={name} />;
  const servicesMemory = <ServicesMemorySection services={d.services} memory={d.memory} tabs={tabNames} setTab={go} />;
  const slotProps = useProjectSlotProps(hostId, project, narrow, open);
  const addons = <AddonOverviewCards props={slotProps} />;

  return (
    <div ref={fill.ref} data-project-page="overview" data-project-overview={narrow ? "narrow" : "wide"}>
      <Head hostId={hostId} projectId={projectId} name={name} open={open} />
      {narrow ? (
        <div className="flex min-w-0 flex-col gap-5" data-overview-col="one">{needs}{active}{members}{done}{artifacts}{spend}{servicesMemory}{addons}</div>
      ) : (
        <div className="grid items-start gap-6" style={{ gridTemplateColumns: "minmax(0, 1fr) clamp(300px, 26%, 380px)" }}>
          <div className="flex min-w-0 flex-col gap-5" data-overview-col="main">{needs}{active}{done}{artifacts}{addons}</div>
          <aside className="flex min-w-0 flex-col gap-5" data-overview-col="side">{members}{spend}{servicesMemory}</aside>
        </div>
      )}
    </div>
  );
}

/** The 成员 heading's buttons: 换主管 / 添加成员 where the owner may. */
function TeamActions({ pick }: Pick<ProjectPageProps, "pick">) {
  const { t } = useI18n();
  const btn = "press-icon rounded p-1 font-normal text-subtle hover:bg-surface-2 hover:text-foreground disabled:opacity-40";
  return (
    <>
      {pick.director && (
        <button onClick={pick.director} title={t("projects.pickDirector")} aria-label={t("projects.pickDirector")} className={btn}>
          <Icon name="director" size="sm" />
        </button>
      )}
      {pick.add && (
        <button onClick={pick.add} title={t("projects.addMember")} aria-label={t("projects.addMember")} className={btn}>
          <Icon name="add" size="sm" />
        </button>
      )}
    </>
  );
}

/** One module's phrase of the count line (its `useSummary` hook), a link to its page. */
function TabSummary({ entry, props, onOpen }: { entry: ProjectTabEntry; props: ProjectTabProps; onOpen(): void }) {
  const text = entry.item.useSummary!(props);
  if (!text) return null;
  // The "·" separators come from CSS, so a phrase that says nothing leaves no stray dot.
  return (
    <span className="before:mr-1.5 before:content-['·'] first:before:content-none">
      <button onClick={onOpen} className="press rounded-sm hover:text-foreground hover:underline">
        {text}
      </button>
    </span>
  );
}

function TabSummaries({ tabs, hostId, projectId, onOpen }: { tabs: readonly { tab: string; entry: ProjectTabEntry | null }[]; hostId: string; projectId: string; onOpen(tab: string): void }) {
  const props = useMemo(() => ({ hostId, projectId }), [hostId, projectId]);
  const items = tabs.filter((x): x is { tab: string; entry: ProjectTabEntry } => !!x.entry?.item.useSummary);
  if (!items.length) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 empty:hidden" data-project-summaries="">
      {items.map((x) => (
        <ItemBoundary key={x.entry.item.id} moduleId={x.entry.moduleId} resetKey={`${hostId}|${projectId}`}>
          <TabSummary entry={x.entry} props={props} onOpen={() => onOpen(x.tab)} />
        </ItemBoundary>
      ))}
    </span>
  );
}

function When({ iso }: { iso: string | null | undefined }) {
  const { locale } = useI18n();
  const now = useClock();
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return null;
  return <span className="shrink-0 text-xs text-subtle tabular-nums" title={formatAbsolute(ms / 1000)}>{formatWhen(ms / 1000, now, locale)}</span>;
}

const ROW = "press flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2/60";

/** The line above the sections: the device's remark (or 「添加本机备注」) left, the tabs' counts and today's spend right. */
function Head({ hostId, projectId, name, open }: { hostId: string; projectId: string; name: string; open: ProjectPageProps["open"] }) {
  const { t } = useI18n();
  const { projectRemarks } = useUiPrefs();
  const remark = projectRemarks[hostKey(hostId, projectId)] ?? "";
  const tabs = useProjectTabs(hostId);
  const spend = useProjectSpend(hostId, projectId, name);
  const edit = () => void editProjectRemark(projectId, hostId, name, t);
  const today = spend && (spend.today.tokens > 0 || (spend.today.cost ?? 0) > 0) ? spendAmount(spend.today, spend.currency, (n) => t("projects.overview.spendTokens", { amount: n })) : null;
  return (
    <div className="mb-4 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle" data-overview-head="">
      <span className="flex min-w-0 items-center gap-1.5" data-project-remark="">
        <Icon name="note" size="sm" className="shrink-0" label={t("remark.label")} />
        {remark ? (
          <>
            <span className="min-w-0 truncate" title={`${remark}\n${t("remark.tooltip")}`}>{remark}</span>
            <button onClick={edit} title={t("remark.edit")} aria-label={t("remark.edit")} className="press-icon shrink-0 rounded p-0.5 hover:bg-surface-2 hover:text-foreground">
              <Icon name="edit" size="xs" />
            </button>
          </>
        ) : (
          <button onClick={edit} title={t("remark.tooltip")} className="press shrink-0 rounded-sm hover:text-foreground hover:underline">
            {t("remark.add")}
          </button>
        )}
      </span>
      <span className="ml-auto flex min-w-0 flex-wrap items-center gap-x-1.5">
        <TabSummaries tabs={tabs} hostId={hostId} projectId={projectId} onOpen={(tab) => { const to = landing(tab); open(to.page, to.focus ?? undefined); }} />
        {today && <span className="before:mr-1.5 before:content-['·'] first:before:content-none" data-overview-spend-today="">{t("projects.overview.spendHead", { amount: today })}</span>}
      </span>
    </div>
  );
}

/** 需要你: agents waiting for the owner and delegations that need them; nothing at all when there is neither. */
function NeedsSection({ d, hostId, setTab, shown }: { d: OverviewData; hostId: string; setTab(tab: string): void; shown: number }) {
  const { t } = useI18n();
  if (d.waiting.length === 0 && d.needs.length === 0) return null;
  return (
    <section data-overview-block="needs">
      <OverviewHeading title={t("projects.needsYou")} count={d.waiting.length + d.needs.length} link={t("projects.overview.needsAll")} onLink={() => setTab("delegations")} />
      {d.waiting.length > 0 && (
        <div className={d.needs.length ? "mb-2" : undefined}>
          <OverviewCard tone="warn">{d.waiting.map((row) => <AgentRowButton key={row.id} row={row} compact />)}</OverviewCard>
        </div>
      )}
      {d.needs.length > 0 && (
        <OverviewCard tone="warn">
          {d.needs.slice(0, shown).map((row) => <ActiveRow key={row.askId} d={row} hostId={hostId} setTab={setTab} needs fill="needs" />)}
          {d.needs.length > shown && <div data-fill-footer="needs"><OverviewFooter link={t("projects.allTasks")} onLink={() => setTab("delegations")}>{t("projects.overview.needsMore", { n: d.needs.length - shown })}</OverviewFooter></div>}
        </OverviewCard>
      )}
    </section>
  );
}

/** A row of 进行中 / 需要你: the title gets the line; the id, who does it (and what it waits for) go under it. */
function ActiveRow({ d, hostId, setTab, needs = false, fill }: { d: AskSummary; hostId: string; setTab(tab: string): void; needs?: boolean; fill: string }) {
  const ctxOf = useDelegationContext();
  const word = useStatusWord();
  const status = needs ? word(delegationStatus(d, ctxOf(d)), d.targetName ?? "") : null;
  return (
    <button className={`${ROW} items-start`} onClick={() => openDelegationDetail(hostId, d.askId, { title: d.title, fallback: () => setTab("delegations") })} data-overview-active-row={d.askId} data-fill-row={fill}>
      <span className={`mt-[7px] size-1.5 shrink-0 rounded-full ${needs ? "bg-warn" : "bg-accent"}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm" title={d.title}>{d.title}</span>
        <span className="flex min-w-0 items-center gap-1 text-xs text-subtle">
          <span className="font-mono">#{d.askId.replace(/^ask-/, "").slice(0, 7)}</span>
          <span>·</span>
          <span className="min-w-0 truncate"><Who id={d.target} name={d.targetName ?? null} size={16} hostId={hostId} strong /></span>
          {status && <><span>·</span><span className="shrink-0 text-warn-text">{status}</span></>}
        </span>
      </span>
      <span className="shrink-0 pt-0.5"><When iso={d.updatedAt} /></span>
    </button>
  );
}

function ActiveSection({ d, hostId, setTab, shown }: { d: OverviewData; hostId: string; setTab(tab: string): void; shown: number }) {
  const { t } = useI18n();
  const more = d.active.length - shown;
  return (
    <section data-overview-block="active">
      <OverviewHeading title={t("projects.activeTasks")} count={d.active.length || undefined} link={t("projects.allTasks")} onLink={() => setTab("delegations")} />
      {d.active.length > 0 ? (
        <OverviewCard>
          {d.active.slice(0, shown).map((row) => <ActiveRow key={row.askId} d={row} hostId={hostId} setTab={setTab} fill="active" />)}
          {more > 0 && <div data-fill-footer="active"><OverviewFooter link={t("projects.allTasks")} onLink={() => setTab("delegations")}>{t("projects.overview.activeMore", { n: more })}</OverviewFooter></div>}
        </OverviewCard>
      ) : (
        <p className="px-1 text-sm text-subtle">{t("projects.overview.noneActive")}</p>
      )}
    </section>
  );
}

const KIND_ICON: Record<ClosedKind, { name: IconName; tone: string }> = { done: { name: "checked", tone: "text-ok" }, failed: { name: "failed", tone: "text-danger" }, stopped: { name: "stopped", tone: "text-subtle" } };

function DoneSection({ d, hostId, setTab, shown }: { d: OverviewData; hostId: string; setTab(tab: string): void; shown: number }) {
  const { t } = useI18n();
  if (d.closed.rows.length === 0) return null;
  const more = d.closed.total - shown;
  return (
    <section data-overview-block="done">
      <OverviewHeading title={t("projects.overview.recentDone")} count={t("projects.overview.today", { done: d.closed.today.done, failed: d.closed.today.failed })} link={t("projects.allTasks")} onLink={() => setTab("delegations")} />
      <OverviewCard>
        {d.closed.rows.slice(0, shown).map((row) => {
          const kind = closedKind(row);
          const look = KIND_ICON[kind];
          const who = row.targetName ?? "";
          const result = row.answerPreview?.split("\n").find((line) => line.trim())?.trim() ?? "";
          return (
            <button key={row.askId} data-closed-kind={kind} data-fill-row="done" onClick={() => openDelegationDetail(hostId, row.askId, { title: row.title, fallback: () => setTab("delegations") })} className={ROW}>
              <Icon name={look.name} size="sm" label={t(`projects.overview.kind.${kind}` as MessageKey)} className={look.tone} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm" title={row.title}>{row.title}</span>
                {(who || result) && (
                  <span className="block truncate text-xs text-subtle" title={result || undefined}>
                    {who && <span className="font-semibold">{who}</span>}
                    {who && result && "："}
                    {result}
                  </span>
                )}
              </span>
              <When iso={row.closedAt ?? row.updatedAt} />
            </button>
          );
        })}
        {more > 0 && <div data-fill-footer="done"><OverviewFooter link={t("projects.allTasks")} onLink={() => setTab("delegations")}>{t("projects.overview.doneMore", { n: more })}</OverviewFooter></div>}
      </OverviewCard>
    </section>
  );
}

/** 最新成果: one page of the project's library (newest first); hidden while loading, on an error or with none. */
function useLatestArtifacts(hostId: string, projectId: string, enabled: boolean): { items: ArtifactSummary[]; more: boolean } | null {
  const [list, setList] = useState<{ key: string; items: ArtifactSummary[]; more: boolean } | null>(null);
  const key = `${hostId}|${projectId}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    app
      .daemonFor(hostId)
      .artifactStoreList({ project: projectId, archived: "false", limit: 20 })
      .then(
        (r) => live && setList({ key, items: [...(r?.items ?? [])].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), more: !!r?.nextCursor }),
        () => live && setList({ key, items: [], more: false }),
      );
    return () => { live = false; };
  }, [hostId, projectId, key, enabled]);
  return enabled && list && list.key === key ? list : null;
}

function ArtifactsSection({ list, setTab, shown }: { list: { items: ArtifactSummary[]; more: boolean }; setTab(tab: string): void; shown: number }) {
  const { t } = useI18n();
  if (list.items.length === 0) return null;
  const more = list.items.length - shown;
  return (
    <OverviewSection title={t("projects.overview.latestArtifacts")} count={list.more ? `${list.items.length}+` : list.items.length} link={t("projects.overview.artifactsAll")} onLink={() => setTab("artifacts")} data-overview-block="artifacts">
      {list.items.slice(0, shown).map((a) => (
        <button key={a.artifactId} onClick={() => setTab("artifacts")} className={ROW} data-fill-row="artifacts">
          <Icon name="artifact" size="sm" className="text-subtle" />
          <span className="min-w-0 flex-1 truncate text-sm" title={a.name}>{a.name}</span>
          <When iso={a.updatedAt} />
        </button>
      ))}
      {(more > 0 || list.more) && (
        <div data-fill-footer="artifacts">
          <OverviewFooter link={t("projects.overview.artifactsAll")} onLink={() => setTab("artifacts")}>{t("projects.overview.artifactsMore", { n: list.more ? `${more}+` : more })}</OverviewFooter>
        </div>
      )}
    </OverviewSection>
  );
}

/** 成员: the Director, then who is working (as many as the page has room for, ./overviewFill), the rest as counts. */
function MembersSection({ d, directorId, setTab, actions, shown }: { d: OverviewData; directorId: string | null; setTab(tab: string): void; actions?: ReactNode; shown: number }) {
  const { t } = useI18n();
  const all = [...d.team.online, ...d.team.offline];
  const director = all.find((r) => r.id === directorId) ?? null;
  const busy = busyMembers(d.team.online, directorId, shown);
  const idle = idleMembers(d.team.online, directorId);
  const rest = [busy.more > 0 && t("projects.overview.busyMore", { n: busy.more }), idle > 0 && t("projects.overview.idle", { n: idle })].filter(Boolean).join(" · ");
  return (
    <section data-overview-block="team">
      <OverviewHeading title={t("projects.team")} count={all.length ? t("projects.teamOnline", { online: onlineCount(d.team), total: all.length }) : undefined} actions={actions} link={t("projects.overview.membersAll")} onLink={() => setTab("members")} />
      <OverviewCard>
        {director && <AgentRowButton row={director} />}
        {busy.total > 0 && <p className="px-2 pt-1.5 pb-0.5 text-xs text-subtle">{t("projects.overview.busy", { n: busy.total })}</p>}
        {busy.shown.map((row) => <div key={row.id} data-fill-row="team"><AgentRowButton row={row} compact /></div>)}
        {rest && <p className="px-2 py-1 text-xs text-subtle" data-overview-members-rest="">{rest}</p>}
        {all.length === 0 && <p className="px-2 py-2 text-xs text-subtle">{t("projects.noMembers")}</p>}
      </OverviewCard>
    </section>
  );
}

/** 花费 (owner 2026-12-03, as on the phone): today and the last 7 days at API prices, the members that cost most; the
 *  host's usage ledger (lib/spend). Nothing when the host has no ledger or the project used nothing. */
function SpendSection({ hostId, projectId, projectName }: { hostId: string; projectId: string; projectName: string }) {
  const { t } = useI18n();
  const spend = useProjectSpend(hostId, projectId, projectName);
  if (!spend) return null;
  const amount = (line: Parameters<typeof spendAmount>[0]) => spendAmount(line, spend.currency, (n) => t("projects.overview.spendTokens", { amount: n }));
  const open = () => openUsageFor({ kind: "project", hostId, id: projectId, name: projectName });
  const top = spend.members.slice(0, 3);
  return (
    <section data-overview-block="spend">
      <OverviewHeading title={t("projects.overview.spend")} actions={<InfoMark text={t("projects.overview.spendInfo")} />} link={t("projects.overview.spendUsage")} onLink={open} />
      <OverviewCard>
        <button onClick={open} className="press grid w-full grid-cols-2 gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2/60" data-spend-totals="">
          <span className="min-w-0">
            <span className="block text-xs text-subtle">{t("projects.overview.spendToday")}</span>
            <span className="block truncate text-base font-semibold tabular-nums" data-spend="today">{amount(spend.today)}</span>
          </span>
          <span className="min-w-0">
            <span className="block text-xs text-subtle">{t("projects.overview.spendWeek")}</span>
            <span className="block truncate text-base font-semibold tabular-nums" data-spend="week">{amount(spend.week)}</span>
          </span>
        </button>
        {top.map((m) => (
          <button key={m.key} onClick={() => openUsageFor({ kind: "agent", hostId, id: m.key, name: m.name ?? m.key })} className="press flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-surface-2/60" data-spend-member={m.key}>
            <span className="min-w-0 flex-1 truncate font-semibold">{m.name ?? m.key}</span>
            <span className="shrink-0 text-xs text-muted tabular-nums">{amount(m)}</span>
          </button>
        ))}
        {spend.unpriced && (
          <OverviewFooter>
            <span className="inline-flex items-center gap-1 text-warn" data-spend-unpriced="">
              {t("projects.overview.spendUnpriced")}
              <InfoMark text={t("projects.overview.spendUnpricedInfo")} size={12} />
            </span>
          </OverviewFooter>
        )}
      </OverviewCard>
    </section>
  );
}

/** 服务 and 记忆 share one card: one status line each, opening its page. */
function ServicesMemorySection({ services, memory, tabs, setTab }: { services: ServiceView[]; memory: ProjectMemoryView | null | undefined; tabs: ReadonlySet<string>; setTab(tab: string): void }) {
  const { t } = useI18n();
  const showServices = tabs.has("services") && services.length > 0;
  const showMemory = tabs.has("memory") && memory !== undefined;
  if (!showServices && !showMemory) return null;
  const { problems } = serviceProblems(services);
  const needs = memoryNeeds(memory);
  return (
    <section data-overview-block="services-memory">
      <OverviewHeading title={t("projects.overview.servicesMemory")} />
      <OverviewCard>
        {showServices && (
          <button onClick={() => setTab("services")} className={ROW} data-overview-line="services">
            <Icon name="service" size="sm" className="text-subtle" />
            <span className="flex-1 text-sm">{t("projects.overview.servicesLine", { n: services.length })}</span>
            {problems.length > 0 ? (
              <span className="text-xs text-warn-text">{t("projects.overview.servicesBad", { n: problems.length })}</span>
            ) : (
              <span className="flex items-center gap-1 text-xs text-subtle"><span className="size-1.5 rounded-full bg-ok" />{t("projects.overview.servicesOk")}</span>
            )}
            <Icon name="forward" size="sm" className="text-subtle" />
          </button>
        )}
        {showMemory && (
          <button onClick={() => setTab("memory")} className={ROW} data-overview-line="memory">
            <Icon name="memory" size="sm" className="text-subtle" />
            <span className="flex-1 text-sm">{t("projects.overview.memoryLine", { n: memory?.entries.length ?? 0 })}</span>
            {needs > 0 && <span className="text-xs text-warn-text">{t("projects.overview.memoryNeeds", { n: needs })}</span>}
            <Icon name="forward" size="sm" className="text-subtle" />
          </button>
        )}
      </OverviewCard>
    </section>
  );
}
