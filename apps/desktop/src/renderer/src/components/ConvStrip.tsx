// A conversation folded to its strip (收起一个会话, docs/design/002; lib/convStrips): two workspaces on screen,
// one column shows as a STRIP_W-wide card in place — the agent's avatar with its status (Avatar `status`: running
// ring for the owner's own run, the 需要你 / unread badge, as the sidebar rows: docs/ui/sidebar-status.md) and its name written vertically. A click (or keyboard focus: 聚焦窄条 = 展开它) expands it with
// its Shelf as it was. Its signals come from the sidebar's sources (lib/scopedSidebarView, as the home dock).
// The conversation itself stays mounted under it, hidden (components/PaneHost).
// `across` (portrait, lib/portrait P2): the other workspace's strip across the top of the stack — the avatar and the name in a
// row; a click (or keyboard focus) only moves the focus to it (nothing of lib/convStrips is written).
import { useMemo } from "react";
import { useI18n } from "../i18n";
import { showsRunningRing } from "../lib/agentAttention";
import { expandStrip } from "../lib/convStrips";
import { focusConversationPane } from "../lib/paneStore";
import { ownerUnreadCount, turnMarksOn, unreadCount, useTurnMarks } from "../lib/turnUnread";
import { useOwnerRunRing, useTurnOriginOn } from "../lib/ownerRunRing";
import { leaveShelfOnly, useIsShelfOnly } from "../lib/shelfOnly";
import { useScopedAttention, useScopedSidebar } from "../lib/scopedSidebarView";
import { rowKey } from "../lib/sidebar";
import { avatarBadge, rowUnreadBadge, unreadLabel } from "../lib/avatarStatus";
import { useConvSession } from "../lib/workspaceRowView";
import { StatusAvatar } from "./AgentStatus";
import { SidebarPauseTag } from "./SidebarPauseTag";
import { Avatar } from "./Avatar";
import "./strips.css";

export function ConvStrip({ paneId, hostId, sessionId, across = false }: { paneId: string; hostId: string; sessionId: string | null; across?: boolean }) {
  const { t } = useI18n();
  const session = useConvSession(hostId, sessionId);
  const scoped = useScopedSidebar();
  const attention = useScopedAttention(scoped.model, scoped.scope);
  const focus = scoped.scope.focus;
  const row = useMemo(() => attention.rows.find((r) => (r.hostId ?? focus) === hostId && r.session.cutexSessionId === sessionId), [attention.rows, focus, hostId, sessionId]);
  const signal = row ? attention.signals.get(rowKey(row)) : undefined;
  const needsYou = row ? attention.needs.get(rowKey(row)) : undefined;
  const needs = needsYou?.count ?? 0;
  const name = session?.displayName ?? row?.name ?? sessionId ?? "";
  // 方案一 (owner 2026-12-21): the ring only for a running turn the owner started (Settings → 侧栏, on by default).
  const ownerRing = useOwnerRunRing(hostId, sessionId ?? "");
  const running = !!row && !!signal && showsRunningRing(signal, row.session);
  // 只看 Shelf (lib/shelfOnly): a click brings the conversation back and the Shelf to its width.
  const shelfOnly = useIsShelfOnly(paneId);
  const title = t(across ? "orientation.stripTitle" : shelfOnly ? "shelfOnly.stripTitle" : "strip.title", { name });
  // Folded = not looked at (owner 2026-10-22): turns that end meanwhile count as unread, shown here (blue).
  useTurnMarks();
  const mark = sessionId ? turnMarksOn(hostId)[sessionId] : undefined;
  const unread = unreadCount(mark);
  // Only the owner's own unseen turns are counted; someone else's are a plain dot (and every turn on a host that cannot tell).
  const ownerUnread = ownerUnreadCount(mark, useTurnOriginOn(hostId));
  // The corner badge (lib/avatarStatus): 需要你 first, then unread turns (blue: count or dot), then 出错.
  const badge = needs > 0 ? avatarBadge("needsYou", needsYou) : unread > 0 ? rowUnreadBadge(ownerUnread) : signal === "error" ? avatarBadge("error") : null;
  const state = [needs ? t("strip.needs", { n: needs }) : null, !needs && unread ? unreadLabel(t, unread, ownerUnread) : null, running ? t("strip.running") : null].filter(Boolean).join(" · ");
  return (
    <button type="button" data-side-nodrag data-conv-strip-button="" className={across ? "conv-strip conv-strip-across" : "conv-strip"} title={title} aria-label={state ? `${title} · ${state}` : title} onClick={() => (across ? focusConversationPane(paneId) : shelfOnly ? leaveShelfOnly(paneId) : expandStrip(paneId))}>
      <span className="conv-strip-avatar relative">
        {row && signal ? (
          <StatusAvatar hostId={hostId} name={row.name} initial={row.initial} color={row.color} avatar={row.session.avatar} seed={row.session.cutexSessionId} size={28} signal={signal} running={running && ownerRing} badge={badge} />
        ) : (
          <Avatar hostId={hostId} name={name} avatar={session?.avatar} seed={sessionId} size={28} status={{ badge }} />
        )}
        {row && <SidebarPauseTag hostId={hostId} session={row.session} corner />}
      </span>
      <span className="conv-strip-name">{name}</span>
    </button>
  );
}
