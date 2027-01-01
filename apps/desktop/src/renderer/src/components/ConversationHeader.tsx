import { openInZoneEntry } from "../lib/publicZone";
import { usesInputLedger } from "../lib/deliveryMode";
import { agentState, featuresOf } from "../store";
import { TurnErrorBanner } from "./TurnErrorSurface";
import { HeaderMemberScope } from "./MemberScope";
import { SessionDeliveryStatus } from "./PendingSends";
import { setAppearance, useAppearance } from "../lib/appearance";
import { usePortraitOn } from "../lib/portrait";
// Each conversation keeps its own host/agent header. Line 1 has name, role, online and notifications
// on the left; the right is reserved for pane controls. Line 2 has project · host · cwd · branch,
// then the agent's services at the far right. Services become Globe/count at medium widths and a
// functional overflow menu at narrow widths or with the one-line preference. lib/convHeader.ts
// observes only these layout stages; service/notification data is subscribed once in AgentActions.
import { AgentPauseTag } from "./AgentPauseParts";
import { AgentSpendChip } from "./AgentSpendChip";
import { ProjectPauseTag } from "./ProjectPauseParts";
import { Fragment, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import { isManagedWorktreeBranch, worktreeRecord } from "../lib/managedWorktrees";
import { MANAGED_WORKTREES_OWNERSHIP_FEATURE, availabilityWords, ownershipWords, useWorktreeRows } from "../lib/worktreeOwnership";
import { shortObjectId } from "@cutex-desktop/cutex-client/worktrees";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { GitStatus, NotificationLevel, WorkspaceScope } from "../../../shared/ipc";
import { INDEPENDENT_PROJECT } from "../../../shared/notificationLevels";
import { useI18n } from "../i18n";
import { contextMenu, openMenuAt, openMenuFrom, runAction, type MenuEntry } from "../lib/contextMenu";
import { useDeskId } from "../lib/deskContext";
import { desksEnabled } from "../lib/deskWindows";
import { moveToDesk, moveToMain } from "../lib/deskActions";
import { replaceColumnEntry } from "../lib/replaceColumn";
import { ARMED_COUNTDOWN, useArmed } from "../lib/armedConfirm";
import { useRuntimeStartSince } from "../lib/runtimeStart";
import { agentMenu, runtimeItem } from "../lib/menus";
import { isQuickChat, realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { projectIcon } from "../lib/projectIcons";
import { useProjectIcons } from "../lib/projectIconSync";
import { hostListKeys, toggleStarred, useUiPrefs } from "../lib/prefs";
import { gitStatusFlight } from "../lib/gitStatusFlight";
import { hostKey } from "../lib/hostKeys";
import { services as appServices } from "../modules/app";
import { CountBadge } from "./Tag";
import { usePa } from "../lib/personalAssistantStore";
import { openHostAgent } from "../lib/hostLists";
import { hostPageParam } from "../lib/targetHost";
import { toggleProjectMuted, useProjectMuted, useProjectMuteSupported } from "../lib/notificationLevelsStore";
import { notifyHidden, notifyLook, notifyMenu, notifyTooltip, type NotifyState } from "../lib/notifyControl";
import { openChanges } from "../lib/sideOpen";
import { scopeFor, scopeKey, shortenHome } from "../lib/workspace";
import { diffTotals, gitChipTip, WorkspaceContext } from "../lib/workspaceView";
import { GitChipCounts } from "./GitChipCounts";
import { convHeaderInfo, useHeaderLayout, type ConvHeaderFold, type ConvHeaderInfo } from "../lib/convHeader";
import { toggleExclusive, toggleFullscreenPanel, toggleMaximize } from "../lib/paneActions";
import { useGrow } from "../lib/panelGrow";
import { usePanelFull } from "../lib/panelFull";
import { useLongPress } from "../lib/longPress";
import { closePaneWithHint, liveShelfState, movePane, moveTarget, otherShelfState, shelfLauncherMenu, toggleConvShelf, type ConvShelfState } from "../lib/convPaneControls";
import { useSideView } from "../lib/sideComponents";
import { useSide } from "../lib/sideLayoutStore";
import { focusConversationPane, usePanes } from "../lib/paneStore";
import { conversationPanes } from "../lib/paneLayout";
import { canStrip, stripPanes, useStrips } from "../lib/convStrips";
import { useForetell, withHandlers } from "../lib/foretell";
import { closeEffect, maximizeForetell, minimizeEffect, shelfOnlyEffect, stripEffect, type Effect } from "../lib/workspaceEffects";
import { exclusiveForetell, fullscreenForetell, moveForetell } from "../lib/menuForetells";
import { useConvRailPages } from "../lib/workspaceRowView";
import { usePeerSource, usePeerViewContext } from "../lib/shelfSource";
import { convKey } from "../lib/convShelves";
import { sideDragHandle } from "../lib/sideDnd";
import { useHostScope } from "../lib/useHostScope";
import { realNameTip } from "../lib/agentAlias";import { paAgentOf, usePaAgentsVersion, type PaAgentEntry } from "../lib/paNames";
import { resolveSidebarRoleLabel, useTermOverrides } from "../lib/terms";
import { agentHost, hostApi, sidebarOf, useApp, viewOf } from "../store";
import { Avatar } from "./Avatar";
import { connectionProblem } from "../lib/runtimeConnection";
import { workShownRunning, sessionBusy } from "../lib/workState";
import type { AvatarPresence } from "../lib/avatarStatus";
import { formatAutoRetryWait } from "../lib/modelOverloadRetry";
import { useModelOverloadRetry } from "../lib/modelOverloadRetryView";
import { HostDot } from "./HostMark";
import { ProjectBadge } from "./ProjectBadge";
import { ScriptText } from "./ScriptText";
import { ArmedHint } from "./ArmedHint";
import { AgentServicesView } from "./ServiceLinks";
import { panelSettingsItem } from "../lib/panelSettings";
import { panelGuideItem, panelGuideTail } from "../lib/panelGuideMenu";
import { useAgentServiceList } from "../lib/serviceLinkView";
import { Tag } from "./Tag";
import { RuntimeMark } from "./RuntimeMark";
import { bindingLabel, keyVar } from "../lib/keybindings";
import { InfoMark } from "./InfoMark";
import { isElement } from "../lib/ownerWindow";
import { PRESS_ICON } from "./Button";
import { StatusDot } from "./StatusDot";
import { EntityIcon } from "./EntityIcon";
import { openPaSurface } from "../lib/paOpen";
import { useAgentAvatar } from "../lib/agentAvatar";
import { SpeedMark } from "./SpeedMark";
import { useAgentSpeed } from "../lib/agentSpeed";

/** Quiet pass: a control in its default state shows on hover / keyboard focus of the header. */
/** Status items that show on hover / focus of the header only (在线 when idle, the bell when plain on). */
const HOVER_ONLY = "opacity-0 transition-opacity group-hover/phead:opacity-100 group-focus-within/phead:opacity-100 focus-visible:opacity-100";
// Owner 2026-10-25: the pane's window controls always show (no hover-only), quieter until the header is hovered / focused.
const ON_DEMAND = "opacity-60 transition-opacity group-hover/phead:opacity-100 group-focus-within/phead:opacity-100 hover:opacity-100 focus-visible:opacity-100";
/** The same for a control that is greyed out (放大 with no gap to grow into). */
const ON_DEMAND_DIM = "opacity-25 transition-opacity group-hover/phead:opacity-40 group-focus-within/phead:opacity-40 focus-visible:opacity-40";

/**
 * Git status of the pane's agent: the shared workspace watch for the selected agent (App), else one read
 * for this agent (a column beside the focused one; it refreshes when the column gets the focus).
 */
function usePaneGit(hostId: string, sessionId: string | null): GitStatus | null {
  const shared = useContext(WorkspaceContext);
  const selectedHere = useApp((s) => !!sessionId && s.selectedId === sessionId && agentHost(s) === hostId);
  const key = useApp((s) => {
    const scope = scopeFor(sidebarOf(s, hostId), sessionId);
    return scope ? scopeKey(scope) : null;
  });
  const [own, setOwn] = useState<GitStatus | null>(null);
  useEffect(() => {
    setOwn(null);
    if (selectedHere || !key) return;
    const at = key.indexOf(":");
    const scope = { kind: key.slice(0, at), id: key.slice(at + 1) } as WorkspaceScope;
    // The same shared reader as the workspace watch: never a second read of a workspace already being read.
    const flight = gitStatusFlight(hostKey(hostId, key), () => hostApi(hostId).gitStatus(scope));
    const off = flight.subscribe((result) => setOwn(result.ok ? result.status : null));
    flight.ensure();
    return off;
  }, [selectedHere, key, hostId]);
  return selectedHere ? shared.git : own;
}

/** The agent's alert level + its group's host mute (lib/notifyControl.ts), for the bell and the ⋯ menu. */
function useNotify(session: SessionResource | null, hostId: string, info: ConvHeaderInfo | null) {
  const { t } = useI18n();
  const threadId = session?.native.threadId ?? null;
  const [agent, setAgent] = useState<NotificationLevel | null>(null);
  // Project mutes: focus host only.
  const own = useApp((s) => hostId === (s.hosts?.active ?? "local"));
  const projectId = info?.project?.id ?? null;
  const groupId = projectId ?? INDEPENDENT_PROJECT;
  const muteSupported = useProjectMuteSupported() && own;
  const muted = useProjectMuted(groupId);
  useEffect(() => {
    let live = true;
    setAgent(null);
    if (threadId)
      hostApi(hostId)
        .notificationLevel(threadId)
        .then(
          (l) => live && setAgent(l),
          () => live && setAgent(null),
        );
    return () => {
      live = false;
    };
  }, [threadId, hostId]);
  const state: NotifyState = { agent: threadId ? agent : null, projectMuted: muteSupported ? muted : null, groupName: projectId ? (info?.project?.name ?? projectId) : null };
  const menu = (): MenuEntry[] =>
    notifyMenu(state, t, {
      setAgent: (level) => threadId && void hostApi(hostId).setNotificationLevel(threadId, level).then(setAgent, () => {}),
      toggleProject: () => toggleProjectMuted(groupId),
      check: <Icon name="checked" />,
      muteIcon: <Icon name="muted" />,
      unmuteIcon: <Icon name="notification" />,
    });
  return { state, menu, hidden: notifyHidden(state) };
}

/**
 * Online / offline; the click starts / stops the runtime. owner 2026-12-05: 停止 of a working agent is click-twice
 * (lib/armedConfirm, the item's `armed`); an idle one stops at once and offers 撤销 (lib/menus runtimeItem).
 */
function OnlineState({ session, hostId, info, compact = false }: { session: SessionResource; hostId: string; info: ConvHeaderInfo; compact?: boolean }) {
  const { t } = useI18n();
  const { runtimeButton } = useUiPrefs();
  const ref = useRef<HTMLButtonElement>(null);
  const [armed, setArmed] = useArmed(`${hostId}:${session.cutexSessionId}:${session.runtime.status}`);
  const starting = useRuntimeStartSince(hostId, session.cutexSessionId) !== null;
  const online = session.runtime.status === "online";
  const label = t(online ? "convHeader.online" : "convHeader.offline");
  const dot = <StatusDot tone={online ? "ok" : "off"} />;
  const row = useApp((s) => sidebarOf(s, hostId)?.hostRows[session.cutexSessionId]);
  const offered = runtimeButton === "all" || (runtimeButton === "independent" && !info.project?.id && !isQuickChat(session, row));
  const item = offered ? runtimeItem(session, t, hostId) : null;
  // Design 040 step 7: online / offline is the avatar's (green dot / grey); only the start / stop button is here.
  if (!item) return null;
  const tip = starting && !online ? t("menu.starting") : t(online ? "titlebar.runtimeOnline" : "titlebar.runtimeOffline");
  const click = () => {
    // Armed only while busy (runtimeItem gives `armed` to a working agent's 停止 alone).
    if (item.armed && !armed) return setArmed(true);
    setArmed(false);
    void runAction(item);
  };
  return (
    <>
      <button
        ref={ref}
        data-side-nodrag
        data-conv-item="online"
        data-online-compact={compact || undefined}
        onClick={click}
        data-tip={armed ? undefined : tip}
        aria-label={armed && item.armed ? item.armed : tip}
        disabled={item.disabled}
        // Online and idle: shows on hover / focus of the header (the avatar's dot says 在线); offline, starting or armed: always.
        className={`flex h-6 shrink-0 items-center gap-1 rounded-ctl ${compact ? "px-0.5" : "px-1.5"} text-meta ${armed ? `${ARMED_COUNTDOWN} press-solid bg-danger-solid text-white` : `press text-subtle hover:bg-hover ${online ? `hover:text-danger ${starting ? "" : HOVER_ONLY}` : "hover:text-accent"}`}`}
      >
        {starting && !online ? <Icon name="loading" size="xs" className="animate-spin text-accent" /> : dot}
        {!compact && label}
      </button>
      {armed && item.armed && <ArmedHint anchor={ref} text={item.armed} />}
    </>
  );
}

/** The project chip (badge + name, a link to the project page) and its star. */
function ProjectChip({ project, hostId }: { project: NonNullable<ConvHeaderInfo["project"]>; hostId: string }) {
  const { t } = useI18n();
  const prefs = useUiPrefs();
  const projectIcons = useProjectIcons();
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  const projectId = project.id;
  const groupId = projectId ?? INDEPENDENT_PROJECT;
  const name = project.name ?? t("titlebar.independent");
  const presentation = projectId ? sidebar?.projects?.projects.find((p) => p.project_id === projectId)?.presentation : undefined;
  const starred = hostListKeys("starredProjects", [hostId]).includes(hostKey(hostId, groupId));
  return (
    <span data-conv-item="project" className="flex min-w-0 max-w-full shrink-0 items-center gap-0.5 text-meta text-muted">
      {projectId ? (
        // Design 040 step 7: plain secondary text (no outlined chip); the project's badge stays as a small tile.
        <button
          data-side-nodrag
          onClick={() => appServices.ui.openPage("projects.page", { project: projectId, ...hostPageParam(hostId) })}
          data-tip={t("titlebar.openProject", { name })}
          className="press -mx-0.5 flex min-w-0 items-center gap-1 rounded-chip px-0.5 hover:bg-hover hover:text-foreground"
        >
          {presentation && <ProjectBadge icon={projectIcon(projectIcons, hostId, projectId)} badge={presentation.badge_label || name.slice(0, 1)} color={presentation.color} fit />}
          <span className="truncate">
            <ScriptText text={name} />
          </span>
        </button>
      ) : (
        // Independent agents: a quiet badge, not a link (no project page).
        <Tag data-tip={t("titlebar.independentTip")} className="mx-0.5">
          {name}
        </Tag>
      )}
      <button
        data-side-nodrag
        data-conv-item="star"
        onClick={() => toggleStarred(groupId, hostId)}
        data-tip={t(projectId ? (starred ? "titlebar.unstar" : "titlebar.star") : starred ? "titlebar.unstarIndependent" : "titlebar.starIndependent")} aria-label={t(projectId ? (starred ? "titlebar.unstar" : "titlebar.star") : starred ? "titlebar.unstarIndependent" : "titlebar.starIndependent")}
        aria-pressed={starred}
        // Unstarred: takes no room until the header is hovered / focused (like the branch's +/−), so line 2 has no gap.
        className={`press-icon ml-1 shrink-0 rounded-chip p-0.5 hover:bg-hover ${starred ? "text-warn" : "hidden text-subtle hover:text-foreground group-hover/phead:inline-flex group-focus-within/phead:inline-flex"}`}
      >
        <Icon name="star" size="xs" className={starred ? "fill-warn" : ""} />
      </button>
    </span>
  );
}

/** The 「·」 between line 2's parts. */
const Sep = () => (
  <span aria-hidden className="shrink-0 text-subtle/70">
    ·
  </span>
);

/**
 * A 个人助理's agent (owner 2026-11-28): its own coordination project and its workspace folder
 * (…\personal-assistant-workspaces\pa-…) say nothing to the owner, so line 2 has the role chip instead (the 术语's
 * sidebar word), opening the assistant's page; the folder stays in its tooltip.
 */
function AssistantChip({ pa, hostId, cwd }: { pa: PaAgentEntry; hostId: string; cwd: string }) {
  const { t, locale } = useI18n();
  const role = resolveSidebarRoleLabel(useTermOverrides(), locale, "assistant") || t("sidebar.assistant");
  const decide = usePa((s) => (s.byHost[hostId]?.requests[pa.assistantId] ?? []).filter((r) => r.state === "awaitingOwner").length);
  const avatar = useAgentAvatar(pa.sessionId);
  // The assistant as a profile title (owner 2026-11-29): its avatar and name; a click goes to its conversation (from a
  // side column or a desk window too). 「今日」 is the second button: it shows the 今日 Shelf (the module's pane kind,
  // through the panes service; a count of what waits); right-click offers the full page.
  const tip = [`${role} · ${pa.name}`, t("personal-assistants.open"), cwd].filter(Boolean).join("\n");
  // Beside its own conversation this is the 「{{agent}}」 page (owner 2026-12-17; lib/paOpen → the module decides).
  // It names this assistant: the surface shows it, not an earlier pick (Astra review of 1c05ebf31 §1).
  const openToday = () => openPaSurface("shelf", { host: hostId, id: pa.assistantId });
  const menu = (el: HTMLElement) => openMenuFrom(el, [
    openInZoneEntry(openToday),
    { label: t("personal-assistants.todayView.title"), onSelect: openToday },
    { label: t("personal-assistants.shelf.openPage"), onSelect: () => openPaSurface("main", { host: hostId, id: pa.assistantId }) },
  ]);
  return (
    <span key="assistant" className="inline-flex min-w-0 shrink-0 items-center gap-1" data-conv-item="assistant">
      {/* Always openable: the header finds the assistant by this very session (paAgentOf), so it has one (review P1-14 r1 P3). */}
      <button type="button" data-side-nodrag data-pa-header-assistant={pa.assistantId} onClick={() => pa.sessionId && void openHostAgent(hostId, pa.sessionId)} data-tip={tip}
        className="press inline-flex min-w-0 items-center gap-1 rounded-chip px-0.5 text-meta text-muted hover:bg-hover hover:text-foreground">
        <Avatar name={pa.name} avatar={avatar} seed={pa.sessionId ?? pa.assistantId} size={16} />
        <span className="truncate">{pa.name}</span>
      </button>
      <button type="button" data-side-nodrag data-pa-header-today="" onClick={openToday} onContextMenu={(e) => (e.preventDefault(), menu(e.currentTarget))}
        data-tip={t("personal-assistants.shelf.headerHint")}
        className="press inline-flex shrink-0 items-center gap-1 rounded-chip border border-border px-1.5 text-meta text-muted hover:bg-hover hover:text-foreground">
        <Icon name="today" size="xs" />
        {t("personal-assistants.todayView.title")}
        {decide > 0 && <CountBadge count={decide} tone="attention" />}
      </button>
    </span>
  );
}

/**
 * Line 2 (design 040 step 7): one line of secondary text joined by 「·」 — project (+ star) · host · cwd (keeps its
 * tail) · branch (+/− on hover).
 */
function LocationLine({ hostId, sessionId, runtime, name, cwd, note, project, services }: { hostId: string; sessionId: string; runtime: ReactNode; name: string; cwd: string; note: string | null; project: ReactNode; services?: ReactNode }) {
  const { t, locale } = useI18n();
  const hosts = useHostScope();
  const host = hosts.host(hostId);
  const git = usePaneGit(hostId, sessionId);
  const d = git?.isRepo ? diffTotals(git) : null;
  const branchTip = gitChipTip(d, t, locale);
  // A cutex-managed worktree (managed-worktrees-create-v1): cutex's `cutex/…` branch in the agent's Git status; before
  // that status is read, this window's record of the worktree it asked for. The session resource does not carry the
  // base yet (cutex phase 1): the record gives it, else 「未记录」.
  const worktree = useMemo(() => worktreeRecord(hostId, sessionId), [hostId, sessionId]);
  // managed-worktrees-ownership-v1: cutex's own record of the checkout this agent is bound to (real base, any branch);
  // older hosts keep the phase-1 guess above.
  const ownershipOn = useApp((s) => featuresOf(s, hostId).has(MANAGED_WORKTREES_OWNERSHIP_FEATURE));
  const ownedFilter = useMemo(() => (ownershipOn ? { cutexSessionId: sessionId } : null), [ownershipOn, sessionId]);
  const owned = useWorktreeRows(hostId, ownedFilter);
  const ownedRow = owned.state === "ready" || owned.state === "offline" ? (owned.rows[0] ?? null) : null;
  const inWorktree = ownershipOn ? !!ownedRow : git?.isRepo ? isManagedWorktreeBranch(git.branch) : !!worktree;
  const parts: ReactNode[] = [];
  if (project) parts.push(project);
  if (host)
    parts.push(
      <span key="host" data-conv-item="host" className="flex max-w-32 shrink-0 items-center gap-1" data-tip={t("titlebar.hostTip", { host: host.label })}>
        <HostDot color={host.color} status={host.indicator.status} size={6} />
        <span className="truncate">{host.label}</span>
      </span>,
    );
  // The agent's runtime (owner 2026-12-05): its logo after the host, before the path.
  parts.push(<Fragment key="runtime">{runtime}</Fragment>);
  if (cwd)
    parts.push(
      // Long paths keep their tail (rtl ellipsis), like the sidebar's project directory.
      <span key="cwd" data-conv-item="cwd" className="min-w-0 shrink-[10] truncate" style={{ direction: "rtl", textAlign: "left" }} data-tip={note ? `${cwd}\n${note}` : cwd}>
        <bdi>{shortenHome(cwd)}</bdi>
      </span>,
    );
  if (inWorktree) {
    const tip = ownedRow
      ? t("worktree.session.tipOwned", { ownership: ownershipWords(t, ownedRow.ownership), availability: availabilityWords(t, ownedRow.availability), path: ownedRow.path, branch: ownedRow.branch ?? "—", base: ownedRow.baseSha ?? t("worktree.row.noBase"), head: ownedRow.headSha ? shortObjectId(ownedRow.headSha) : "—", uncommitted: ownedRow.uncommittedCount ?? "—" })
      : t("worktree.session.tip", { path: cwd || "—", branch: (git?.isRepo ? git.branch : worktree?.branch) ?? "—", base: worktree?.baseSha ?? t("worktree.session.baseUnknown") });
    parts.push(
      <span key="worktree" data-conv-item="worktree" className="flex shrink-0 items-center gap-1" data-tip={tip} aria-label={tip} role="img">
        <Icon name="worktree" size="xs" className="shrink-0" />
        <span className="truncate">{t(ownedRow?.ownership === "external" ? "worktree.session.labelExternal" : "worktree.session.label")}</span>
      </span>,
    );
  }
  if (git?.isRepo)
    parts.push(
      <button key="branch" data-side-nodrag data-conv-item="branch" onClick={() => void openChanges()} data-tip={branchTip} className="press -mx-0.5 flex min-w-0 shrink-[8] items-center gap-1.5 rounded-chip px-0.5 hover:bg-hover hover:text-foreground">
        {/* The branch keeps up to 6rem before the counts give way (the untracked words cut first). */}
        <span className="flex min-w-0 max-w-24 shrink-0 items-center gap-0.5">
          <Icon name="branch" size="xs" />
          <span className="truncate">{git.branch ?? "HEAD"}</span>
        </span>
        {d?.files ? (
          <GitChipCounts totals={d} className="hidden group-hover/phead:flex group-focus-within/phead:flex" />
        ) : null}
      </button>,
    );
  return (
    <div data-conv-line="2" className="flex h-4 min-w-0 items-center gap-1.5 px-0.5 text-meta text-subtle">
      <div data-conv-location="" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <Sep />}
          {p}
        </Fragment>
      ))}
      </div>
      {/* 花费 (today / 7 days at API prices): beside the services, nothing when there is none. */}
      <AgentSpendChip hostId={hostId} sessionId={sessionId} name={name} />
      {services && <span data-conv-services="" className="flex shrink-0 items-center">{services}</span>}
    </div>
  );
}

/**
 * Observes the agent's status and services once, then places them in the shared two-line layout.
 * Folded items retain their existing actions in the pane's overflow menu.
 */
type HeaderActions = { status: ReactNode; services: ReactNode; rows: FoldedRow[] };
function AgentActions({ paneId, session, hostId, info, folded, compactServices, render }: { paneId: string; session: SessionResource | null; hostId: string; info: ConvHeaderInfo | null; folded: readonly ConvHeaderFold[]; compactServices: boolean; render(parts: HeaderActions): ReactNode }) {
  const { t } = useI18n();
  const notify = useNotify(session, hostId, info);
  const svc = useAgentServiceList(paneId, hostId, session?.cutexSessionId ?? "");
  const look = notifyLook(notify.state);
  const BellIcon = look === "off" ? ICONS.muted : look === "important" ? ICONS.notificationUrgent : ICONS.notification;
  const bellTip = notifyTooltip(notify.state, t);
  const projectName = info?.project ? (info?.project.name ?? t("titlebar.independent")) : "";
  useUiPrefs(); // the star follows the prefs
  const starred = info?.project ? hostListKeys("starredProjects", [hostId]).includes(hostKey(hostId, info?.project.id ?? INDEPENDENT_PROJECT)) : false;
  // The ⋯ menu: one row per folded item that has something to show, in fold order.
  const rows: FoldedRow[] = [];
  for (const item of folded) {
    if (item === "network" && svc.mine.length) rows.push({ item, label: t("convHeader.item.network", { n: svc.mine.length }), entries: svc.menu() });
    if (session && item === "mute" && !notify.hidden) rows.push({ item, label: t("convHeader.item.mute"), entries: notify.menu() });
    if (item === "project" && info?.project) {
      const projectId = info?.project.id;
      const groupId = projectId ?? INDEPENDENT_PROJECT;
      rows.push({
        item,
        label: t("convHeader.item.project", { name: projectName }),
        entries: [
          projectId && { label: t("titlebar.openProject", { name: projectName }), icon: <EntityIcon entity={{ kind: "project", id: projectId, hostId }} />, onSelect: () => appServices.ui.openPage("projects.page", { project: projectId, ...hostPageParam(hostId) }) },
          {
            label: t(projectId ? (starred ? "titlebar.unstar" : "titlebar.star") : starred ? "titlebar.unstarIndependent" : "titlebar.starIndependent"),
            icon: <Icon name="star" className={starred ? "fill-warn text-warn" : ""} />,
            onSelect: () => toggleStarred(groupId, hostId),
          },
        ],
      });
    }
  }
  return render({ rows, status: (
    <>
      {session && info && <LedgerOnlineState session={session} hostId={hostId} info={info} compact={folded.includes("network")} />}
      {session && !folded.includes("mute") && !notify.hidden && (
        <button
          data-side-nodrag
          data-conv-item="mute"
          onClick={(e) => openMenuFrom(e.currentTarget, notify.menu())}
          data-tip={bellTip}
          aria-label={bellTip}
          aria-haspopup="menu"
          className={`${ctrlBtn(look === "important" ? "text-warn" : "text-muted")} self-center ${look === "on" ? HOVER_ONLY : ""}`}
        >
          <Icon icon={BellIcon} />
        </button>
      )}
    </>
  ), services: session && !folded.includes("network") && svc.mine.length > 0 ? <AgentServicesView paneId={paneId} hostId={hostId} sessionId={session?.cutexSessionId ?? ""} agentName={session.displayName} compact={compactServices} services={svc} /> : null });
}

/** A folded header item for the ⋯ menu. */
type FoldedRow = { item: ConvHeaderFold; label: string; entries: MenuEntry[] };

/** One square button of line 1's right side (the bell, the pane's controls): the 24 px ghost icon button (design 040 §2). */
const CTRL_BASE = `relative inline-flex size-6 shrink-0 items-center justify-center rounded-ctl transition-colors hover:bg-hover hover:text-foreground ${PRESS_ICON} focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-40 disabled:hover:bg-transparent`;
/** `tone`: the text colour (one class, so it never fights the default). */
const ctrlBtn = (tone = "text-muted") => `${CTRL_BASE} ${tone}`;
const CTRL_BTN = ctrlBtn();

/** This conversation's Shelf as the header's Shelf button sees it (the live one, or another workspace's rail pages). */
function useConvShelfState(focused: boolean, hostId: string, sessionId: string): ConvShelfState {
  const layout = useSide((s) => s.layout);
  const ctx = useSideView();
  const pages = useConvRailPages(hostId, focused ? null : sessionId);
  // The other workspace's Shelf is live too (§24.13): its own state, expanded or folded, as it shows.
  const peer = usePeerSource(focused ? null : convKey(hostId, sessionId));
  const peerCtx = usePeerViewContext(ctx, peer);
  if (focused) return liveShelfState(layout, ctx);
  return peer && peerCtx ? liveShelfState(peer.layout, peerCtx) : otherShelfState(pages.length);
}

/** 关闭 (lib/workspaceEffects closeEffect); a pane whose binding is not known yet still closes as before. */
const closeOf = (paneId: string): Effect => {
  const e = closeEffect(paneId);
  return e.foretell ? e : { foretell: null, run: () => closePaneWithHint(paneId) };
};

/**
 * A control whose hover / keyboard focus foretells what its click does (docs/design/008): both from the SAME
 * effect (lib/workspaceEffects), computed when shown and again on the click.
 */
function EffectButton({ effect, children, extra = "", ...rest }: { effect: () => Effect; children: ReactNode; extra?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "children">) {
  const fh = useForetell(() => effect().foretell);
  return (
    <button data-side-nodrag {...rest} {...fh} onClick={() => effect().run()} className={`${CTRL_BTN} ${extra}`}>
      {children}
    </button>
  );
}

/**
 * 「‹ / ›」 收成窄条; right-click = a small menu at the pointer (window audit 2026-10-23: no immediate action) — 只看 Shelf
 * (002 补充 10-22: the conversation folds, its Shelf stays and takes the width), 只看会话 (the Shelf folds to its rail),
 * 恢复 (the other conversation, folded to a strip, comes back); long-press = 只看 Shelf. Each row from its own effect.
 */
function StripButton({ paneId, leftSide, title, hostId, sessionId, shelf, othersStripped }: { paneId: string; leftSide: boolean; title: string; hostId: string; sessionId: string; shelf: ConvShelfState; othersStripped: boolean }) {
  const { t } = useI18n();
  const fh = useForetell(() => stripEffect(paneId).foretell);
  const only = () => shelfOnlyEffect(paneId);
  const hold = useLongPress(() => only().run());
  const menu = (x: number, y: number) => {
    const eff = only();
    const exclusive = exclusiveForetell(paneId, true);
    openMenuAt(x, y, [
      { label: t("shelfOnly.action"), icon: <Icon name="showRightPanel" />, title: t(eff.foretell ? "shelfOnly.hint" : "shelfOnly.noShelf"), disabled: !eff.foretell, foretell: () => eff.foretell, onSelect: () => eff.run() },
      { label: t("shelfOnly.convOnly"), icon: <Icon name="openSide" />, title: t(shelf === "expanded" ? "shelfOnly.convOnlyHint" : "shelfOnly.noShelf"), disabled: shelf !== "expanded", onSelect: () => toggleConvShelf(paneId, hostId, sessionId) },
      { label: t("shelfOnly.restore"), icon: <Icon name="shelfOnly" />, title: t(othersStripped ? "shelfOnly.restoreHint" : "shelfOnly.nothingFolded"), disabled: !othersStripped, foretell: () => (othersStripped ? exclusive : null), onSelect: () => toggleExclusive({ area: "work", id: paneId }) },
    ]);
  };
  return (
    <button
      data-side-nodrag
      data-pane-strip={leftSide ? "left" : "right"}
      data-tip={title}
      aria-label={title}
      {...withHandlers(hold, fh)}
      onClick={() => stripEffect(paneId).run()}
      onContextMenu={(e) => {
        e.preventDefault();
        menu(e.clientX, e.clientY);
      }}
      className={CTRL_BTN}
    >
      {leftSide ? <Icon name="back" size="md" /> : <Icon name="collapsed" size="md" />}
    </button>
  );
}

/**
 * The pane's controls (owner 2026-10-21, right side variant A): one row on line 1 after the status items —
 * 「Shelf」 「放大」 「关闭」 「⋯」, evenly spaced and the same size (replaced the 2×2 block).
 */
function PaneControls({ paneId, hostId, sessionId, focused, maxed, rows, session }: { paneId: string; hostId: string; sessionId: string; focused: boolean; maxed: boolean; rows: FoldedRow[]; session: SessionResource | null }) {
  const { t } = useI18n();
  const deskId = useDeskId();
  // 收起一个会话 (docs/design/002): 「‹ / ›」 收成窄条 (two workspaces; the chevron points outward), 「—」 最小化
  // (any pane with an agent; the last one = into the tray, back to the desktop), 独占 in ⋯. They never fold into ⋯:
  // two workspaces are usually narrow enough to fold everything, and 「‹」 is 002's main entry (the name truncates).
  const layout = usePanes((s) => s.layout);
  const strips = useStrips((s) => s.strips);
  const panes = conversationPanes(layout);
  const stripOk = canStrip(layout, paneId, strips);
  // 独占 is on (two workspaces): the others are strips.
  const othersStripped = stripPanes(layout, strips).some((id) => id !== paneId);
  const leftSide = panes.indexOf(paneId) === 0;
  const last = panes.length < 2;
  const stripTip = t("strip.collapse");
  const minTip = t(last ? "strip.minimizeLast" : "strip.minimize");
  const maxFh = useForetell(() => full || maxed ? maximizeForetell(paneId, maxed) : null);
  const shelf = useConvShelfState(focused, hostId, sessionId);
  const shelfTip = t(shelf === "empty" ? "convHeader.shelfOpen" : shelf === "expanded" ? "convHeader.shelfHide" : "convHeader.shelfShow");
  // 放大 = 最大化 (rule 2, docs/design/003: every gap of the row; greyed when there is none); held = full screen; in
  // full screen / 独占 = back. 独占 (the former 放大, §24.16) is in ⋯.
  const full = usePanelFull((s) => s.target?.area === "work" && s.target.id === paneId);
  const grown = useGrow((s) => s.target?.kind === "conv" && s.target.paneId === paneId);
  const room = useGrow((s) => s.room.conv[paneId] ?? 0);
  // Portrait (lib/portrait): 最大化保持 is landscape's (the stack fills the window) — ⤢ is not offered there for it; as
  // the way back from a maximised / full-screen column it stays (最大化 there fills the stack: lib/paneActions).
  const portrait = usePortraitOn();
  const fill = useAppearance().fillMode && !portrait;
  const maxShown = !portrait || maxed || full;
  const noGap = !full && !maxed && !grown && room <= 0;
  const maxTip = full ? t("panel.exitFullscreen", { key: "Esc" }) : maxed ? t("panel.exclusiveOff") : noGap ? t("panel.maxNoGap") : grown ? t("pane.restoreMax", keyVar("paneMaximise")) : t("side.maximise");
  // The long-press and right-click gestures of these buttons (design 040 §2.1: how-to text is not in the tips).
  const howTo = [maxShown && !full && !maxed && !noGap ? t("panel.maxLongPress", { tip: t("pane.maximize", keyVar("paneMaximise")), ...keyVar("panelFullscreen") }) : null, stripOk ? `${stripTip}: ${t("shelfOnly.altHint")}` : null].filter(Boolean).join("\n");
  const hold = useLongPress(() => toggleFullscreenPanel({ area: "work", id: paneId }));
  const closeTip = t("convHeader.close");
  const moreTip = rows.length ? t("convHeader.overflow", { items: rows.map((r) => r.label).join(" · ") }) : t("convHeader.more");
  const pressShelf = (anchor: HTMLElement) => {
    if (shelf !== "empty") return toggleConvShelf(paneId, hostId, sessionId);
    // An empty Shelf: 「＋ 打开 Shelf」 = the launchers; the pick opens in this conversation's Shelf.
    openMenuFrom(anchor, shelfLauncherMenu(focused ? null : () => focusConversationPane(paneId)));
  };
  const more = (anchor: HTMLElement) => {
    const to = moveTarget(paneId);
    const entries: MenuEntry[] = [];
    // §24.16 全屏: only this column (sidebar → rail, tray hidden, window bar on hover); F11 / Ctrl+Shift+F; Esc back.
    entries.push({ label: t(full ? "panel.exitFullscreenShort" : "panel.fullscreen"), icon: full ? <Icon name="exitFullscreen" /> : <Icon name="fullscreen" />, hint: bindingLabel("panelFullscreen"), foretell: () => fullscreenForetell(paneId, full), onSelect: () => void toggleFullscreenPanel({ area: "work", id: paneId }) });
    // 独占 (the former 放大): two workspaces = the other folds to its strip (002, lib/paneActions toggleExclusive →
    // lib/convStrips); one = the whole row, the other panels drawn as their rails.
    entries.push({ label: t(maxed || othersStripped ? "panel.exclusiveOff" : "panel.exclusive"), icon: <Icon name="shelfOnly" />, title: t("panel.exclusiveHint"), foretell: () => exclusiveForetell(paneId, maxed), onSelect: () => toggleExclusive({ area: "work", id: paneId }) });
    // 只看 Shelf (002 补充): the menu row's preview and its action share one measured plan.
    const only = shelfOnlyEffect(paneId);
    entries.push({ label: t("shelfOnly.action"), icon: <Icon name="showRightPanel" />, title: t(only.foretell ? "shelfOnly.hint" : "shelfOnly.noShelf"), disabled: !only.foretell, foretell: () => only.foretell, onSelect: () => only.run() });
    entries.push("separator");
    // A column is replaced on purpose only (design 039): a drop on it, or this row.
    entries.push(replaceColumnEntry(paneId, hostId, t));
    if (to) entries.push({ label: t(to === "left" ? "convHeader.moveLeft" : "convHeader.moveRight"), icon: to === "left" ? <Icon name="moveLeft" /> : <Icon name="moveRight" />, foretell: () => moveForetell(paneId, to), onSelect: () => movePane(paneId, to) });
    // Multi-window (P1; only with the 多窗口 setting on, P6): this conversation in a desk window of its own (lib/deskActions).
    if (desksEnabled()) entries.push({ label: t("desk.moveToWindow"), icon: <Icon name="openWindow" />, title: t("desk.moveToWindowHint"), onSelect: () => void moveToDesk(paneId) });
    // In a desk (P3): this conversation back to the main window (the desk stays).
    if (deskId && sessionId) entries.push({ label: t("desk.backToMain"), icon: <Icon name="moveLeft" />, onSelect: () => moveToMain(hostId, sessionId) });
    if (rows.length) {
      // What a narrow column folded, under a note (prototype `#a-two-menu`).
      if (to) entries.push("separator");
      entries.push({ label: t("convHeader.foldedNote"), note: true, disabled: true, onSelect: () => {} });
      for (const r of rows) entries.push({ label: r.label, submenu: r.entries, onSelect: () => {} });
    }
    if (session) {
      if (entries.length) entries.push("separator");
      entries.push({ label: session.displayName, icon: <EntityIcon entity={{ kind: "agent", id: session.cutexSessionId, name: session.displayName }} />, submenu: agentMenu(session, t, hostId), onSelect: () => {} });
    }
    // Design 006 v1: the last row opens Settings → 会话 (its foretell outlines this conversation).
    if (entries.length) entries.push("separator");
    entries.push(panelSettingsItem("conversation", { panel: `[data-conv-pane="${CSS.escape(paneId)}"], [data-focus-region="main"]` }));
    entries.push("separator", panelGuideItem({ panel: "conversation", paneId, hostId, sessionId: session?.cutexSessionId ?? null }));
    openMenuFrom(anchor, entries);
  };
  return (
    <span data-pane-controls="row" className="flex h-6 shrink-0 items-center gap-0.5">
      {howTo && <InfoMark text={howTo} className="hover-info px-0.5" />}
      {/* Design 040 step 7: 放大 and 关闭 show on hover / keyboard focus of the header (放大 stays while it is on). */}
      {maxShown && <button data-side-nodrag data-pane-max="" data-pane-full={full ? "" : undefined} data-tip={full || maxed ? maxTip : t(fill ? "fillMode.off" : "fillMode.title")} aria-label={full || maxed ? maxTip : t(fill ? "fillMode.off" : "fillMode.title")} aria-pressed={maxed || full || grown || fill} data-pane-grown={grown ? "" : undefined} {...withHandlers(hold, maxFh)} onClick={() => (maxed ? toggleExclusive({ area: "work", id: paneId }) : full ? toggleFullscreenPanel({ area: "work", id: paneId }) : setAppearance({ fillMode: !fill }))} className={`${CTRL_BTN} ${maxed || full || grown || fill ? "" : noGap ? ON_DEMAND_DIM : ON_DEMAND}`}>
        <Icon name={maxed || full || grown || fill ? "restoreSize" : "maximize"} />
      </button>}
      {/* 关闭 (owner 2026-10-21, §24.13): the pane closes, the agent keeps running in cutex; its workspace is remembered. */}
      <EffectButton effect={() => closeOf(paneId)} data-pane-collapse="" data-pane-close-keep="" data-tip={closeTip} aria-label={closeTip} extra={ON_DEMAND}>
        <Icon name="close" />
      </EffectButton>
      <button
        data-side-nodrag
        data-pane-shelf={shelf}
        data-tip={shelfTip}
        aria-label={shelfTip}
        aria-pressed={shelf === "expanded"}
        aria-haspopup={shelf === "empty" ? "menu" : undefined}
        onClick={(e) => pressShelf(e.currentTarget)}
        className={ctrlBtn(shelf === "expanded" ? "text-foreground" : "text-muted")}
      >
        {/* The Shelf's own toggle icon (a panel; never a page's icon): close it / open it / 打开 Shelf ＋. */}
        {shelf === "expanded" ? <Icon name="hideRightPanel" /> : <Icon name="showRightPanel" />}
        {shelf === "empty" && (
          <span aria-hidden className="absolute right-0.5 bottom-0.5 flex size-2.5 items-center justify-center rounded-full bg-background text-accent">
            <ICONS.add size={8} strokeWidth={3} />
          </span>
        )}
      </button>
      {stripOk && (
        <StripButton paneId={paneId} leftSide={leftSide} title={stripTip} hostId={hostId} sessionId={sessionId} shelf={shelf} othersStripped={othersStripped} />
      )}
      <EffectButton effect={() => minimizeEffect(paneId)} data-pane-minimize="" data-tip={minTip} aria-label={minTip}>
        <Icon name="remove" />
      </EffectButton>
      <button data-side-nodrag data-pane-more="" data-conv-overflow={rows.length ? rows.map((r) => r.item).join(" ") : undefined} data-tip={moreTip} aria-label={moreTip} aria-haspopup="menu" onClick={(e) => more(e.currentTarget)} className={CTRL_BTN}>
        <Icon name="more" />
        {/* Something is folded into ⋯ (a narrow column). */}
        {rows.length > 0 && <StatusDot tone="accent" data-conv-folded-dot="" className="absolute top-0.5 right-0.5" />}
      </button>
    </span>
  );
}

export interface ConversationHeaderProps {
  paneId: string;
  hostId: string;
  sessionId: string | null;
  focused: boolean;
  /** × closes the column (not on the last conversation column). */
  closable: boolean;
  maxed: boolean;
  /** Next to other panes: ⤢ maximise is offered (alone, there is nothing to maximise over). */
  /** Several panes share the column (no longer drawn: the accent under the focused header was dropped 2026-11-01). */
  framed: boolean;
}

/**
 * The two-line header of one conversation column (alone or beside another pane). Memo: the row re-renders the
 * columns on every layout change (a window resize step, a Shelf's width); a header whose props did not change
 * keeps what it drew (perf re-run 2026-10-21 §7.3 N1 / N2). A page over the column has its own header
 * (components/PageHeader, 2026-10-21): no page breadcrumb here.
 */
export const ConversationHeader = memo(ConversationHeaderImpl);

function LedgerOnlineState(props: React.ComponentProps<typeof OnlineState>) {
  const enabled = useApp(s => usesInputLedger([...featuresOf(s, props.hostId)]));
  const delivery = useApp(s => enabled ? agentState(s.inputs, props.hostId, props.session.cutexSessionId)?.delivery ?? null : null);
  return enabled ? <SessionDeliveryStatus delivery={delivery} sessionId={props.session.cutexSessionId} hostId={props.hostId} /> : <OnlineState {...props} />;
}

function ConversationHeaderImpl({ paneId, hostId, sessionId, focused, closable, maxed }: ConversationHeaderProps) {
  const { t } = useI18n();
  const retry = useModelOverloadRetry(sessionId, hostId);
  const ledgerEnabled = useApp(s => usesInputLedger([...featuresOf(s, hostId)]));
  const ledgerDelivery = useApp(s => ledgerEnabled && sessionId ? agentState(s.inputs, hostId, sessionId)?.delivery ?? null : null);
  const { titleTwoLines, runtimeButton } = useUiPrefs();
  const info = useApp((s) => convHeaderInfoMemo(sidebarOf(s, hostId), sessionId));
  const hostRow = useApp((s) => (info?.session ? sidebarOf(s, hostId)?.hostRows[info.session.cutexSessionId] : undefined));
  // Only the connection word it shows (perf §9): the whole view changes on every streamed delta, and the header
  // with its actions and controls re-rendered each time.
  const connectionShown = useApp((s) => {
    const view = sessionId ? viewOf(s, hostId, sessionId) : undefined;
    return view && view.connection !== "live" && !view.loading && view.historySource !== "archived" ? view.connection : null;
  });
  const ref = useRef<HTMLDivElement>(null);
  const headerLayout = useHeaderLayout(ref);
  const folded = useMemo(() => !titleTwoLines && !headerLayout.folded.includes("network") ? ["network" as const, ...headerLayout.folded] : headerLayout.folded, [headerLayout.folded, titleTwoLines]);
  const session = info?.session;
  // OnlineState shows its ● 在线 / 离线 words (not with the input ledger, not folded to a dot, only with its button):
  // the pause tag beside it then says 已暂停, not 已暂停 · 离线 (Director 2026-12-26).
  const runtimeWords = !!session && !!info && !ledgerEnabled && !folded.includes("network")
    && (runtimeButton === "all" || (runtimeButton === "independent" && !info.project?.id && !isQuickChat(session, hostRow)))
    && !!runtimeItem(session, t, hostId);
  const name = session?.displayName ?? sessionId ?? t("conversation.empty");
  const agentEntries = () => session ? agentMenu(session, t, hostId) : [];
  const menu = (e: { currentTarget: HTMLElement }) => session && openMenuFrom(e.currentTarget, agentEntries());
  // The pane's controls after the agent's items (`rows`: what a narrow header folded, for its ⋯). A desk window's
  // columns have the same ones (multi-window P3; 放回主窗口 is in ⋯).
  const controls = (rows: FoldedRow[]) => (!sessionId ? null : <PaneControls paneId={paneId} hostId={hostId} sessionId={sessionId} focused={focused} maxed={maxed} rows={rows} session={session ?? null} />);
  // Design 040 step 7: the project leads line 2 (on line 1 when the header has one line); a narrow column folds it into ⋯.
  usePaAgentsVersion((s) => s.version);
  const pa = sessionId ? paAgentOf(hostId, sessionId) : undefined;
  const ownProject = !!pa && (!info?.project?.id || info.project.id === pa.coordinationProjectId);
  const project = pa && ownProject ? <AssistantChip key="assistant" pa={pa} hostId={hostId} cwd={info?.cwd ?? ""} />
    : info?.project && !folded.includes("project") ? <ProjectChip key="project" project={info.project} hostId={hostId} /> : null;
  const twoLines = !!session && titleTwoLines;
  // Online / offline / running are the avatar's (design 040 §3.1): green dot, grey, the ring.
  const runtime = session?.runtime;
  const presence: AvatarPresence | null = runtime?.status === "online" ? "online" : runtime?.status === "offline" ? "offline" : null;
  const problem = connectionProblem(session);
  const avatarStatus = problem ? { presence: problem === "unconfirmed" ? null : "offline" as const, running: false } : ledgerEnabled ? { presence: ledgerDelivery?.state === "offline" || ledgerDelivery?.state === "disconnected" ? "offline" as const : ledgerDelivery?.runtimeConnected ? "online" as const : null, running: workShownRunning(session, ledgerDelivery?.state === "turn") } : runtime ? { presence, running: presence === "online" && sessionBusy(session) } : null;
  const renderHeader = ({ status = null, services = null, rows = [] }: Partial<HeaderActions> = {}) => (
    <div
      ref={ref}
      data-pane-header=""
      data-conv-header={paneId}
      {...(sessionId ? sideDragHandle(() => ({ type: "conversation", paneId })) : {})}
      onDoubleClick={(e) => {
        if (isElement(e.target) && e.target.closest("button")) return;
        if (sessionId) toggleMaximize({ area: "work", id: paneId });
      }}
      // Right-click on the header's own space: 「替换这一栏…」 (design 039); its buttons keep their own menus.
      onContextMenu={(e) => {
        if (!sessionId || (isElement(e.target) && e.target.closest("button, a, input, textarea, [data-side-nodrag]"))) return;
        e.preventDefault();
        openMenuAt(e.clientX, e.clientY, [replaceColumnEntry(paneId, hostId, t), ...panelGuideTail({ panel: "conversation", paneId, hostId, sessionId })]);
      }}
      className={`group/phead flex shrink-0 items-center gap-2.5 border-b py-2 pr-2 pl-3 select-none ${sessionId ? "cursor-grab active:cursor-grabbing" : ""} border-border ${focused ? "text-foreground" : "text-muted"}`}
    >
      {session && (
        // 会话头 (design 040 §3.1): 40 px, the biggest avatar in the conversation, with two lines; 28 px with one line so the
        // header stays compact (owner 2026-10-23, 「会话顶栏显示两行」 off).
        <button data-side-nodrag data-conv-avatar="" onClick={menu} onContextMenu={contextMenu(agentEntries)} className="press-avatar shrink-0 rounded-full" data-tip={t("menu.more")} aria-label={t("menu.more")}>
          <Avatar name={session.displayName} avatar={session.avatar} seed={session.cutexSessionId} size={twoLines ? 40 : 28} status={avatarStatus} />
        </button>
      )}
      {/* An agent its host's sidebar does not list yet (just created; the store re-reads it, see load): the same slot with
          its seed's default face until the session arrives, so the header never shows no avatar. */}
      {!session && sessionId && (
        <span data-conv-avatar="pending" className="shrink-0 rounded-full">
          <Avatar name={name} seed={sessionId} size={28} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <div data-conv-line="1" className="flex h-6 min-w-0 items-center gap-1.5">
          {/* One baseline for the words (name, role, 空闲 …; owner 2026-12-03); icon-only items centre on the line. */}
          <span data-conv-left="" className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
          {session ? (
            <button
              data-side-nodrag
              data-conv-item="name"
              onClick={menu}
              onContextMenu={contextMenu(agentEntries)}
              className="press -ml-0.5 flex min-w-0 shrink items-baseline gap-1 rounded-ctl px-0.5 hover:bg-hover"
              data-tip={realNameTip(session) ? `${session.displayName}\n${t("info.realNameTip", { name: realAgentName(session) })}` : session.displayName}
            >
              <span className="truncate text-title">
                <ScriptText text={session.displayName} />
              </span>
              {realNameTip(session) && !folded.includes("network") && <span className="max-w-48 shrink truncate text-meta text-subtle">{realAgentName(session)}</span>}
              {!folded.includes("network") && <Icon name="expand" className="shrink-0 self-center text-subtle" />}
            </button>
          ) : (
            <span className="min-w-0 truncate text-ui">
              <ScriptText text={name} />
            </span>
          )}
          {info?.director && (
            <Tag data-conv-item="role">{t("sidebar.director")}</Tag>
          )}
          {/* 职责 (cutex project-member-scope-v1, owner 2026-12-05): quiet, shrinks first, full text on hover. */}
          {session && <HeaderMemberScope hostId={hostId} projectId={info?.project?.id} sessionId={session.cutexSessionId} name={session.displayName} />}
          {/* ● 离线 sits beside it (LedgerOnlineState): the tag then says 已暂停, not 已暂停 · 离线. */}
          {session && <AgentPauseTag hostId={hostId} sessionId={session.cutexSessionId} runtimeShown={runtimeWords} />}
          {session && <ProjectPauseTag hostId={hostId} sessionId={session.cutexSessionId} />}
          {/* The runtime mark (owner 2026-12-05) sits on line 2 after the host; with one line, here. */}
          {session && !twoLines && <RuntimeMark session={session} />}
          {session && <HeaderSpeed hostId={hostId} session={session} />}
          {status}
          {retry && <span className="shrink-0 text-meta text-muted" role="status" data-testid="header-auto-retry-wait">{formatAutoRetryWait(t, retry)}</span>}
          {!twoLines && project}
          {connectionShown && <span className="shrink-0 text-meta text-warn">{connectionShown}</span>}
          </span>
          {/* Only pane controls remain on the right; agent controls are beside the role. */}
          <span data-conv-right="" className="flex h-6 shrink-0 items-center gap-0.5">
            {controls(rows)}
          </span>
        </div>
        {session && twoLines && <LocationLine hostId={hostId} sessionId={session.cutexSessionId} runtime={<RuntimeMark session={session} />} name={name} cwd={pa ? "" : info!.cwd} note={session.note ?? null} project={project} services={services} />}
      </div>
    </div>
  );
  return (
    <>
      <AgentActions paneId={paneId} session={session ?? null} hostId={hostId} info={info} folded={folded} compactServices={headerLayout.compactServices} render={renderHeader} />
      {/* Turn-error surface (cutex turn-error-surface): the last turn failed — what, 查看, 重新登录 when it repeats. */}
      {session && <TurnErrorBanner session={session} hostId={hostId} />}
    </>
  );
}

// convHeaderInfo builds a new object per call; a store selector must return the same one while its inputs
// are the same (else every store change re-renders the header, and React warns about an unstable snapshot).
let lastInfo: { sidebar: unknown; sessionId: string | null; info: ConvHeaderInfo | null }[] = [];
function convHeaderInfoMemo(sidebar: Parameters<typeof convHeaderInfo>[0], sessionId: string | null): ConvHeaderInfo | null {
  const hit = lastInfo.find((e) => e.sidebar === sidebar && e.sessionId === sessionId);
  if (hit) return hit.info;
  const info = convHeaderInfo(sidebar, sessionId);
  lastInfo = [{ sidebar, sessionId, info }, ...lastInfo].slice(0, 8);
  return info;
}

/** ⚡ / ⚡⚡ beside the runtime tag while the agent runs at Fast / Ultrafast (owner 2026-12-02). */
function HeaderSpeed({ hostId, session }: { hostId: string; session: import("@cutex-desktop/protocol").SessionResource }) {
  return <span data-conv-item="speed" className="flex shrink-0 self-center"><SpeedMark speed={useAgentSpeed(hostId, session)} size={12} /></span>;
}
