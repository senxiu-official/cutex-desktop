// Sidebar agent rows (sidebar v2): a full row (status avatar, name, Director / 📌 / 新 tags, status tail,
// optional latest-message line), its compact one-line variant (running agents and the expanded
// 「N 个空闲」 fold: small avatar) and the compact offline row. Every variant puts its avatar in the
// same fixed column (AVATAR_COL), so names line up whatever the row shows; the status tail follows
// lib/statusTail (attention pill / running dot / passive text) in a fixed-height line box. Unseen finished turns (owner
// 2026-12-21, 方案一, docs/ui/sidebar-status.md) sit on the avatar's corner: the ones the owner started as the numbered
// bubble (bold name), the ones someone else started as a plain dot; no 「完成」 text. The avatar's spinning ring is kept
// only for a running turn the owner started (设置 → 侧栏 「自己发起的运行中智能体头像转圈」); the tail's running dot + time stay.
// Shared by the sidebar, the project flyout and the Projects page.
import { useAgentPause } from "../lib/agentPause";
import { Icon } from "@cutex-desktop/ui-icons";
import { SidebarPauseTag } from "./SidebarPauseTag";
import { CreatorAssistantMark } from "./StandaloneFilterRow";
import { Pin } from "lucide-react";
import { useAgentAudio } from "../lib/agentAudio";
import { memo, useContext, useMemo, useSyncExternalStore, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { resolveSidebarRoleLabel, useTermOverrides } from "../lib/terms";
import { isAssistantSession, usePa } from "../lib/personalAssistantStore";
import { formatAutoRetryWait } from "../lib/modelOverloadRetry";
import { useModelOverloadRetry } from "../lib/modelOverloadRetryView";
import { AllRowsCompact } from "../lib/allRowsCompact";
import { previewFromResource, previewLine, shortToolLine, type ActivityPreview } from "../lib/activity";
import { ToolLineText } from "./ToolLineText";
import { getTurnMarks, ownerUnreadCount, subscribeTurnMarks, turnMarksOn, unreadCount, type TurnMark } from "../lib/turnUnread";
import { useOwnerRunRing, useTurnOriginOn } from "../lib/ownerRunRing";
import { AgentBadge } from "./AgentBadge";
import { TurnErrorBadge } from "./TurnErrorSurface";
import { avatarCarriesMark } from "../lib/projectMark";
import { createdByOf, rowKey, rowRuntimeWarning, rowStatusWords, sameAgentRow, unknownRuntimeCode, shownName, type AgentRow } from "../lib/sidebar";
import { useIsFreshAgent } from "../lib/freshAgents";
import { useUiPrefs } from "../lib/prefs";
import { relativeTime } from "../lib/sidebarView";
import { lastSeen } from "../lib/offlineAgents";
import { featuresOf, useApp } from "../store";
import { BackgroundBot } from "./BackgroundBot";
import { BACKGROUND_WORK_FEATURE, showsBackgroundWork } from "../lib/agentBackgroundWork";
import { startWorkspaceDrag } from "../lib/workspaces";
import { openAgentPendingNotes } from "../lib/ownerNotify";
import { focusOwnerNote, useHostOwnerNotes } from "../lib/ownerNotifyStore";
import { openModifiers } from "../lib/openModifiers";
import { usePanes } from "../lib/paneStore";
import { useForetell, withHandlers } from "../lib/foretell";
import { usePrefetchIntent } from "../lib/conversationPrefetch";
import { agentEffect } from "../lib/workspaceEffects";
import { contextMenu, openMenuFrom } from "../lib/contextMenu";
import { agentMenu } from "../lib/menus";
import { runningSince, showsRunningRing, type AgentSignal } from "../lib/agentAttention";
import { statusTail } from "../lib/statusTail";
import { signalLabel, useRowSignal } from "../lib/attentionView";
import { avatarBadge, rowUnreadBadge, unreadLabel } from "../lib/avatarStatus";
import { paneMarkOf } from "../lib/paneMarks";
import { pinnedRows, showsPreview } from "../lib/sidebarLayout";
import { useGroupHostMark, useSidebarHosts } from "../lib/scopedSidebarView";
import { sidebarMark } from "../lib/hostScope";
import { HostMark } from "./HostMark";
import { PassiveText, RunningDot, RunningTime, StatusAvatar, StatusPill } from "./AgentStatus";
import { useChipFit } from "../lib/useChipFit";
import { ScriptText } from "./ScriptText";
import { realNameTip } from "../lib/agentAlias";import { realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { CountBadge, Tag } from "./Tag";
import { SelectionMark } from "./SelectionMark";
import { SpeedMark } from "./SpeedMark";
import { useAgentSpeed } from "../lib/agentSpeed";

/** Width of the avatar column (px) shared by every row variant; smaller avatars sit centred in it (design 040 §3.1 scale: 20 in a 32 px row). The offline 「更多」 link (Sidebar) indents to the name column: 6 + 20 + 8 = 34px. */
const AVATAR_COL = 20;

/** A row's avatar in the fixed avatar column. */
function AvatarCell({ children, min }: { children: ReactNode; min?: number }) {
  // `--avatar-col`: the sidebar widens the column for its IM-style rows so every variant's names line up.
  return (
    <span data-avatar-col="" className="flex shrink-0 items-center justify-center" style={{ width: `var(--avatar-col, ${AVATAR_COL}px)`, minWidth: min }}>
      {children}
    </span>
  );
}

/** A speaker after the name while a tab in this agent's own Shelf plays sound (lib/agentAudio; owner 2026-11-10). */
function AudioMark({ hostId, sessionId }: { hostId: string | null | undefined; sessionId: string }) {
  const { t } = useI18n();
  const audio = useAgentAudio(hostId, sessionId);
  if (!audio) return null;
  const label = t(audio === "muted" ? "sidebar.audioMuted" : "sidebar.audioPlaying");
  return (
    <span className="flex shrink-0 text-subtle" data-tip={label} data-row-audio={audio}>
      {audio === "muted" ? <Icon name="soundOff" size="xs" label={label} /> : <Icon name="sound" size="xs" label={label} />}
    </span>
  );
}

/** ⚡ / ⚡⚡ after the name while the agent runs at Fast / Ultrafast (owner 2026-12-02; lib/agentSpeed). */
function RowSpeed({ row }: { row: AgentRow }) {
  return <SpeedMark speed={useAgentSpeed(row.hostId, row.session)} size={10} />;
}

/** Same row-local name tag look for 主管 and 新 (they describe the agent, not its state). */

/** The 📌 after a pinned row's name (menu 置顶; device-local). */
function PinMark() {
  const { t } = useI18n();
  return (
    <span className="flex shrink-0 text-subtle" data-tip={t("sidebar.pinned")} data-row-pinned="">
      <Pin size={10} className="rotate-45" aria-label={t("sidebar.pinned")} />
    </span>
  );
}

/**
 * The IM-style second line (lib/activity previewLine): the last message as plain text (「你：…」 for the
 * owner's), while running the current step; nothing seen yet: the row's status.
 */
function Preview({ row, preview, running }: { row: AgentRow; preview: ActivityPreview | undefined; running: boolean }) {
  const { t } = useI18n();
  const retry = useModelOverloadRetry(row.id, row.hostId);
  if (retry && row.status !== "unknown" && row.status !== "offline") return <span>{formatAutoRetryWait(t, retry)}</span>;
  const line = previewLine(preview, running);
  // A runtime status this app does not know: its words and code take the line (owner 2026-12-06).
  if (!line || rowRuntimeWarning(row) || unknownRuntimeCode(row) !== null) return <span data-runtime-code={unknownRuntimeCode(row) ?? undefined}>{rowStatusWords(t, row)}</span>;
  // A command shows only its first word (design 060 §6: 「$ cargo」); the whole line in the tooltip.
  if (line.kind === "tool") return <span className="font-mono text-caption/[inherit]" data-tip={line.text}><ToolLineText text={shortToolLine(line.text)} /></span>;
  if (line.kind === "input") return <span><span className="text-muted">{t("sidebar.previewYou")}</span><ScriptText text={line.text} /></span>;
  const tone = line.kind === "received" ? "text-accent/80" : line.kind === "retry" ? "text-warn" : "";
  return <span className={tone}><ScriptText text={line.text} /></span>;
}

/**
 * Right side of a row, one tier of lib/statusTail: the attention pill (needs-you / 出错), the running dot + elapsed
 * time, else the last activity (also for 完成: the avatar's corner says it). Activity / passive text gives way to ⋯ on hover.
 */
function RowTail({ row, signal, last, needs, compact, fit, openHost }: { row: AgentRow; signal: AgentSignal; last: number; needs: ReturnType<typeof useRowSignal>["needs"]; compact: boolean; fit: boolean; openHost: string | null }) {
  const { t } = useI18n();
  const retry = useModelOverloadRetry(row.id, row.hostId);
  if (retry && signal !== "needsYou" && signal !== "offline" && signal !== "unknown") return <PassiveText text={formatAutoRetryWait(t, retry)} className="group-hover:hidden" />;
  // A runtime status this app does not know: its words and code in the tail, also on one-line rows (owner 2026-12-06).
  if (unknownRuntimeCode(row) !== null) return <UnknownRuntimeTail row={row} />;
  const tail = statusTail(signal, signal === "running" ? runningSince(row) : null);
  if (tail.tier === "attention") {
    const pill = <StatusPill signal={signal} needs={needs} compact={compact} fit={fit} />;
    // The open agent's 等…回复 / 需要你 from a message: the pill jumps to that card (selecting it again does nothing else).
    return openHost && needs?.notificationIds?.length ? <NoteJump agentId={row.id} hostId={openHost}>{pill}</NoteJump> : pill;
  }
  if (tail.tier === "activity") {
    return tail.since !== null ? (
      <RunningTime since={tail.since} dot className="group-hover:hidden" />
    ) : (
      <span className="flex h-4 shrink-0 items-center group-hover:hidden">
        <RunningDot title={t("status.running")} />
      </span>
    );
  }
  return <PassiveText text={relativeTime(last)} className="group-hover:hidden" />;
}

/** The pill of the open agent's row as a button to its first pending owner notice (lib/ownerNotify openAgentPendingNotes). */
function NoteJump({ agentId, hostId, children }: { agentId: string; hostId: string; children: ReactNode }) {
  const { t } = useI18n();
  const byId = useHostOwnerNotes(hostId);
  const target = useMemo(() => openAgentPendingNotes(byId, agentId)[0], [byId, agentId]);
  if (!target) return <>{children}</>;
  return (
    <button
      type="button"
      data-row-note-jump=""
      // Counted as the chip slot by 状态标签 自动 (lib/useChipFit skips it among the line's children).
      data-fit-chip=""
      data-tip={t("ownerNotify.pending.jump")}
      onClick={(e) => {
        e.stopPropagation();
        focusOwnerNote(agentId, target.notificationId, hostId);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="press-avatar flex shrink-0 rounded-full hover:brightness-95 focus-visible:outline-2 focus-visible:outline-accent"
    >
      {children}
    </button>
  );
}

/**
 * A row's host (multi-host sidebar): selection, preview, menu and open go to that host; a row of a host
 * that is offline is greyed and cannot be opened (RFC §8.5).
 */
function useRowHost(row: AgentRow, withPreview = true) {
  const { t } = useI18n();
  const hosts = useSidebarHosts();
  const focus = useApp((s) => s.hosts?.active ?? "local");
  const host = row.hostId ?? focus;
  const own = host === focus;
  const selected = useApp((s) => s.selectedId === row.id && (s.selectedHost ?? focus) === host && s.view.kind === "conversation");
  const live = useApp((s) => (own && withPreview ? s.activity[row.id] : undefined));
  // Another host's previews come from its snapshot (its live deltas are not followed here).
  const seeded = useMemo(() => (own || !withPreview ? undefined : (previewFromResource(row.session) ?? undefined)), [own, withPreview, row.session]);
  // The group header names its host once: only a row of another host keeps its dot.
  const headerHost = useGroupHostMark();
  const look = headerHost !== null && headerHost === host ? null : sidebarMark(hosts, row.hostId);
  const unavailable = hosts?.stateOf(row.hostId) === "offline";
  const label = hosts?.look(row.hostId)?.label ?? host;
  const effect = (beside: boolean) => agentEffect({ hostId: host, key: row.id, title: row.name }, beside ? "beside" : "replace");
  const rowForetell = useForetell((m) => effect(m.beside).foretell, { disabled: unavailable });
  // Hover / keyboard focus reads the conversation ahead of the click (lib/conversationPrefetch).
  const prefetch = usePrefetchIntent(unavailable ? null : { hostId: host, sessionId: row.session.cutexSessionId });
  return {
    selected,
    host,
    own,
    preview: own ? live : seeded,
    look,
    unavailable,
    /**
     * Plain click: the focused conversation pane shows it (or the pane already showing it gets the
     * focus; a minimised one comes back on its side). Ctrl/⌘-click, middle click, Ctrl/⌘+Enter: a
     * workspace beside (lib/workspaceEffects agentEffect — the same effect the hover foretells, 008).
     */
    open: (e?: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; button?: number }) => {
      if (unavailable) { useApp.getState().notify(t("sidebar.hostRowOffline", { host: label })); return; }
      effect(!!e && openModifiers(e).newInstance).run();
    },
    /** The row's hover / keyboard-focus preview (Ctrl/⌘ held: the beside one). */
    foretell: withHandlers(prefetch, rowForetell),
    menu: () => agentMenu(row.session, t, host),
    offlineTitle: unavailable ? t("sidebar.hostRowOffline", { host: label }) : null,
  };
}

/** Same row content and variant (the memo of AgentRowButton). */
const sameRowButton = (a: { row: AgentRow; compact?: boolean; lead?: boolean }, b: { row: AgentRow; compact?: boolean; lead?: boolean }) => !!a.compact === !!b.compact && !!a.lead === !!b.lead && sameAgentRow(a, b);

/** Width (px) the IM line's preview keeps before a needs-you pill shrinks to its count (状态标签 自动). */
const PREVIEW_ROOM = 72;

/** A row's turn mark (unread count) from its own host's marks. */
function useRowMark(row: AgentRow, host: string, own: boolean) {
  // Only this row's mark (perf §9): a turn ending anywhere re-rendered every row.
  return useSyncExternalStore(subscribeTurnMarks, () => (own ? getTurnMarks()[row.id] : turnMarksOn(host)[row.id]));
}

// Memoized by row content: the sidebar model is rebuilt when a row's data changes, not per streamed token
// (lib/sessionsMeta); a row re-renders for its own preview / selection / signal only.
/**
 * `compact`: one short line (16px avatar centred in the avatar column, 20px among IM-style rows; no
 * preview). Inside a project group the name drops the group's shared prefix (`shortName`; the full
 * name in the tooltip). Otherwise IM-style
 * (消息预览 on, the default): avatar, name and time over the last message and the badge (需要你 /
 * 出错 pill, unread count); the running dot and time on the first line. 消息预览 off: one line.
 * `lead` (the 个人助理 group, owner 2026-11-28): laid out exactly like a Director's row (消息预览 「主管」 shows it in
 * two lines too, so its avatar is the Director row's size); ignored for compact rows.
 */
export const AgentRowButton = memo(function AgentRowButton({ row, compact: compactRow = false, lead = false }: { row: AgentRow; compact?: boolean; lead?: boolean }) {
  const { t, locale } = useI18n();
  const terms = useTermOverrides();
  const director = resolveSidebarRoleLabel(terms, locale, "director"), operator = resolveSidebarRoleLabel(terms, locale, "operator"), assistantLabel = resolveSidebarRoleLabel(terms, locale, "assistant");
  // Layout B 「全部」 (lib/allRowsCompact): every row compact, 20 px avatar.
  const allCompact = useContext(AllRowsCompact);
  const compact = compactRow || allCompact;
  const { selected, host, own, preview, look, unavailable, open, menu, offlineTitle, foretell } = useRowHost(row);
  // A 个人助理's agent carries its role chip like a Director (the 术语 setting's word).
  const assistant = usePa((s) => isAssistantSession(s, host, row.session.cutexSessionId));
  const pause = useAgentPause(host, row.session.cutexSessionId);
  const { rowPreview, statusChips } = useUiPrefs();
  const { signal, needs } = useRowSignal(row);
  const backgroundSupported = useApp(s => featuresOf(s, host).has(BACKGROUND_WORK_FEATURE));
  const background = !unavailable && showsBackgroundWork(row.session.runtime, signal, backgroundSupported);
  const mark = useRowMark(row, host, own);
  const last = Math.max(row.lastActivity, preview?.at ?? 0);
  const twoLines = !compact && showsPreview({ isDirector: row.isDirector || lead }, rowPreview);
  // Who started the unseen turns (attention-turn-origin-v1; other hosts: nobody is the owner, a plain dot).
  const ownerUnread = ownerUnreadCount(mark, useTurnOriginOn(host));
  const ownerRunning = useOwnerRunRing(host, row.session.cutexSessionId);
  // Bold for what the owner acts on and for replies to the owner's own turns; someone else's finished turn is the dot only.
  const flagged = signal === "needsYou" || signal === "error" || (signal === "done" && ownerUnread > 0);
  const unreadBadge = signal === "done" ? rowUnreadBadge(ownerUnread, unreadLabel(t, unreadCount(mark), ownerUnread)) : null;
  // Created recently and not opened yet (lib/freshAgents): a small 「新」 marker.
  const fresh = useIsFreshAgent(rowKey(row));
  // 状态标签 自动: re-measured when the line resizes or its content changes (lib/useChipFit).
  const chipFit = useChipFit(statusChips, [shownName(row), signal, needs?.count, needs?.reasons.join(), row.isDirector, row.isOperator, assistant, row.operatorRestartRequired, row.pinned, !!look, fresh, twoLines]);
  // Compact rows under IM-style rows (消息预览 on): a 20 px avatar (sidebar density), else 16 px.
  const avatar = twoLines ? IM_AVATAR : compact ? (rowPreview === "off" && !allCompact ? 16 : COMPACT_IM_AVATAR) : AVATAR_COL;
  const nameTags = (
    <>
      {row.isDirector && director && <Tag fit className="flex-1 max-w-max" data-tip={t("sidebar.director")} data-director-tag="">{director}</Tag>}
      {row.isOperator && operator && <Tag fit className="flex-1 max-w-max" data-tip={t("sidebar.operator")} data-operator-tag="">{operator}</Tag>}
      {assistant && assistantLabel && <Tag fit className="flex-1 max-w-max" data-tip={t("sidebar.assistant")} data-assistant-tag="">{assistantLabel}</Tag>}
      <CreatorAssistantMark hostId={host} row={row} />
      <SidebarPauseTag hostId={host} session={row.session} />
      <LeftProjectTag row={row} />
      {!twoLines && row.operatorRestartRequired && <Tag fit className="flex-1 max-w-max" data-operator-restart-required="" tone="attention" data-tip={t("sidebar.operatorRestartRequired")}>{t("sidebar.operatorRestartRequired")}</Tag>}
      {row.pinned && <PinMark />}
      {fresh && (
        <Tag tone="accent" data-tip={t("sidebar.freshHint")} data-testid="agent-fresh">
          {t("sidebar.fresh")}
        </Tag>
      )}
    </>
  );
  const hoverActions = (
    <>
      <button
        data-fit-skip=""
        data-tip={t("menu.more")} aria-label={t("menu.more")}
        onClick={(e) => {
          e.stopPropagation();
          openMenuFrom(e.currentTarget, menu());
        }}
        className="press-icon hidden shrink-0 rounded px-0.5 text-subtle group-hover:block hover:bg-surface hover:text-foreground"
      >
        <Icon name="more" />
      </button>
    </>
  );
  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={unavailable || undefined}
      onClick={(e) => open(e)}
      onAuxClick={(e) => e.button === 1 && open(e)}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      {...withHandlers({ onPointerDown: (e: ReactPointerEvent) => void (!unavailable && startWorkspaceDrag({ kind: "agent", hostId: row.hostId ?? useApp.getState().hosts?.active ?? "local", key: row.id, title: row.name }, e)) }, foretell)}
      onKeyDown={(e) => {
        // Enter / Space = click; Ctrl/⌘ held = Ctrl/⌘-click (window audit #10).
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        open(e);
      }}
      onContextMenu={contextMenu(menu)}
      data-row-selectable=""
      data-row-key={rowKey(row)}
      data-created-by={createdByOf(row.session)}
      data-row-selected={selected ? "" : undefined}
      data-row-compact={compact ? "" : undefined}
      data-row-im={twoLines ? "" : undefined}
      data-row-lead={lead ? "" : undefined}
      data-tip={offlineTitle ?? (twoLines ? undefined : [labelOf(row), preview?.text].filter(Boolean).join("\n"))}
      className={`density-row press group flex w-full cursor-default items-center rounded-md px-1.5 text-left ${twoLines ? "gap-2.5 rounded-lg py-1.5" : compact ? "gap-2 py-px" : "gap-2 py-[3px]"} ${
        selected ? "bg-selected" : "hover:bg-hover"
      } ${unavailable ? "opacity-50" : ""}`}
    >
      <AvatarCell min={twoLines ? IM_AVATAR : undefined}>
        <StatusAvatar hostId={host} name={row.name} initial={row.initial} color={row.color} avatar={row.session.avatar} seed={row.session.cutexSessionId} size={avatar} signal={signal} running={ownerRunning && showsRunningRing(signal, row.session)} runningPaused={!!pause?.held?.length} badge={unreadBadge ?? (twoLines ? avatarBadge(signal, needs, unreadCount(mark)) : undefined)} />
      </AvatarCell>
      {twoLines ? (
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex h-5 items-center gap-1">
            {look && <HostMark host={look} dotOnly />}
            <span data-tip={row.shortName ? labelOf(row) : undefined} className={`min-w-0 truncate text-ui/[inherit] ${flagged ? "font-semibold" : "font-medium"} ${signal === "offline" || signal === "unknown" ? "text-muted" : ""}`}><ScriptText text={shownName(row)} /></span>
            <TurnErrorBadge session={row.session} hostId={host} />
            <AudioMark hostId={row.hostId} sessionId={row.session.cutexSessionId} />
            <RowSpeed row={row} />
            <AgentBadge badge={row.session.badge} hostId={row.hostId} onAvatar={avatarCarriesMark(avatar)} />
            {nameTags}
            <span className="ml-auto" />
            <ImTime row={row} signal={signal} last={last} />
            {hoverActions}
          </div>
          <div ref={chipFit.lineRef} className="relative flex h-[18px] items-center gap-1.5">
            {row.operatorRestartRequired && <Tag data-operator-restart-required="" tone="attention">{t("sidebar.operatorRestartRequired")}</Tag>}
            <span data-fit-name="" aria-hidden className="pointer-events-none invisible absolute h-0 overflow-hidden" style={{ width: PREVIEW_ROOM }} />
            <span data-row-preview="" data-fit-skip="" className="min-w-0 flex-1 truncate text-meta/[inherit] leading-4 text-subtle">
              <Preview row={row} preview={preview} running={signal === "running" || row.status === "running"} />
            </span>
            {background && <BackgroundBot />}
            <RowBadge row={row} signal={signal} needs={needs} mark={mark} compact={chipFit.compact} fit={statusChips === "auto"} openHost={selected ? host : null} />
          </div>
        </div>
      ) : (
        <div className="min-w-0 flex-1 leading-tight">
          <div ref={chipFit.lineRef} className="flex h-5 items-center gap-1">
            {look && <HostMark host={look} dotOnly />}
            <AgentBadge badge={row.session.badge} hostId={row.hostId} onAvatar={avatarCarriesMark(avatar)} />
            <span data-fit-name="" className={`min-w-0 truncate text-ui/[inherit] ${flagged ? "font-semibold" : signal === "offline" || signal === "unknown" ? "text-muted" : ""}`}><ScriptText text={shownName(row)} /></span>
            <TurnErrorBadge session={row.session} hostId={host} />
            <AudioMark hostId={row.hostId} sessionId={row.session.cutexSessionId} />
            <RowSpeed row={row} />
            {nameTags}
            <span className="ml-auto" />
            {background && <BackgroundBot />}
            <RowTail row={row} signal={signal} last={last} needs={needs} compact={chipFit.compact} fit={statusChips === "auto"} openHost={selected ? host : null} />
            {hoverActions}
          </div>
        </div>
      )}
    </div>
  );
}, sameRowButton);

/** Avatar size (px) of an IM-style row. */
const IM_AVATAR = 32;

/** Avatar size (px) of a compact row among IM-style rows. */
const COMPACT_IM_AVATAR = 20;

/** First line's right end of an IM row: the running dot + elapsed time, else when it last spoke; ⋯ on hover. */
function ImTime({ row, signal, last }: { row: AgentRow; signal: AgentSignal; last: number }) {
  const { t } = useI18n();
  const retry = useModelOverloadRetry(row.id, row.hostId);
  if (retry && signal !== "offline" && signal !== "unknown") return <PassiveText text={formatAutoRetryWait(t, retry)} className="group-hover:hidden" />;
  if (signal === "running") {
    const since = runningSince(row);
    return since !== null ? (
      <RunningTime since={since} dot className="group-hover:hidden" />
    ) : (
      <span className="flex h-4 shrink-0 items-center group-hover:hidden">
        <RunningDot title={t("status.running")} />
      </span>
    );
  }
  return <PassiveText text={relativeTime(last)} className="group-hover:hidden" />;
}

/**
 * Second line's right end of an IM row: the attention pill (需要你 / 出错; the open agent's jumps to its
 * card), else the unread count of finished turns not seen yet.
 */
function RowBadge({ row, signal, needs, mark, compact, fit, openHost }: { row: AgentRow; signal: AgentSignal; needs: ReturnType<typeof useRowSignal>["needs"]; mark: TurnMark | undefined; compact: boolean; fit: boolean; openHost: string | null }) {
  if (signal === "needsYou" || signal === "error") {
    const pill = <StatusPill signal={signal} needs={needs} compact={compact} fit={fit} plain />;
    return openHost && needs?.notificationIds?.length ? <NoteJump agentId={row.id} hostId={openHost}>{pill}</NoteJump> : pill;
  }
  // The unread count is the avatar's corner badge now (IM rows are always two-line; compact rows never reach here).
  return null;
}

/**
 * A runtime status this app does not know, in a row's tail: the code itself (a narrow sidebar has no room for words and
 * code beside the name), the words with the code on hover; the two-line rows' second line says both (Preview).
 */
function UnknownRuntimeTail({ row }: { row: AgentRow }) {
  const { t } = useI18n();
  const code = unknownRuntimeCode(row);
  if (code === null) return null;
  return (
    <span data-tail-tier="passive" data-runtime-code={code} data-tip={rowStatusWords(t, row)} className="inline-flex h-4 min-w-0 max-w-[45%] shrink items-center truncate text-caption/[inherit] leading-4 whitespace-nowrap text-subtle group-hover:hidden">
      <span className="truncate">{code}</span>
    </span>
  );
}

/**
 * An agent whose project is archived (or not in its host's project list) while the agent is not: listed under 独立智能体
 * with this tag, the project named on hover (lib/sidebar leftProject; owner report 2026-12-06).
 */
function LeftProjectTag({ row }: { row: AgentRow }) {
  const { t } = useI18n();
  const left = row.leftProject;
  if (!left) return null;
  const archived = left.reason === "archived";
  return (
    <Tag fit tone="attention" className="flex-1 max-w-max" data-left-project={left.reason} data-tip={archived ? t("sidebar.leftProject.archivedTip", { name: left.name }) : t("sidebar.leftProject.unlistedTip", { name: left.name, id: left.id })}>
      {archived ? t("sidebar.leftProject.archived") : t("sidebar.leftProject.unlisted")}
    </Tag>
  );
}

/** An offline agent as one compact dimmed line: small avatar, name, last activity; ⋯ / right-click = agent menu. */
export const OfflineRow = memo(function OfflineRow({ row }: { row: AgentRow }) {
  const { t, locale } = useI18n();
  const terms = useTermOverrides();
  const director = resolveSidebarRoleLabel(terms, locale, "director"), operator = resolveSidebarRoleLabel(terms, locale, "operator"), assistantLabel = resolveSidebarRoleLabel(terms, locale, "assistant");
  const { selected, host, preview, look, unavailable, open, menu, offlineTitle, foretell } = useRowHost(row);
  const assistant = usePa((s) => isAssistantSession(s, host, row.session.cutexSessionId));
  const previewAt = preview?.at;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={unavailable || undefined}
      data-tip={offlineTitle ?? [labelOf(row), row.session.note].filter(Boolean).join("\n")}
      onClick={(e) => open(e)}
      onAuxClick={(e) => e.button === 1 && open(e)}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      {...withHandlers({ onPointerDown: (e: ReactPointerEvent) => void (!unavailable && startWorkspaceDrag({ kind: "agent", hostId: row.hostId ?? useApp.getState().hosts?.active ?? "local", key: row.id, title: row.name }, e)) }, foretell)}
      onKeyDown={(e) => {
        // Enter / Space = click; Ctrl/⌘ held = Ctrl/⌘-click (window audit #10).
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        open(e);
      }}
      onContextMenu={contextMenu(menu)}
      data-row-selectable=""
      data-row-key={rowKey(row)}
      data-row-selected={selected ? "" : undefined}
      className={`press group flex w-full cursor-default items-center gap-2 rounded-md px-1.5 py-px text-left ${selected ? "bg-background shadow-e1" : "hover:bg-hover"} ${unavailable ? "opacity-50" : ""}`}
    >
      <AvatarCell>
        {/* Offline (option 甲, owner 2026-12-10): the avatar draws it — a faded face in its model-coloured frame. */}
        <StatusAvatar hostId={host} name={row.name} initial={row.initial} color={row.color} avatar={row.session.avatar} seed={row.session.cutexSessionId} size={20} signal="offline" />
      </AvatarCell>
      <div className="flex h-5 min-w-0 flex-1 items-center gap-1">
        {look && <HostMark host={look} dotOnly />}
        <AgentBadge badge={row.session.badge} hostId={row.hostId} />
        <span className={`min-w-0 truncate text-ui/[inherit] ${selected ? "text-foreground" : "text-muted group-hover:text-foreground"}`}><ScriptText text={shownName(row)} /></span>
        <TurnErrorBadge session={row.session} hostId={host} />
        <AudioMark hostId={row.hostId} sessionId={row.session.cutexSessionId} />
            <RowSpeed row={row} />
        {row.isDirector && director && <Tag fit className="flex-1 max-w-max" data-tip={t("sidebar.director")} data-director-tag="">{director}</Tag>}
        {row.isOperator && operator && <Tag fit className="flex-1 max-w-max" data-tip={t("sidebar.operator")} data-operator-tag="">{operator}</Tag>}
        {assistant && assistantLabel && <Tag fit className="flex-1 max-w-max" data-tip={t("sidebar.assistant")} data-assistant-tag="">{assistantLabel}</Tag>}
      <CreatorAssistantMark hostId={host} row={row} />
        <SidebarPauseTag hostId={host} session={row.session} />
        <LeftProjectTag row={row} />
        {row.operatorRestartRequired && <Tag fit className="flex-1 max-w-max" data-operator-restart-required="" tone="attention" data-tip={t("sidebar.operatorRestartRequired")}>{t("sidebar.operatorRestartRequired")}</Tag>}
        {row.pinned && <PinMark />}
        <span className="ml-auto" />
        {/* A runtime status this app does not know: its code instead of the last activity (owner 2026-12-06). */}
        {unknownRuntimeCode(row) !== null ? <UnknownRuntimeTail row={row} /> : <PassiveText text={rowRuntimeWarning(row) ? rowStatusWords(t, row) : relativeTime(lastSeen(row, previewAt))} className="group-hover:hidden" />}
        <button
          data-tip={t("menu.more")} aria-label={t("menu.more")}
          onClick={(e) => {
            e.stopPropagation();
            openMenuFrom(e.currentTarget, menu());
          }}
          className="press-icon hidden shrink-0 rounded px-0.5 text-subtle group-hover:block hover:bg-surface hover:text-foreground"
        >
          <Icon name="more" />
        </button>
      </div>
    </div>
  );
}, sameAgentRow);
/** The pinned rows (menu 置顶) of a collapsed group, as full rows under its header; nothing without pins. */
export function PinnedRows({ rows, className }: { rows: readonly AgentRow[]; className?: string }) {
  const pins = pinnedRows(rows);
  if (pins.length === 0) return null;
  return (
    <div className={className} data-pinned-rows="">
      {pins.map((row) => (
        <AgentRowButton key={rowKey(row)} row={row} />
      ))}
    </div>
  );
}

/** Row tooltip head: the shown name, plus the real name under an alias. */
function labelOf(row: AgentRow): string {
  return realNameTip(row.session) ? `${row.name} · ${realAgentName(row.session)}` : row.name;
}
