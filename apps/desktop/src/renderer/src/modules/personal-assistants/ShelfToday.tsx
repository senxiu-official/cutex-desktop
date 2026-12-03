// The À LA UNE tab (the former 今日, owner 2026-11-29). Decisions get the first screen (research 2026-11-28): 待你确认 as short rows with only the selected one
// open as its confirm card (the first by default, owner 2026-11-29; the recipient written on the action), 在办 as rows
// saying who acts next, then the brief (time, sources, three lines), 接下来 (today's reminders, calendar and 定期任务
// runs on one time line, past ones folded), 完整议程 (the former page's 议程 — due today, the calendar with 导入 / 替换 /
// 清除, reminders and today's runs — opened in place) and 全部请求, and the quick-add bar. A quiet
// day says so in one line. Wide (the owner's half-screen Shelf): decisions on the left, the brief and time line on the
// right, each scrolling on its own; the open card shows its details. Sections follow the project view: px-3 rows, a
// border between sections, text-meta headings with a CountBadge.
import { useMemo, useState, type ReactNode } from "react";
import { EVENT_ICONS } from "../../lib/eventIcons";
import { TriangleAlert, CalendarDays, CircleCheck, ChevronDown, ChevronRight, Repeat, Sparkles } from "lucide-react";
import { useI18n, type MessageKey } from "../../i18n";
import { CountBadge } from "../../components/Tag";
import type { PaAssistant, PaRequest } from "../../../../shared/personalAssistants";
import { requestGroup } from "../../lib/personalAssistants";
import { relativeTime } from "../../lib/sidebarView";
import { services } from "../app";
import { RequestCard, RequestMarker } from "./RequestCard";
import { RequestStatusTag, ResultBits } from "./RequestResults";
import { projectName, sessionName, type PaHost } from "./paHooks";
import { askAssistant, hhmm, useBrief, useTodayTimeline, type TimelineItem } from "./shelfData";
import { useSetShelf, useShelf } from "./shelfModel";
import { ProjectName } from "./PaMentions";
import { AgendaCard } from "./AgendaCard";
import { usePa } from "../../lib/personalAssistantStore";
import { Avatar } from "../../components/Avatar";
import { useAgentAvatar } from "../../lib/agentAvatar";
import { QuickAdd } from "./QuickAdd";
import { usePendingCreations } from "./projectCreations";
import { CreationProgress } from "./CreationProgress";
import { ProjectCreationCard } from "../../components/ProjectCreationCard";
import { RemoteOwnerSection } from "./RemoteOwnerCards";
import { useRemoteOwnerCards } from "./remoteOwner";
import { usePeerLabels } from "./remoteHosts";
import { PA_CROSS_HOST_SCOPE_FEATURE } from "./phase1Contract";

const whereOf = (r: PaRequest, host: PaHost | undefined, hosts: readonly PaHost[]) => (r.projectRef && r.projectRef.instanceId !== host?.instanceId ? hosts.find((h) => h.instanceId === r.projectRef!.instanceId) : host);

export function ShelfToday({ hostId, host, hosts, assistant, requests, readOnly, wide }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; requests: readonly PaRequest[]; readOnly: boolean; wide: boolean }) {
  const { t } = useI18n();
  const decide = requests.filter((r) => requestGroup(r.state) === "decide");
  const open = requests.filter((r) => requestGroup(r.state) === "open");
  const timeline = useTodayTimeline(hostId, host, assistant);
  const now = Date.now();
  const creations = usePendingCreations(hostId, assistant.id);
  // r308: requests to projects on other hosts that wait for the owner (nothing asked on hosts without the feature).
  const remote = useRemoteOwnerCards(hostId, host, assistant.id);
  const crossHost = !!host?.featureSet?.has(PA_CROSS_HOST_SCOPE_FEATURE);
  const peers = usePeerLabels(hostId, crossHost && !!host?.online && !!remote.items?.length);
  const remoteCount = remote.items?.length ?? 0;
  const quiet = decide.length === 0 && open.length === 0 && creations.length === 0 && remoteCount === 0;
  const setShelf = useSetShelf();
  const agenda = useShelf((s) => s.agenda);
  const view = usePa((s) => s.byHost[hostId]?.views[assistant.id] ?? null);
  const decisions = (
    <>
      {quiet && (
        <div className="mx-3 mt-2.5 mb-1 flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-ui/[inherit] text-muted" data-pa-shelf-quiet="">
          <CircleCheck size={14} className="shrink-0 text-ok" aria-hidden />
          {t("personal-assistants.shelf.quiet")}
        </div>
      )}
      {creations.length > 0 && (
        <Section first title={t("personal-assistants.todayView.newProjects")} count={<CountBadge count={creations.length} tone="attention" />} attr="new-projects">
          <div className="flex flex-col gap-2 px-3 pb-1">
            {creations.map((record) => <ProjectCreationCard key={record.approvalId} record={record} hostId={hostId} variant="assistant" stale={readOnly} />)}
          </div>
        </Section>
      )}
      <CreationProgress hostId={hostId} host={host} assistant={assistant} />
      {decide.length > 0 && (
        <Section first={creations.length === 0} title={t("personal-assistants.todayView.decide")} count={<CountBadge count={decide.length} tone="attention" />} attr="decide">
          <DecideRows hostId={hostId} host={host} hosts={hosts} assistant={assistant} rows={decide} readOnly={readOnly} details={wide} />
        </Section>
      )}
      <RemoteOwnerSection hostId={hostId} host={host} hosts={hosts} peers={peers} cards={remote} readOnly={readOnly} first={decide.length === 0 && creations.length === 0} />
      {open.length > 0 && (
        <Section first={decide.length === 0 && creations.length === 0 && remoteCount === 0} title={t("personal-assistants.todayView.open")} count={<CountBadge count={open.length} tone="accent" />} attr="open">
          <InFlightRows hostId={hostId} host={host} hosts={hosts} assistant={assistant} rows={open} readOnly={readOnly} />
        </Section>
      )}
    </>
  );
  const day = (
    <>
      <BriefSection hostId={hostId} host={host} assistant={assistant} first={wide} />
      <Section title={t("personal-assistants.shelf.next")} attr="next">
        <Timeline items={timeline.items} error={timeline.error} now={now} />
      </Section>
      <div className="flex items-center gap-3 border-t border-border px-3 py-2 text-caption/[inherit]" data-pa-shelf-links="">
        <LinkButton onClick={() => setShelf({ agenda: !agenda })} expanded={agenda}>{agenda ? t("personal-assistants.alaune.hideAgenda") : t("personal-assistants.shelf.fullAgenda")}</LinkButton>
        <LinkButton onClick={() => setShelf({ tab: "requests", requests: "done", project: null })}>{t("personal-assistants.shelf.allRequests")}</LinkButton>
      </div>
      {agenda && view && (
        <div className="border-t border-border px-3 py-2" data-pa-shelf-agenda="">
          <AgendaCard hostId={hostId} view={view} host={host} refreshKey={timeline.items?.length ?? 0} readOnly={readOnly} onOpenRequest={(id) => setShelf({ tab: "requests", requests: "decide", project: null, focusRequest: id })} inPlace />
        </div>
      )}
    </>
  );
  return (
    <div className="flex h-full min-h-0 flex-col" data-pa-shelf-today="" data-pa-shelf-wide={wide ? "" : undefined}>
      {wide ? (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-h-0 overflow-y-auto pb-1" data-pa-scroll="" data-pa-shelf-col="decisions">{decisions}</div>
          <div className="min-h-0 overflow-y-auto border-l border-border pb-1" data-pa-scroll="" data-pa-shelf-col="day">{day}</div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-1" data-pa-scroll="">
          {decisions}
          {day}
        </div>
      )}
      <QuickAdd hostId={hostId} host={host} assistant={assistant} readOnly={readOnly} onAdded={timeline.reload} />
    </div>
  );
}

export function Section({ title, count, extra, children, attr, first = false }: { title: string; count?: ReactNode; extra?: ReactNode; children: ReactNode; attr: string; first?: boolean }) {
  return (
    <section className={first ? "" : "border-t border-border"} data-pa-shelf-section={attr}>
      <h3 className="flex min-w-0 items-center gap-1.5 px-3 pt-2.5 pb-1.5 text-meta/[inherit] font-semibold">
        {title}
        {count}
        <span className="flex-1" />
        {extra}
      </h3>
      {children}
    </section>
  );
}

function LinkButton({ onClick, children, expanded }: { onClick(): void; children: ReactNode; expanded?: boolean }) {
  return <button type="button" className="press rounded-sm text-caption/[inherit] font-normal text-accent hover:underline" onClick={onClick} aria-expanded={expanded}>{children}</button>;
}

/** A request with the assistant it is from (全部 lists several assistants' together). */
export interface PaItem {
  hostId: string;
  assistant: PaAssistant;
  request: PaRequest;
}

/** The assistant a row is from (全部): its avatar and name, small. */
export function AssistantTag({ hostId, assistant, size = 14, strong = false }: { hostId: string; assistant: PaAssistant; size?: number; strong?: boolean }) {
  // Its face from the one source (lib/agentAvatar): any host, archived too, live after 头像….
  const avatar = useAgentAvatar(assistant.sessionId);
  return (
    <span className={`inline-flex min-w-0 shrink-0 items-center gap-1 text-caption/[inherit] ${strong ? "font-medium text-muted" : "text-subtle"}`} data-pa-row-assistant={assistant.id}>
      <Avatar name={assistant.config.name} avatar={avatar} seed={assistant.sessionId ?? assistant.id} size={size} />
      <span className="truncate">{assistant.config.name}</span>
    </span>
  );
}

/**
 * 待你确认 rows: outcome, project · host, and a warning when the project's Director is no longer the one the draft named.
 * The selected row (the first by default, or one an entry asked for) is its confirm card.
 */
export function DecideRows({ hostId, hosts, assistant, rows, readOnly, details = false }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; rows: readonly PaRequest[]; readOnly: boolean; /** The open card shows its details (a wide Shelf). */ details?: boolean }) {
  return <DecideList items={rows.map((request) => ({ hostId, assistant, request }))} hosts={hosts} readOnly={() => readOnly} details={details} />;
}

/** 待你确认 of one or several assistants (`labelled`: each row says whose it is). */
export function DecideList({ items, hosts, readOnly, details = false, labelled = false, openFirst = true }: { items: readonly PaItem[]; hosts: readonly PaHost[]; readOnly(hostId: string): boolean; details?: boolean; labelled?: boolean; /** The first row opens as its card when nothing was asked for (one list of several: only the first). */ openFirst?: boolean }) {
  const { t } = useI18n();
  const asked = useShelf((s) => s.focusRequest);
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const selected = picked === undefined ? (asked && items.some((i) => i.request.id === asked) ? asked : openFirst ? items[0]?.request.id ?? null : null) : picked;
  return (
    <ul className="pb-1.5" data-pa-decide-rows="">
      {items.map(({ hostId, assistant, request: r }) => {
        const host = hosts.find((h) => h.hostId === hostId);
        const where = whereOf(r, host, hosts);
        const edit = () => askAssistant(hostId, assistant, editText(t("personal-assistants.shelf.editPrompt"), r));
        if (r.id === selected) {
          return (
            <li key={`${hostId}\n${r.id}`}>
              {labelled && <div className="px-3 pb-0.5"><AssistantTag hostId={hostId} assistant={assistant} /></div>}
              <RequestCard hostId={hostId} assistant={assistant} request={r} host={where ?? host} readOnly={readOnly(hostId)} compact details={details} onEdit={edit} onCollapse={() => setPicked(null)} />
            </li>
          );
        }
        const now = where?.projects.find((p) => p.project_id === r.projectId)?.director_cutex_session_id ?? null;
        const changed = !!r.director?.sessionId && !!now && now !== r.director.sessionId;
        return (
          <li key={`${hostId}\n${r.id}`}>
            <button type="button" className="press flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left hover:bg-hover" onClick={() => setPicked(r.id)} data-pa-decide-row={r.id}>
              <span className="size-1.5 shrink-0 rounded-full bg-attention" aria-hidden />
              {labelled && <span className="max-w-[28%] shrink-0"><AssistantTag hostId={hostId} assistant={assistant} /></span>}
              <span className="min-w-0 flex-1 truncate text-ui/[inherit]">{r.outcome}</span>
              {changed && (
                <span className="inline-flex shrink-0 items-center gap-0.5 text-caption/[inherit] text-warn" data-tip={t("personal-assistants.shelf.seatChangedHint", { name: sessionName(where, now) ?? now })} data-pa-row-seat-changed="">
                  <TriangleAlert size={11} aria-hidden />{t("personal-assistants.shelf.seatChanged")}
                </span>
              )}
              <span className="max-w-[40%] shrink-0 truncate text-caption/[inherit] text-subtle"><ProjectName host={where} projectId={r.projectId} />{where && where.hostId !== hostId ? ` · ${where.label}` : ""}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 在办 rows: state, outcome, who acts next, project · how long ago; a row opens its full card. */
export function InFlightRows({ hostId, hosts, assistant, rows, readOnly }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; rows: readonly PaRequest[]; readOnly: boolean }) {
  return <InFlightList items={rows.map((request) => ({ hostId, assistant, request }))} hosts={hosts} readOnly={() => readOnly} />;
}

/** 在办 of one or several assistants (`labelled`: each row says whose it is). */
export function InFlightList({ items, hosts, readOnly, labelled = false }: { items: readonly PaItem[]; hosts: readonly PaHost[]; readOnly(hostId: string): boolean; labelled?: boolean }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <ul className="pb-1.5">
      {items.map(({ hostId, assistant, request: r }) => {
        const host = hosts.find((h) => h.hostId === hostId);
        const where = whereOf(r, host, hosts);
        const at = Date.parse(r.updatedAt);
        const next = ["queued", "accepted", "clarification"].includes(r.state) ? t(`personal-assistants.shelf.nextActor.${r.state}` as MessageKey) : null;
        return (
          <li key={`${hostId}\n${r.id}`}>
            <button type="button" className="press flex w-full min-w-0 items-start gap-2 px-3 py-1.5 text-left hover:bg-hover" aria-expanded={opened === r.id} onClick={() => setOpened(opened === r.id ? null : r.id)} data-pa-shelf-request={r.id}>
              <RequestStatusTag hostId={hostId} request={r} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui/[inherit]">{r.outcome}</span>
                <ResultBits hostId={hostId} request={r} line />
                <span className="flex min-w-0 items-center gap-1 truncate text-caption/[inherit] text-subtle">
                  {/* r303 passive marker first on the who-acts-next line (the state column keeps its width). */}
                  <RequestMarker hostId={hostId} request={r} />
                  {labelled && <><AssistantTag hostId={hostId} assistant={assistant} size={12} /><span aria-hidden>·</span></>}
                  {next && <span className={r.state === "clarification" ? "text-attention" : ""}>{next} · </span>}
                  <ProjectName host={where} projectId={r.projectId} />{where && where.hostId !== hostId ? ` · ${where.label}` : ""}{Number.isFinite(at) ? ` · ${relativeTime(at)}` : ""}
                </span>
              </span>
            </button>
            {opened === r.id && <div className="px-3"><RequestCard hostId={hostId} assistant={assistant} request={r} host={where ?? host} readOnly={readOnly(hostId)} /></div>}
          </li>
        );
      })}
    </ul>
  );
}

/** 改…: the text put into the assistant's input box (the owner adds what to change and sends it). */
const editText = (prompt: string, r: PaRequest) => `${prompt}\n> ${r.outcome}\n\n`;

/**
 * 请求 on a wide Shelf: the list on the left (state, outcome, project · host), the selected request's card on the right
 * (the one an entry asked for, else the first). A 待你确认 one is the confirm card with its details.
 */
export function RequestSplit({ hostId, host, hosts, assistant, rows, readOnly }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; rows: readonly PaRequest[]; readOnly: boolean }) {
  const { t } = useI18n();
  const asked = useShelf((s) => s.focusRequest);
  const [picked, setPicked] = useState<string | null>(null);
  const sel = rows.find((r) => r.id === picked) ?? rows.find((r) => r.id === asked) ?? rows[0];
  const where = sel ? whereOf(sel, host, hosts) : undefined;
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] border-t border-border" data-pa-request-split="">
      <ul className="min-w-0 border-r border-border py-1">
        {rows.map((r) => {
          const w = whereOf(r, host, hosts);
          const on = r.id === sel?.id;
          return (
            <li key={r.id}>
              <button type="button" aria-current={on || undefined} onClick={() => setPicked(r.id)} data-pa-split-row={r.id}
                className={`press flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left ${on ? "bg-surface-2" : "hover:bg-hover"}`}>
                <RequestStatusTag hostId={hostId} request={r} />
                <RequestMarker hostId={hostId} request={r} />
                <span className="min-w-0 flex-1 truncate text-ui/[inherit]">{r.outcome}</span>
                <ResultBits hostId={hostId} request={r} />
                <span className="max-w-[40%] shrink-0 truncate text-caption/[inherit] text-subtle"><ProjectName host={w} projectId={r.projectId} />{w && w.hostId !== hostId ? ` · ${w.label}` : ""}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="min-w-0 pt-2" data-pa-split-card={sel?.id ?? ""}>
        {sel && (requestGroup(sel.state) === "decide"
          ? <RequestCard key={sel.id} hostId={hostId} assistant={assistant} request={sel} host={where ?? host} readOnly={readOnly} compact details onEdit={() => askAssistant(hostId, assistant, editText(t("personal-assistants.shelf.editPrompt"), sel))} />
          : <div className="px-3"><RequestCard key={sel.id} hostId={hostId} assistant={assistant} request={sel} host={where ?? host} readOnly={readOnly} /></div>)}
      </div>
    </div>
  );
}

/** 简报: written at, its source kinds, three lines (展开 for all); 简报时间 opens 管理 › 设置. */
function BriefSection({ hostId, host, assistant, first = false }: { hostId: string; host: PaHost | undefined; assistant: PaAssistant; first?: boolean }) {
  const { t } = useI18n();
  const { brief, error } = useBrief(hostId, host, assistant);
  const [more, setMore] = useState(false);
  const setShelf = useSetShelf();
  if (brief === null) {
    return (
      <Section first={first} title={t("personal-assistants.todayView.brief")} attr="brief">
        <div className="px-3 pb-2.5 text-meta/[inherit] text-subtle" data-pa-brief-unsupported="">{t("personal-assistants.todayView.briefUnsupported")}</div>
      </Section>
    );
  }
  const times = <LinkButton onClick={() => setShelf({ tab: "settings" })}>{t("personal-assistants.todayView.briefTimes")}</LinkButton>;
  const sub = brief?.latest ? hhmm(Date.parse(brief.latest.at)) : null;
  return (
    <Section first={first} title={t("personal-assistants.todayView.brief")} count={sub ? <span className="font-normal text-subtle">{sub}</span> : null} extra={times} attr="brief">
      <div className="px-3 pb-2.5" data-pa-brief-section="">
        {error ? <div className="text-caption/[inherit] text-danger">{error}</div>
          : brief === undefined ? <div className="text-meta/[inherit] text-subtle">{t("personal-assistants.rail.loading")}</div>
          : !brief.latest ? <div className="text-meta/[inherit] text-subtle" data-pa-brief-off="">{brief.pending?.queued ? t("personal-assistants.todayView.briefWriting", { time: hhmm(Date.parse(brief.pending.scheduledAt)) }) : brief.times.length ? t("personal-assistants.todayView.briefPending", { times: brief.times.join("、") }) : t("personal-assistants.todayView.briefOff")}</div>
          : (
            <>
              {brief.stale && <div className="mb-1 text-caption/[inherit] text-warn" data-pa-brief-stale="">{t("personal-assistants.todayView.briefStale")}</div>}
              {brief.pending?.queued && <div className="mb-1 text-caption/[inherit] text-subtle" data-pa-brief-writing={brief.pending.runId}>{t("personal-assistants.todayView.briefWriting", { time: hhmm(Date.parse(brief.pending.scheduledAt)) })}</div>}
              <div className={`text-ui/[inherit] whitespace-pre-wrap ${more ? "" : "line-clamp-3"}`} data-pa-brief="">{brief.latest.text}</div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1 text-caption/[inherit] text-subtle">
                {brief.latest.sources.length > 0 && <Sparkles size={11} aria-hidden />}
                {brief.latest.sources.map((s) => <span key={s} className="rounded-full bg-surface-2 px-1.5 py-px">{t(`personal-assistants.shelf.source.${s}` as MessageKey, {}) || s}</span>)}
                <span className="flex-1" />
                <button type="button" className="press rounded-sm text-accent hover:underline" onClick={() => setMore(!more)} aria-expanded={more}>{more ? t("personal-assistants.shelf.less") : t("personal-assistants.shelf.more")}</button>
              </div>
            </>
          )}
      </div>
    </Section>
  );
}

// A reminder is an alarm: the conversation's alarm icon (lib/eventIcons), as in 历史 and the queue.
const KIND_ICON = { reminder: EVENT_ICONS.alarm, event: CalendarDays, schedule: Repeat } as const;

/** 接下来: one time line; what already passed folds into one row. */
function Timeline({ items, error, now }: { items: TimelineItem[] | null; error: string | null; now: number }) {
  const { t } = useI18n();
  const [showPast, setShowPast] = useState(false);
  const { past, later } = useMemo(() => ({ past: (items ?? []).filter((i) => (i.until ?? i.at) < now), later: (items ?? []).filter((i) => (i.until ?? i.at) >= now) }), [items, now]);
  if (error) return <div className="px-3 pb-2 text-caption/[inherit] text-danger">{error}</div>;
  if (items === null) return <div className="px-3 pb-2 text-meta/[inherit] text-subtle">{t("personal-assistants.rail.loading")}</div>;
  const row = (i: TimelineItem, dim: boolean) => {
    const Icon = KIND_ICON[i.kind];
    const nowRow = i.at <= now && (i.until ?? i.at) >= now;
    return (
      <li key={i.key} className={`flex min-w-0 items-center gap-2 px-3 py-1 ${dim ? "opacity-60" : ""}`} data-pa-timeline={i.kind}>
        <span className={`w-10 shrink-0 font-fixed text-caption/[inherit] tabular-nums ${nowRow ? "font-semibold text-accent" : "text-subtle"}`}>{hhmm(i.at)}</span>
        <Icon size={12} className="shrink-0 text-subtle" aria-label={t(`personal-assistants.shelf.kind.${i.kind}` as MessageKey)} />
        <span className="min-w-0 flex-1 truncate text-ui/[inherit]">{i.text}</span>
        {i.until && <span className="shrink-0 text-caption/[inherit] text-subtle">– {hhmm(i.until)}</span>}
      </li>
    );
  };
  return (
    <ul className="pb-2" data-pa-timeline-list="">
      {past.length > 0 && (
        <li>
          <button type="button" className="press flex w-full items-center gap-1 px-3 py-1 text-left text-caption/[inherit] text-subtle hover:bg-hover" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>
            {showPast ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
            {t("personal-assistants.shelf.past", { n: past.length })}
          </button>
        </li>
      )}
      {showPast && past.map((i) => row(i, true))}
      {later.length === 0 ? <li className="px-3 py-1 text-meta/[inherit] text-subtle">{t("personal-assistants.shelf.nothingNext")}</li> : later.map((i) => row(i, false))}
    </ul>
  );
}
