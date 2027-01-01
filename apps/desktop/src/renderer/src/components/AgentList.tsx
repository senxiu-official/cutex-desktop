// 全部 agent: one group's online / offline / archived agents — search, sort, runtime filter,
// multi-select (Shift = range) and bulk 停止 / 启动 / 归档 / 恢复 through the existing cutex mutations
// (starts sequentially; other actions at most 3 at once, per-row progress). Online rows show the sidebar's owner-run ring / unread corner / pills / running
// time. Shared by the sidebar's 全部 agent dialog (opens on 离线) and the project page's Agent tab
// (opens on 在线). Everything goes through the daemon, so a remote host works the same.
// On the project page the list is also the member management (`members`): row menu entries for the
// Director seat / 移出项目 and a bulk 移出项目 (the page supplies the cutex mutations).
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useArchivedAgents } from "../lib/useArchivedAgents";
import { useI18n, type MessageKey } from "../i18n";
import type { ActivityPreview } from "../lib/activity";
import { ToolLineText } from "./ToolLineText";
import { rawIdTitle, useModelName } from "../lib/modelDisplay";
import {
  archivedOf,
  defaultAgentListTab,
  filterSortAgents,
  modelOf,
  profileOf,
  runLimited,
  runtimeOf,
  selectionState,
  selectRange,
  START_CONCURRENCY,
  bulkConfirmLevel,
  tabActions,
  tabRows,
  type AgentListAction,
  type AgentListTab,
  type AgentSort,
  type RuntimeFilter,
} from "../lib/agentList";
import { confirmDialog, contextMenu, openMenuFrom, type MenuEntry } from "../lib/contextMenu";
import { agentMenu, ownedServicesNote, restoreArchived } from "../lib/menus";
import { withPageRows } from "../lib/projectRoles";
import { archiveWord } from "../lib/archiveWords";
import { DELETE_EMPTY_FEATURE, mayDeleteOnArchive, retireParams, deleteEmptyNoteKey, hostDeletesEmptyOnArchive, retireDeleted } from "../lib/archiveDeleteEmpty";
import { deferWithUndo, offerUndo } from "../lib/undoToast";
import { runningSince, showsRunningRing } from "../lib/agentAttention";
import { ownerUnreadCount, subscribeTurnMarks, turnMarksOn, unreadCount } from "../lib/turnUnread";
import { useOwnerRunRing, useTurnOriginOn } from "../lib/ownerRunRing";
import { rowUnreadBadge, unreadLabel } from "../lib/avatarStatus";
import { AttentionContext, useAttention, useAttentionSource, useRowSignal } from "../lib/attentionView";
import { lastSeen } from "../lib/offlineAgents";
import { detachable } from "../lib/projectMembers";
import { cachedProfileList, loadProfileList } from "../lib/profileSnapshot";
import { sameAgentRow, type AgentRow } from "../lib/sidebar";
import { relativeTime, useSidebarModel } from "../lib/sidebarView";
import { featuresOf, sidebarOf, useApp } from "../store";
import { beginOperation, trackedOperationItem } from "../lib/backgroundOperations";
import { isHostBusyActionPending } from "../lib/hostBusyActions";
import { useTargetHostId, useTargetIsFocus, useTargetSelect } from "../lib/targetHost";
import { Avatar } from "./Avatar";
import { ArmedButton } from "./ArmedButton";
import { openBatchModel } from "../lib/batchModel";
import { RunningTime, StatusAvatar, StatusPill } from "./AgentStatus";
import { formatAutoRetryWait } from "../lib/modelOverloadRetry";
import { useModelOverloadRetry } from "../lib/modelOverloadRetryView";
import { realNameTip } from "../lib/agentAlias";import { realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { Tag } from "./Tag";
import { SidebarPauseTag } from "./SidebarPauseTag";
import { MemberScopeTag } from "./ProfileScopeTag";
import { dataFlags, useSizeFlags, widthBelow } from "../lib/sizeFlags";
import { EntityMention } from "./EntityIcon";
import { createIconQueue, EAGER_ICONS } from "../lib/useStagger";
import { useOwnerWindow } from "../lib/ownerContext";
import { Icon } from "@cutex-desktop/ui-icons";
import { MemberScopeLine } from "./MemberScope";
import { useMemberScopes } from "../lib/memberScopes";
import { memberScopeKey } from "../../../shared/memberScope";
import "./agentListLayout.css";

/** `detach`: 移出项目 (project page only, `members`). */
type Action = AgentListAction | "detach";

/** The project page's member management on top of the list (modules/projects). */
export interface MemberControls {
  /** The project's Director (its row cannot be detached). */
  directorId: string | null;
  /** Entries put before the agent menu of a member row (在线 / 离线 tabs). */
  rowMenu(row: AgentRow): MenuEntry[];
  /** 移出项目 of one member (cutex detach_member); one at a time (the project revision fences each). */
  detach(id: string): Promise<void>;
}
type Phase = "queued" | "running" | "done" | "failed" | "hostBusy";

/** A row acted on in this list: it stays where it was (frozen sort key) until the list closes. */
interface Progress {
  action: Action;
  phase: Phase;
  /** An archive cutex answered with a delete of the empty session (archiveDeleteEmpty): nothing to restore. */
  deleted?: boolean;
  error?: string;
  tab: AgentListTab;
  row: AgentRow;
  last: number;
}

const NO_ACTIVITY: Record<string, ActivityPreview> = {};
const GRID = "agent-list-grid grid grid-cols-[1rem_1.75rem_minmax(0,1fr)_minmax(0,9rem)_2.75rem_5.5rem] items-center gap-x-3";
const LIST_SIZES = { narrow: widthBelow(40) };
const BUTTON = "rounded-md px-3 py-1 text-xs disabled:opacity-40";
/** Its title in the tray's 后台操作 list (lib/backgroundOperations): batch start / stop / restore-and-start. */
const OPERATION_KIND = { start: "operations.kind.start", stop: "operations.kind.stop", restoreStart: "operations.kind.restoreStart" } as const satisfies Partial<Record<Action, MessageKey>>;

const ACTION_LABEL: Record<Action, MessageKey> = {
  stop: "agents.stop",
  start: "agents.start",
  archive: "agents.archive",
  restore: "agents.restore",
  restoreStart: "agents.restoreStart",
  detach: "agents.detach",
};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** One bulk action on `hostId`'s agent (the list's host: the target host, lib/targetHost). */
/** True when an archive deleted the empty session instead (cutex archiveDeleteEmpty). */
async function perform(action: Action, row: AgentRow, hostId: string): Promise<boolean | void> {
  const app = useApp.getState();
  const id = row.id;
  if (action === "stop") {
    // Same mutation as the agent menu's 停止运行时.
    await app.sessionAction(id, "cutex/runtime/offline", { expectedRuntimeGeneration: row.session.runtime.runtimeGeneration }, hostId);
    return;
  }
  if (action === "archive") {
    return retireDeleted(await app.sessionAction(id, "cutex/session/retire", retireParams(row.session), hostId));
  }
  if (action === "restore" || action === "restoreStart") {
    const session = sidebarOf(app, hostId)?.retired.find((s) => s.cutexSessionId === id);
    if (session) await restoreArchived(session, true, hostId);
    else await app.sessionAction(id, "cutex/session/restore", undefined, hostId);
  }
  if (action === "start" || action === "restoreStart") await app.sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, hostId);
}

/**
 * The row's selection checkbox. The whole first grid column (out to the row's left edge and full row height, via
 * `hit` = negative margins matching the row padding) toggles it, so a click next to the box never opens the agent.
 */
function Checkbox({ state, disabled, title, onClick, hit = "-my-2 -ml-4" }: { state: "none" | "some" | "all"; disabled?: boolean; title?: string; onClick(e: MouseEvent): void; hit?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "some";
  }, [state]);
  return (
    <span
      data-checkbox-hit
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled && e.target === e.currentTarget) onClick(e);
      }}
      className={`${hit} flex items-center self-stretch pl-4 pr-3 ${disabled ? "cursor-default" : "cursor-pointer"}`}
    >
    <input
      ref={ref}
      type="checkbox"
      title={title}
      aria-label={title}
      tabIndex={-1}
      checked={state === "all"}
      disabled={disabled}
      onChange={() => {}}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      className="h-3.5 w-3.5 cursor-pointer accent-[var(--accent)] disabled:cursor-default disabled:opacity-30"
    />
    </span>
  );
}

function PreviewLine({ preview }: { preview: ActivityPreview | undefined }) {
  if (!preview?.text.trim()) return null;
  const tone = preview.kind === "tool" ? "font-mono text-caption/[inherit]" : preview.kind === "received" ? "text-accent/70" : preview.kind === "retry" ? "text-warn" : "";
  return <div className={`truncate text-xs text-subtle ${tone}`}>{preview.kind === "tool" ? <ToolLineText text={preview.text} /> : preview.text}</div>;
}

function StatusCell({ p, live }: { p: Progress | undefined; live: AgentRow | undefined }) {
  const { t } = useI18n();
  if (!p) return null;
  if (p.phase === "hostBusy") return null; // The global host feedback owns this outcome and Retry.
  if (p.phase === "failed") {
    return (
      <span title={p.error} className="cursor-help text-danger">
        {t("agents.state.failed")}
      </span>
    );
  }
  if (p.phase === "queued") return <span className="text-subtle">{t("agents.state.queued")}</span>;
  const starts = p.action === "start" || p.action === "restoreStart";
  if (p.phase === "running") {
    const key = starts ? "agents.state.starting" : p.action === "stop" ? "agents.state.stopping" : p.action === "archive" ? "agents.state.archiving" : p.action === "detach" ? "agents.state.detaching" : "agents.state.restoring";
    return (
      <span className="inline-flex items-center gap-1 text-accent">
        <Icon name="loading" size="xs" className="animate-spin" />
        {t(key)}
      </span>
    );
  }
  const online = live && live.status !== "offline" && live.status !== "unknown";
  const key: MessageKey = starts
    ? online
      ? "agents.state.online"
      : "agents.state.started"
    : p.action === "stop"
      ? "agents.state.stopped"
      : p.action === "archive"
        ? p.deleted ? "agents.state.deletedEmpty" : "agents.state.archived"
        : p.action === "detach"
          ? "agents.state.detached"
          : "agents.state.restored";
  return <span className={starts && online ? "text-ok-text" : "text-muted"}>{t(key)}<Icon name="checked" size="xs" inline className="ml-1" /></span>;
}

type IconQueue = ReturnType<typeof createIconQueue>;

function useProfileQueue(hostId: string, groupId: string, tab: AgentListTab): IconQueue {
  const win = useOwnerWindow();
  const create = () => ({ win, hostId, groupId, tab, queue: createIconQueue(win) });
  const [scope, setScope] = useState(create);
  if (scope.win === win && scope.hostId === hostId && scope.groupId === groupId && scope.tab === tab) return scope.queue;
  // Reset before children render, without remounting the list or carrying a completed batch across scopes.
  const next = create();
  setScope(next);
  return next.queue;
}

function ProfileCell({ profile, hostId, queue, eager }: { profile: string; hostId: string; queue: IconQueue; eager: boolean }) {
  // Keep an already mounted face when a sort moves it down. A new tab/group has its own queue.
  const [loaded, setLoaded] = useState(eager ? queue : null);
  useEffect(() => {
    if (loaded === queue) return;
    if (eager) setLoaded(queue);
    else return queue.enqueue(() => setLoaded(queue));
  }, [queue, eager, loaded]);
  return <EntityMention entity={eager || loaded === queue ? { kind: "profile", ref: profile, hostId } : null}>{profile}</EntityMention>;
}

interface RowActions {
  toggle(id: string, e: MouseEvent | KeyboardEvent): void;
  open(id: string): void;
  menu(row: AgentRow): MenuEntry[];
}

function move(el: HTMLElement, delta: 1 | -1) {
  const all = [...(el.parentElement?.querySelectorAll<HTMLElement>("[data-agent-row]") ?? [])];
  all[all.indexOf(el) + delta]?.focus();
}

const Row = memo(function Row({
  row,
  iconQueue,
  eager,
  live,
  preview,
  lastLabel,
  progress,
  profileModels,
  hostId,
  online,
  checked,
  selectable,
  actions,
}: {
  row: AgentRow;
  iconQueue: IconQueue;
  eager: boolean;
  live: AgentRow | undefined;
  preview: ActivityPreview | undefined;
  lastLabel: string;
  progress: Progress | undefined;
  profileModels: ReadonlyMap<string, string | null>;
  hostId: string;
  /** 在线 tab: the sidebar's status look (owner-run ring, unread corner, 需要你 / 出错 pill, running time). */
  online: boolean;
  checked: boolean;
  selectable: boolean;
  actions: RefObject<RowActions>;
}) {
  const { t } = useI18n();
  const onToggle = (e: MouseEvent | KeyboardEvent) => actions.current.toggle(row.id, e);
  const onOpen = () => actions.current.open(row.id);
  const menu = () => actions.current.menu(row);
  const session = (live ?? row).session;
  const runtime = runtimeOf(session);
  const profileRef = profileOf(session);
  const profile = profileRef ?? (runtime === "claude" ? "Claude" : null);
  const model = modelOf(session, profileModels);
  const modelName = useModelName();
  const modelShown = modelName(model, null, profile);
  const note = session.note?.trim();
  // 职责 (cutex project-member-scope-v1): the membership's, by its project (lib/memberScopes).
  const projectId = useApp((s) => sidebarOf(s, hostId)?.hostRows?.[row.id]?.projectId ?? null);
  const shown = live ?? row;
  const { signal, needs } = useRowSignal(shown);
  const retry = useModelOverloadRetry(shown.id, shown.hostId);
  const since = online && signal === "running" ? runningSince(shown) : null;
  // 方案一 (owner 2026-12-21, docs/ui/sidebar-status.md): unread = corner bubble (owner's turns, bold) or dot, no 完成 pill;
  // the ring only for a running turn the owner started.
  const mark = useSyncExternalStore(subscribeTurnMarks, () => turnMarksOn(hostId)[row.id]);
  const ownerUnread = ownerUnreadCount(mark, useTurnOriginOn(hostId));
  const ownerRing = useOwnerRunRing(hostId, session.cutexSessionId);
  const flagged = signal === "needsYou" || signal === "error";
  return (
    <div
      tabIndex={0}
      data-agent-row
      onClick={(e) => (e.shiftKey || e.ctrlKey || e.metaKey ? selectable && onToggle(e) : onOpen())}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter") onOpen();
        else if (e.key === " ") {
          e.preventDefault();
          if (selectable) onToggle(e);
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          move(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
          e.preventDefault();
          openMenuFrom(e.currentTarget.querySelector<HTMLElement>("[data-row-more]") ?? e.currentTarget, menu());
        }
      }}
      onContextMenu={contextMenu(menu)}
      className={`press group ${GRID} cursor-default border-b border-border/60 px-4 py-2 outline-none last:border-b-0 focus-visible:bg-surface-2 ${checked ? "bg-accent/10" : "hover:bg-surface-2/60"}`}
    >
      <Checkbox state={checked ? "all" : "none"} disabled={!selectable} title={archiveWord(session) === "permanent" ? t("agentLifecycle.permanentlyRetiredHint") : undefined} onClick={onToggle} />
      {online ? (
        <StatusAvatar hostId={hostId} name={row.name} initial={row.initial} color={row.color} avatar={session.avatar} seed={session.cutexSessionId} size={28} signal={signal} running={ownerRing && showsRunningRing(signal, session)} badge={signal === "done" ? rowUnreadBadge(ownerUnread, unreadLabel(t, unreadCount(mark), ownerUnread)) : null} />
      ) : (
        <Avatar name={row.name} initial={row.initial} color={row.color} avatar={session.avatar} seed={session.cutexSessionId} size={28} />
      )}
      <div className="min-w-0 leading-snug">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={`truncate text-ui/[inherit] ${online && signal === "done" && ownerUnread > 0 ? "font-semibold" : "font-medium"}`} title={realNameTip(session) ? `${row.name}\n${t("info.realNameTip", { name: realAgentName(session) })}` : row.name}>
            {row.name}
          </span>
          {realNameTip(session) && <span className="min-w-0 shrink truncate text-caption/[inherit] text-subtle">{realAgentName(session)}</span>}
          {row.isDirector && <Tag>{t("sidebar.director")}</Tag>}
          {row.isOperator && <Tag data-operator-tag="">{t("sidebar.operator")}</Tag>}
          {row.operatorRestartRequired && <Tag data-operator-restart-required="" tone="attention">{t("sidebar.operatorRestartRequired")}</Tag>}
          {/* 已暂停 / 已暂停 · 离线 (a pause kept while offline) / 项目已暂停, as on the sidebar row. */}
          <SidebarPauseTag hostId={hostId} session={session} />
          {/* 项目可用 Profile (owner 2026-12-15): its current Profile is outside the project's list. */}
          {archiveWord(session) === "permanent" && <span className="shrink-0 text-xs text-subtle" title={t("agentLifecycle.permanentlyRetiredHint")}>{t("agentLifecycle.permanentlyRetired")}</span>}
          <MemberScopeTag hostId={hostId} projectId={projectId} sessionId={row.id} />
          {online && flagged && <StatusPill signal={signal} needs={needs} />}
          {online && retry && signal !== "needsYou" && <span className="shrink-0 text-caption text-muted" data-testid="agent-list-auto-retry-wait">{formatAutoRetryWait(t, retry)}</span>}
        </div>
        <MemberScopeLine hostId={hostId} projectId={projectId} sessionId={row.id} name={row.name} />
        {/* The owner's own 备注 (only this owner sees it), with its icon: apart from the 职责 line above. */}
        {note && (
          <div className="flex min-w-0 items-center gap-1 text-xs text-muted" title={t("memberScope.noteTip", { note })} data-agent-note="">
            <Icon name="note" size="xs" className="shrink-0 text-subtle" />
            <span className="min-w-0 truncate">{note}</span>
          </div>
        )}
        <PreviewLine preview={preview} />
      </div>
      <div className="min-w-0 text-xs leading-snug">
        <div className="truncate text-muted" title={profile ?? undefined}>
          {profileRef ? <ProfileCell profile={profileRef} hostId={hostId} queue={iconQueue} eager={eager} /> : profile || "—"}
        </div>
        {model && (
          <div className="truncate text-caption/[inherit] text-subtle" title={rawIdTitle(model, modelShown) ?? model}>
            {modelShown}
          </div>
        )}
      </div>
      <div className="text-right text-caption/[inherit] text-subtle tabular-nums">{since !== null ? <RunningTime since={since} className="text-caption/[inherit]" /> : lastLabel}</div>
      <div className="flex justify-end text-caption/[inherit]">
        {progress ? (
          <StatusCell p={progress} live={live} />
        ) : (
          <button
            title={t("menu.more")}
            aria-label={t("menu.more")}
            data-row-more
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              openMenuFrom(e.currentTarget, menu());
            }}
            className="press-icon reveal-focus rounded p-0.5 text-subtle opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-focus-within:opacity-100 hover:bg-surface hover:text-foreground"
          >
            <Icon name="more" />
          </button>
        )}
      </div>
    </div>
  );
}, (a, b) => {
  // A sidebar rebuild creates fresh wrappers around structurally shared sessions. Keep React's
  // ordinary identity check for every other prop, including progress, activity and the icon queue.
  if (!sameAgentRow(a, b)) return false;
  if (a.live !== b.live && !(a.live === a.row && b.live === b.row)) return false;
  return (Object.keys(a) as (keyof typeof a)[]).every(k => k === "row" || k === "live" || Object.is(a[k], b[k]));
});

function Pill<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <div className="flex shrink-0 rounded-lg bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`press rounded-md px-2.5 py-0.5 text-xs whitespace-nowrap ${value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted hover:text-foreground"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function AgentList({
  groupId,
  initialTab,
  variant,
  renderHeader,
  onOpened,
  autoFocus,
  members,
}: {
  groupId: string;
  /** Default: defaultAgentListTab(variant) (page 在线, dialog 离线). */
  initialTab?: AgentListTab;
  /** dialog: fills a fixed-height box, the rows scroll. page: flows in the page, footer sticks to the bottom. */
  variant: "dialog" | "page";
  /** Lays out the 在线 / 离线 / 已归档 tabs (dialog: next to the title and ×). */
  renderHeader?(tabs: ReactNode): ReactNode;
  /** After a row opened its agent (the dialog closes). */
  onOpened?(): void;
  autoFocus?: boolean;
  /** Project page: member management (row menu entries, bulk 移出项目). */
  members?: MemberControls;
}) {
  const { t } = useI18n();
  useArchivedAgents();
  const model = useSidebarModel();
  const [sizeRef, sizeFlags] = useSizeFlags(LIST_SIZES);
  // The list's host: the target host (a dialog / project page of another host of the scope), else the focus host.
  const hostId = useTargetHostId();
  const own = useTargetIsFocus();
  // Activity previews are kept for the focus host only.
  const activity = useApp((s) => own ? s.activity : NO_ACTIVITY);
  // The sidebar's signals (需要你 / 完成 / 出错) for the 在线 rows; kept for the focus host only too.
  const attention = useAttention();
  const attentionSource = useAttentionSource(own ? attention : null);
  const select = useTargetSelect();
  const [tab, setTab] = useState<AgentListTab>(() => initialTab ?? defaultAgentListTab(variant));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<AgentSort>("recent");
  const [runtime, setRuntime] = useState<RuntimeFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  // Profile → its model, for agents whose model only the profile knows (one cached list call).
  const [profiles, setProfiles] = useState(() => cachedProfileList(hostId));
  useEffect(() => void loadProfileList(hostId).then(setProfiles, () => {}), [hostId]);
  const profileModels = useMemo(() => new Map((profiles?.profiles ?? []).flatMap((p) => [[p.id, p.model] as const, [p.name, p.model] as const])), [profiles]);

  const group = useMemo(() => model.groups.find((g) => g.id === groupId), [model.groups, groupId]);
  const online = group?.online ?? [];
  const offline = group?.offline ?? [];
  const archived = useMemo(() => archivedOf(model.archived, groupId), [model.archived, groupId]);
  const live = useMemo(() => {
    const all = [...model.groups.flatMap((g) => [...g.online, ...g.offline]), ...model.chats, ...model.archived];
    return new Map(all.map((r) => [r.id, r]));
  }, [model]);

  /** 移出项目 rows hidden while their 撤销 toast shows (the detach is written when it goes, deferWithUndo). */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const unhide = (ids: readonly string[]) => setHidden((h) => new Set([...h].filter((id) => !ids.includes(id))));
  // Forget hidden rows the group no longer lists (detached), so a member added back later shows.
  useEffect(() => {
    const listed = new Set([...online, ...offline].map((r) => r.id));
    setHidden((h) => (h.size && [...h].some((id) => !listed.has(id)) ? new Set([...h].filter((id) => listed.has(id))) : h));
  }, [online, offline]);

  // 职责 are searched too (only on a host whose list was read: lib/memberScopes).
  const scopes = useMemberScopes((s) => s.byHost[hostId]?.scopes);
  const hostRows = useApp((s) => sidebarOf(s, hostId)?.hostRows);
  const progressOf = (id: string) => (progress[id]?.tab === tab ? progress[id] : undefined);
  const lastOf = (r: AgentRow) => progressOf(r.id)?.last ?? lastSeen(r, activity[r.id]?.at);
  const rows = useMemo(() => {
    const base = tabRows(group, archived.rows, tab);
    const ids = new Set(base.map((r) => r.id));
    // Rows acted on stay listed (stopped → offline, started → online, archived, restored) until the list closes.
    const kept = Object.entries(progress)
      .filter(([id, p]) => p.tab === tab && !ids.has(id))
      .map(([id, p]) => live.get(id) ?? p.row);
    const scopeOf = (r: AgentRow) => {
      const projectId = hostRows?.[r.id]?.projectId;
      return projectId ? (scopes?.[memberScopeKey(projectId, r.id)] ?? null) : null;
    };
    // 移出项目 rows waiting for their 撤销 toast are not shown (owner 2026-12-05, deferWithUndo).
    return filterSortAgents([...base, ...kept].filter((r) => !hidden.has(r.id)), { query, sort, runtime, scopeOf }, lastOf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, group, archived, progress, live, query, sort, runtime, activity, scopes, hostRows, hidden]);
  // Batch only the profile cells. Advancing the batch must not render the entire list again.
  const iconQueue = useProfileQueue(hostId, groupId, tab);

  const permanent = useMemo(() => new Set(rows.filter((r) => archiveWord(r.session) === "permanent").map((r) => r.id)), [rows]);
  const selectable = (id: string) => {
    if (permanent.has(id)) return false;
    const p = progressOf(id);
    return !p || p.phase === "failed" || p.phase === "hostBusy";
  };
  const order = rows.map((r) => r.id);
  const selectableShown = order.filter(selectable);
  const chosen = selectableShown.filter((id) => selected.has(id));
  const all = selectionState(selectableShown, selected);
  const risk = tab !== "archived" && chosen.length > 0 && featuresOf(useApp.getState(), hostId).has(DELETE_EMPTY_FEATURE)
    && rows.some((r) => selected.has(r.id) && mayDeleteOnArchive(r.session));
  const mine = Object.values(progress).filter((p) => p.tab === tab);
  const busy = Object.values(progress).some((p) => p.phase === "queued" || p.phase === "running");
  const done = mine.filter((p) => p.phase !== "queued" && p.phase !== "running").length;
  const failed = mine.filter((p) => p.phase === "failed").length;

  const switchTab = (next: AgentListTab) => {
    setTab(next);
    setSelected(new Set());
    anchor.current = null;
  };

  const toggle = (id: string, e: MouseEvent | KeyboardEvent) => {
    const on = !selected.has(id);
    setSelected(selectRange(selected, selectableShown, e.shiftKey ? anchor.current : null, id, on));
    anchor.current = id;
  };

  const open = (id: string) => {
    void select(id);
    onOpened?.();
  };

  /** What `action` would touch now: its ids, how many run a turn, the agents owning services, and how it confirms. */
  const assess = (action: Action) => {
    const ids = action === "detach" ? detachable(chosen, members?.directorId ?? null) : chosen;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const busyCount = ids.filter((id) => !!(live.get(id) ?? byId.get(id))?.session.runtime.activeTurnId).length;
    // The agent menu's warning for agents that own services, one paragraph per such agent.
    const owners = action !== "archive" ? [] : ids.flatMap((id) => {
      const note = ownedServicesNote(id, t, hostId);
      return note ? [`${byId.get(id)?.name ?? id}：${note}`] : [];
    });
    return { ids, byId, busyCount, owners, level: bulkConfirmLevel(action, { count: ids.length, busy: busyCount, owners: owners.length }) };
  };

  /** The dialog of `action` (busy agents, owned services, or a state that changed since the button armed). */
  const confirmBulk = async (action: Action, { ids, busyCount, owners }: ReturnType<typeof assess>): Promise<boolean> => {
    // owner 2026-12-05: the dialog says how many of them are working (their turn is interrupted).
    const busyNote = busyCount > 0 ? t("confirmTrim.busyN", { n: busyCount }) : "";
    const join = (parts: string[]) => parts.filter(Boolean).join("\n\n");
    if (action === "start" || action === "restoreStart") return confirmDialog(t("agents.startConfirm", { count: ids.length }));
    if (action === "stop") return confirmDialog(join([t("agents.stopConfirm", { count: ids.length }), busyNote]), busyCount > 0);
    // The host's archiveDeleteEmpty: idle agents that never received input are deleted, not archived (bugs §1).
    const deleteNote = deleteEmptyNoteKey(await hostDeletesEmptyOnArchive(hostId));
    return confirmDialog(join([t("agents.archiveConfirm", { count: ids.length }), deleteNote ? t(deleteNote) : "", busyNote, ...owners]), true);
  };

  /**
   * Runs `action` on `ids` with per-row progress; the ids that succeeded. Detaches go one at a time: each is fenced
   * by the project revision the one before advanced.
   */
  const runBulk = async (action: Action, ids: readonly string[], byId: ReadonlyMap<string, AgentRow>): Promise<string[]> => {
    const starts = action === "start" || action === "restoreStart";
    setProgress((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        const row = byId.get(id)!;
        next[id] = { action, phase: "queued", tab, row, last: lastOf(row) };
      }
      return next;
    });
    const update = (id: string, patch: Partial<Progress>) => setProgress((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id]!, ...patch } } : prev));
    const operationId = action === "start" || action === "stop" || action === "restoreStart"
      ? beginOperation(hostId, OPERATION_KIND[action], ids.map(id => ({key: id, name: byId.get(id)!.name}))) : null;
    const ok: string[] = [];
    const deleted: string[] = [];
    await runLimited(ids, action === "detach" || starts ? 1 : START_CONCURRENCY, async (id) => {
      update(id, { phase: "running" });
      try {
        if (action === "detach") await members!.detach(id);
        else if (operationId) {
          await trackedOperationItem({operationId, key: id}, () => perform(action, byId.get(id)!, hostId));
          update(id, { phase: "done", error: undefined });
        } else if (await perform(action, byId.get(id)!, hostId)) {
          // Deleted, not archived: no 撤销 for it, and its row says so.
          update(id, { phase: "done", error: undefined, deleted: true });
          deleted.push(id);
          return;
        }
        else update(id, { phase: "done", error: undefined });
        ok.push(id);
      } catch (e) {
        update(id, isHostBusyActionPending(e) ? { phase: "hostBusy", error: undefined } : { phase: "failed", error: errorText(e) });
      }
    });
    if (deleted.length) useApp.getState().notify(t("agents.deletedEmptyN", { n: deleted.length }));
    return ok;
  };

  /**
   * 撤销 of an unconfirmed stop / archive (owner 2026-12-05): the inverse for each one that succeeded — start again /
   * restore (and start again those that were online) — and the rows lose their 已停止 / 已归档 mark.
   */
  const offerBulkUndo = (action: "stop" | "archive", ok: readonly string[], byId: ReadonlyMap<string, AgentRow>) => {
    if (ok.length === 0) return;
    const rowsOf = ok.map((id) => byId.get(id)!);
    offerUndo(t(action === "stop" ? "undoToast.stoppedN" : "undoToast.archivedN", { n: ok.length }), async () => {
      setProgress((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ok.includes(id))));
      const failures: unknown[] = [];
      // Starts one at a time, as the list's own starts.
      await runLimited(rowsOf, action === "stop" ? 1 : START_CONCURRENCY, async (row) => {
        try {
          if (action === "stop") await useApp.getState().sessionAction(row.id, "cutex/runtime/online", { openVisibleTerminal: false }, hostId);
          else await perform(row.session.runtime.status === "online" ? "restoreStart" : "restore", row, hostId);
        } catch (e) {
          failures.push(e);
        }
      });
      if (failures.length) throw failures[0];
    });
  };

  /** `armed`: the armed button's second click. The selection is read again here; a change that needs more asks. */
  const bulk = async (action: Action, armed = false) => {
    const now = assess(action);
    const { ids, byId, level } = now;
    if (ids.length === 0 || busy) return;
    if (action === "detach") {
      // owner 2026-12-05: no confirmation; the rows hide and 移出项目 is written when the 撤销 toast goes (deferWithUndo).
      // Re-adding is not the inverse: cutex revokes a detached member's 副主管 grant, and a grant is not undone by a toast.
      // A detach refused after the 7 s (became Director, already gone) shows its row again with the error.
      setHidden((h) => new Set([...h, ...ids]));
      setSelected(new Set());
      anchor.current = null;
      deferWithUndo(t("undoToast.detachedN", { n: ids.length }), async () => {
        const ok = await runBulk(action, ids, byId);
        // Detached rows stay hidden (no 已移出 row coming back); refused ones show again with their error.
        setProgress((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ok.includes(id))));
        unhide(ids.filter((id) => !ok.includes(id)));
      }, () => unhide(ids));
      return;
    }
    if ((level === "dialog" || (level === "armed" && !armed)) && !(await confirmBulk(action, now))) return;
    setSelected(new Set());
    anchor.current = null;
    if (action === "archive" && level === "none" && risk && (await hostDeletesEmptyOnArchive(hostId)) !== "off") {
      deferWithUndo(t("agents.archivePending", { n: ids.length }), async () => {
        const liveRows = sidebarOf(useApp.getState(), hostId)?.active ?? [];
        const busyIds = new Set(liveRows.filter((s) => s.runtime.activeTurnId).map((s) => s.cutexSessionId));
        if (ids.some((id) => busyIds.has(id) || ownedServicesNote(id, t, hostId))) throw new Error(t("agents.archiveChanged"));
        await runBulk(action, ids, byId);
      });
      return;
    }
    const ok = await runBulk(action, ids, byId);
    // owner 2026-12-05: idle stop / archive went without a confirmation, so they offer 撤销 (a confirmed one interrupted
    // a turn or lost services: no exact inverse).
    if ((action === "stop" || action === "archive") && level === "none") offerBulkUndo(action, ok, byId);
  };

  /**
   * A toolbar button by its confirm level for the current selection: armed (click twice, the hint says what the
   * second click does) or plain (runs, or opens its dialog). bulk() checks again at the click.
   */
  const bulkButton = (action: Action, face: string, label: string, disabled: boolean) => {
    const now = assess(action);
    if (now.level !== "armed" || disabled) {
      return <button disabled={disabled} onClick={() => void bulk(action)} className={`${BUTTON} ${face}`}>{label}</button>;
    }
    const count = now.ids.length;
    // Only a start of more than START_CONFIRM_OVER arms now (owner 2026-12-05: stop / archive / 移出项目 offer 撤销).
    const hint = t("agents.startArmed", { count });
    return (
      <ArmedButton shape={BUTTON} idle={face} hint={hint} resetKey={`${tab}:${now.ids.join(",")}`} testId={`agent-list-${action}`} onConfirm={() => void bulk(action, true)}>
        {label}
      </ArmedButton>
    );
  };

  // Unchanged rows still dispatch through the latest committed selection, host and project controls.
  const actions: RowActions = {
    toggle,
    open,
    menu(row) {
      const current = live.get(row.id) ?? row;
      const own = members && tab !== "archived" ? members.rowMenu(current) : [];
      return withPageRows(own, agentMenu(current.session, t, hostId));
    },
  };
  const actionsRef = useRef(actions);
  useLayoutEffect(() => { actionsRef.current = actions; });

  const tabs = (
    <Pill<AgentListTab>
      value={tab}
      onChange={switchTab}
      options={[
        { value: "online", label: t("agents.tab.online", { count: online.length }) },
        { value: "offline", label: t("agents.tab.offline", { count: offline.length }) },
        { value: "archived", label: t("agents.tab.archived", { count: archived.rows.length }) },
      ]}
    />
  );
  const base = tabRows(group, archived.rows, tab);
  const [secondary, primary] = tabActions(tab);
  const dialog = variant === "dialog";
  const detachCount = members && tab !== "archived" ? detachable(chosen, members.directorId).length : 0;

  return (
    <AttentionContext.Provider value={attentionSource}>
    <div ref={sizeRef} {...dataFlags(sizeFlags)} className={`agent-list ${dialog ? "flex min-h-0 flex-1 flex-col" : "rounded-xl border border-border bg-surface"}`}>
      {renderHeader ? renderHeader(tabs) : <div className="px-4 pt-3">{tabs}</div>}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <label className="flex min-w-40 flex-1 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 focus-within:border-accent">
          <Icon name="search" className="shrink-0 text-subtle" />
          <input
            autoFocus={autoFocus}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("agents.search")}
            className="min-w-0 flex-1 bg-transparent text-ui/[inherit] outline-none placeholder:text-subtle"
          />
        </label>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as AgentSort)}
          className="rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-accent"
        >
          {(["recent", "name", "created"] as const).map((s) => (
            <option key={s} value={s}>
              {t(`agents.sort.${s}`)}
            </option>
          ))}
        </select>
        <Pill<RuntimeFilter> value={runtime} onChange={setRuntime} options={(["all", "codex", "claude"] as const).map((r) => ({ value: r, label: t(`agents.runtime.${r}`) }))} />
      </div>
      {tab === "archived" && !archived.scoped && <p className="border-b border-border bg-surface-2/40 px-4 py-1.5 text-caption/[inherit] text-subtle">{t("agents.archivedUnscoped")}</p>}
      <div className={`${GRID} border-b border-border px-4 py-1 text-caption/[inherit] text-subtle`}>
        <Checkbox hit="-my-1 -ml-4" state={all} disabled={selectableShown.length === 0} title={t("agents.selectAll")} onClick={() => setSelected(all === "all" ? new Set([...selected].filter((id) => !selectableShown.includes(id))) : new Set([...selected, ...selectableShown]))} />
        <span />
        <span>{t("agents.col.agent")}</span>
        <span>{t("agents.col.profile")}</span>
        <span className="text-right">{t("agents.col.activity")}</span>
        <span />
      </div>
      <div className={dialog ? "min-h-0 flex-1 overflow-y-auto" : ""}>
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-subtle">{base.length === 0 ? t(`agents.empty.${tab}`) : t("agents.noMatch")}</p>
        ) : (
          rows.map((row, i) => (
            <Row
              key={row.id}
              row={row}
              iconQueue={iconQueue}
              eager={i < EAGER_ICONS}
              live={live.get(row.id)}
              preview={activity[row.id]}
              lastLabel={relativeTime(lastOf(row))}
              progress={progressOf(row.id)}
              profileModels={profileModels}
              hostId={hostId}
              online={tab === "online"}
              checked={selected.has(row.id) && selectable(row.id)}
              selectable={selectable(row.id)}
              actions={actionsRef}
            />
          ))
        )}
      </div>
      {risk && <p className="px-4 py-1 text-xs text-warn-text">{t("agents.archiveRisk")}</p>}
      <div className={`flex items-center gap-2 border-t border-border bg-surface px-4 py-2 ${dialog ? "" : "sticky bottom-0 rounded-b-xl"}`}>
        <span className="min-w-0 flex-1 truncate text-xs text-muted">
          {[
            chosen.length > 0 ? t("agents.selected", { count: chosen.length }) : mine.length === 0 ? t(tab === "online" ? "agents.selectHintOnline" : "agents.selectHint") : null,
            mine.length > 0 ? t("agents.progress", { done, total: mine.length }) : null,
            failed > 0 ? t("agents.failedCount", { count: failed }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {tab !== "archived" && (
          <button disabled={chosen.length === 0 || busy} data-testid="agent-list-batch-model" title={t("batchModel.selectionHint")}
            onClick={() => openBatchModel({ hostId, ids: chosen, label: t("batchModel.scope.selected", { n: chosen.length }) })}
            className={`${BUTTON} text-muted hover:bg-surface-2 hover:text-foreground`}>
            {t("batchModel.selectionButton", { count: chosen.length })}
          </button>
        )}
        {members && tab !== "archived" && bulkButton("detach", "text-muted hover:bg-surface-2 hover:text-danger", t("agents.detach", { count: detachCount }), detachCount === 0 || busy)}
        {bulkButton(secondary, "text-muted hover:bg-surface-2 hover:text-foreground", t(ACTION_LABEL[secondary], { count: chosen.length }), chosen.length === 0 || busy)}
        {bulkButton(primary, "bg-accent font-medium text-on-accent hover:bg-accent/90", t(ACTION_LABEL[primary], { count: chosen.length }), chosen.length === 0 || busy)}
      </div>
    </div>
    </AttentionContext.Provider>
  );
}
