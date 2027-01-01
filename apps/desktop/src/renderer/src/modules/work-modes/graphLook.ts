// 构筑 › 图: how each member looks, from the app's own sources (as the sidebar and the folded strips show it) — its
// row (name, avatar, colour, whether it holds the Director seat), its status signal and 需要你, and whether it is
// paused (暂停智能体). A member whose host is not in the sidebar's scope has no row: its avatar is drawn without status.
import { useMemo } from "react";
import type { AgentRow } from "../../lib/sidebar";
import { rowKey } from "../../lib/sidebar";
import type { AgentSignal, NeedsYou } from "../../lib/agentAttention";
import { useScopedAttention, useScopedSidebar } from "../../lib/scopedSidebarView";
import { agentPauseSupported, shownAgentPause, useAgentPauses } from "../../lib/agentPause";
import { sidebarOf, useApp } from "../../store";

export interface MemberLook { row: AgentRow | null; signal: AgentSignal | null; needs: NeedsYou | null; paused: boolean; director: boolean }

export function useMemberLooks(hostId: string, ids: readonly string[]): Map<string, MemberLook> {
  const scoped = useScopedSidebar();
  const attention = useScopedAttention(scoped.model, scoped.scope);
  const focus = scoped.scope.focus;
  const kept = useAgentPauses((s) => s.byKey);
  // The ids paused now, as one string (re-renders only when it changes).
  const pausedKey = useApp((s) => {
    if (!agentPauseSupported(s, hostId)) return "";
    const active = sidebarOf(s, hostId)?.active ?? [];
    return ids.filter((id) => shownAgentPause(active.find((r) => r.cutexSessionId === id), kept[`${hostId}\n${id}`])).join("\n");
  });
  return useMemo(() => {
    const paused = new Set(pausedKey ? pausedKey.split("\n") : []);
    const out = new Map<string, MemberLook>();
    for (const id of ids) {
      const row = attention.rows.find((r) => (r.hostId ?? focus) === hostId && r.session.cutexSessionId === id) ?? null;
      out.set(id, {
        row,
        signal: row ? (attention.signals.get(rowKey(row)) ?? null) : null,
        needs: row ? (attention.needs.get(rowKey(row)) ?? null) : null,
        paused: paused.has(id),
        director: !!row?.isDirector,
      });
    }
    return out;
  }, [attention, focus, hostId, ids, pausedKey]);
}
