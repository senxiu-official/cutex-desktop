// 全部 agent: one group's online / offline / archived agents — search, sort, runtime filter,
// multi-select (Shift = range) and bulk 停止 / 启动 / 归档 / 恢复 through the existing cutex mutations
// (starts sequentially; other actions at most 3 at once, per-row progress). Online rows show the sidebar's running ring / pills / running
// time. Shared by the sidebar's 全部 agent dialog (opens on 离线) and the project page's Agent tab
// (opens on 在线). Everything goes through the daemon, so a remote host works the same.
// On the project page the list is also the member management (`members`): row menu entries for the
// Director seat / 移出项目 and a bulk 移出项目 (the page supplies the cutex mutations).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useArchivedAgents } from "../lib/useArchivedAgents";
import { LoaderCircle, MoreHorizontal, Search } from "lucide-react";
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
import { runningSince, showsRunningRing } from "../lib/agentAttention";
import { AttentionContext, useAttention, useAttentionSource, useRowSignal } from "../lib/attentionView";
import { lastSeen } from "../lib/offlineAgents";
import { detachable } from "../lib/projectMembers";
import { cachedProfileList, loadProfileList } from "../lib/profileSnapshot";
import type { AgentRow } from "../lib/sidebar";
import { relativeTime, useSidebarModel } from "../lib/sidebarView";
import { sidebarOf, useApp } from "../store";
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
import { dataFlags, useSizeFlags, widthBelow } from "../lib/sizeFlags";
import { EntityMention } from "./EntityIcon";
import { useStaggeredCount } from "../lib/useStagger";
import { Icon } from "@cutex-desktop/ui-icons";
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
async function perform(action: Action, row: AgentRow, hostId: string): Promise<void> {
  const app = useApp.getState();
  const id = row.id;
  if (action === "stop") {
    // Same mutation as the agent menu's 停止运行时.
    await app.sessionAction(id, "cutex/runtime/offline", { expectedRuntimeGeneration: row.session.runtime.runtimeGeneration }, hostId);
    return;
  }
  if (action === "archive") {
    await app.sessionAction(id, "cutex/session/retire", { reason: "desktop" }, hostId);
    return;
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
        <LoaderCircle size={11} className="animate-spin" />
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
        ? "agents.state.archived"
        : p.action === "detach"
          ? "agents.state.detached"
          : "agents.state.restored";
  return <span className={starts && online ? "text-ok-text" : "text-muted"}>{t(key)}<Icon name="checked" size="xs" inline className="ml-1" /></span>;
}

function Row({
  row,
  profileIcon,
  live,
  preview,
  last,
  progress,
  profileModels,
  hostId,
  online,
  checked,
  selectable,
  onToggle,
  onOpen,
  onMove,
  menu,
}: {
  row: AgentRow;
  /** The Profile column shows the Profile's face (later rows of a long list get it a few frames after the list). */
  profileIcon: boolean;
  live: AgentRow | undefined;
  preview: ActivityPreview | undefined;
  last: number;
  progress: Progress | undefined;
  profileModels: ReadonlyMap<string, string | null>;
  hostId: string;
  /** 在线 tab: the sidebar's status look (running ring, 完成 / 需要你 / 出错 pill, running time). */
  online: boolean;
  checked: boolean;
  selectable: boolean;
  onToggle(e: MouseEvent | KeyboardEvent): void;
  onOpen(): void;
  onMove(el: HTMLElement, delta: 1 | -1): void;
  /** The row menu (⋯, right-click, the context-menu key / Shift+F10). */
  menu(): MenuEntry[];
}) {
  const { t } = useI18n();
  const session = (live ?? row).session;
  const runtime = runtimeOf(session);
  const profile = profileOf(session) ?? (runtime === "claude" ? "Claude" : null);
  const model = modelOf(session, profileModels);
  const modelName = useModelName();
  const modelShown = modelName(model, null, profile);
  const note = session.note?.trim();
  const shown = live ?? row;
  const { signal, needs } = useRowSignal(shown);
  const retry = useModelOverloadRetry(shown.id, shown.hostId);
  const since = online && signal === "running" ? runningSince(shown) : null;
  const flagged = signal === "needsYou" || signal === "done" || signal === "error";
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
          onMove(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
          e.preventDefault();
          openMenuFrom(e.currentTarget.querySelector<HTMLElement>("[data-row-more]") ?? e.currentTarget, menu());
        }
      }}
      onContextMenu={contextMenu(menu)}
      className={`press group ${GRID} cursor-default border-b border-border/60 px-4 py-2 outline-none last:border-b-0 focus-visible:bg-surface-2 ${checked ? "bg-accent/10" : "hover:bg-surface-2/60"}`}
    >
      <Checkbox state={checked ? "all" : "none"} disabled={!selectable} onClick={onToggle} />
      {online ? (
        <StatusAvatar name={row.name} initial={row.initial} color={row.color} avatar={session.avatar} seed={session.cutexSessionId} size={28} signal={signal} running={showsRunningRing(signal, session)} />
      ) : (
        <Avatar name={row.name} initial={row.initial} color={row.color} avatar={session.avatar} seed={session.cutexSessionId} size={28} />
      )}
      <div className="min-w-0 leading-snug">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-ui/[inherit] font-medium" title={realNameTip(session) ? `${row.name}\n${t("info.realNameTip", { name: realAgentName(session) })}` : row.name}>
            {row.name}
          </span>
          {realNameTip(session) && <span className="min-w-0 shrink truncate text-caption/[inherit] text-subtle">{realAgentName(session)}</span>}
          {row.isDirector && <Tag>{t("sidebar.director")}</Tag>}
          {row.isOperator && <Tag data-operator-tag="">{t("sidebar.operator")}</Tag>}
          {row.operatorRestartRequired && <Tag data-operator-restart-required="" tone="attention">{t("sidebar.operatorRestartRequired")}</Tag>}
          {online && flagged && <StatusPill signal={signal} needs={needs} />}
          {online && retry && signal !== "needsYou" && <span className="shrink-0 text-caption text-muted" data-testid="agent-list-auto-retry-wait">{formatAutoRetryWait(t, retry)}</span>}
        </div>
        {note && (
          <div className="truncate text-xs text-muted" title={note}>
            {note}
          </div>
        )}
        <PreviewLine preview={preview} />
      </div>
      <div className="min-w-0 text-xs leading-snug">
        <div className="truncate text-muted" title={profile ?? undefined}>
          {profile ? <EntityMention entity={profileIcon && profileOf(session) ? { kind: "profile", ref: profileOf(session)!, hostId } : null}>{profile}</EntityMention> : "—"}
        </div>
        {model && (
          <div className="truncate text-caption/[inherit] text-subtle" title={rawIdTitle(model, modelShown) ?? model}>
            {modelShown}
          </div>
        )}
      </div>
      <div className="text-right text-caption/[inherit] text-subtle tabular-nums">{since !== null ? <RunningTime since={since} className="text-caption/[inherit]" /> : relativeTime(last)}</div>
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
            <MoreHorizontal size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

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
  const focusActivity = useApp((s) => s.activity);
  // Activity previews are kept for the focus host only.
  const activity = own ? focusActivity : NO_ACTIVITY;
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

  const progressOf = (id: string) => (progress[id]?.tab === tab ? progress[id] : undefined);
  const lastOf = (r: AgentRow) => progressOf(r.id)?.last ?? lastSeen(r, activity[r.id]?.at);
  const rows = useMemo(() => {
    const base = tabRows(group, archived.rows, tab);
    const ids = new Set(base.map((r) => r.id));
    // Rows acted on stay listed (stopped → offline, started → online, archived, restored) until the list closes.
    const kept = Object.entries(progress)
      .filter(([id, p]) => p.tab === tab && !ids.has(id))
      .map(([id, p]) => live.get(id) ?? p.row);
    return filterSortAgents([...base, ...kept], { query, sort, runtime }, lastOf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, group, archived, progress, live, query, sort, runtime, activity]);
  // Hundreds of agents: Profile faces past the first rows mount in steps (lib/useStagger).
  const profileIcons = useStaggeredCount(rows.length);

  const selectable = (id: string) => {
    const p = progressOf(id);
    return !p || p.phase === "failed" || p.phase === "hostBusy";
  };
  const order = rows.map((r) => r.id);
  const selectableShown = order.filter(selectable);
  const chosen = selectableShown.filter((id) => selected.has(id));
  const all = selectionState(selectableShown, selected);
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
  const confirmBulk = (action: Action, { ids, busyCount, owners }: ReturnType<typeof assess>): Promise<boolean> => {
    const busyNote = busyCount > 0 ? t("agents.busyNote", { count: busyCount }) : "";
    const join = (parts: string[]) => parts.filter(Boolean).join("\n\n");
    if (action === "start" || action === "restoreStart") return confirmDialog(t("agents.startConfirm", { count: ids.length }));
    if (action === "stop") return confirmDialog(join([t("agents.stopConfirm", { count: ids.length }), busyNote]), busyCount > 0);
    if (action === "detach") return confirmDialog(join([t("agents.detachConfirm", { count: ids.length }), ids.length < chosen.length ? t("agents.detachSkipsDirector") : ""]), true);
    return confirmDialog(join([t("agents.archiveConfirm", { count: ids.length }), busyNote, ...owners]), true);
  };

  /** `armed`: the armed button's second click. The selection is read again here; a change that needs more asks. */
  const bulk = async (action: Action, armed = false) => {
    const now = assess(action);
    const { ids, byId, level } = now;
    if (ids.length === 0 || busy) return;
    const starts = action === "start" || action === "restoreStart";
    if ((level === "dialog" || (level === "armed" && !armed)) && !(await confirmBulk(action, now))) return;
    setProgress((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        const row = byId.get(id)!;
        next[id] = { action, phase: "queued", tab, row, last: lastOf(row) };
      }
      return next;
    });
    setSelected(new Set());
    anchor.current = null;
    const update = (id: string, patch: Partial<Progress>) => setProgress((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id]!, ...patch } } : prev));
    const operationId = action === "start" || action === "stop" || action === "restoreStart"
      ? beginOperation(hostId, OPERATION_KIND[action], ids.map(id => ({key: id, name: byId.get(id)!.name}))) : null;
    // Detaches go one at a time: each is fenced by the project revision the one before advanced.
    await runLimited(ids, action === "detach" || starts ? 1 : START_CONCURRENCY, async (id) => {
      update(id, { phase: "running" });
      try {
        if (action === "detach") await members!.detach(id);
        else if (operationId) await trackedOperationItem({operationId, key: id}, () => perform(action, byId.get(id)!, hostId));
        else await perform(action, byId.get(id)!, hostId);
        update(id, { phase: "done", error: undefined });
      } catch (e) {
        update(id, isHostBusyActionPending(e) ? { phase: "hostBusy", error: undefined } : { phase: "failed", error: errorText(e) });
      }
    });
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
    const hint = action === "stop" ? t("agents.stopArmed", { count })
      : action === "archive" ? t("agents.archiveArmed", { count })
      : action === "detach" ? [t("agents.detachArmed", { count }), count < chosen.length ? t("agents.detachSkipsDirector") : ""].filter(Boolean).join(" ")
      : t("agents.startArmed", { count });
    return (
      <ArmedButton shape={BUTTON} idle={face} hint={hint} resetKey={`${tab}:${now.ids.join(",")}`} testId={`agent-list-${action}`} onConfirm={() => void bulk(action, true)}>
        {label}
      </ArmedButton>
    );
  };

  const move = (el: HTMLElement, delta: 1 | -1) => {
    const all = [...(el.parentElement?.querySelectorAll<HTMLElement>("[data-agent-row]") ?? [])];
    all[all.indexOf(el) + delta]?.focus();
  };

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
          <Search size={13} className="shrink-0 text-subtle" />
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
              profileIcon={i < profileIcons}
              live={live.get(row.id)}
              preview={activity[row.id]}
              last={lastOf(row)}
              progress={progressOf(row.id)}
              profileModels={profileModels}
              hostId={hostId}
              online={tab === "online"}
              checked={selected.has(row.id) && selectable(row.id)}
              selectable={selectable(row.id)}
              onToggle={(e) => toggle(row.id, e)}
              onOpen={() => open(row.id)}
              onMove={move}
              menu={() => {
                const current = live.get(row.id) ?? row;
                const own = members && tab !== "archived" ? members.rowMenu(current) : [];
                // An entry the page puts on top (e.g. 轮换主管…) is not repeated in the agent menu.
                const labels = new Set(own.flatMap((e) => (e && e !== "separator" ? [e.label] : [])));
                const agent = agentMenu(current.session, t, hostId).filter((e) => !e || e === "separator" || !labels.has(e.label));
                return own.length ? [...own, "separator", ...agent] : agent;
              }}
            />
          ))
        )}
      </div>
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
