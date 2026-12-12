// A member named by the usage ledger (花费 / 统计 / 用量 / 谁在用; owner 2026-12-07): the rules live in cutex-client
// (spend.ts resolveSpendMember, shared with the phone): by session ID in the agent lists (lib/agentLink, also archived
// agents once read), then the ledger's own name, then a name-keyed ledger's key; an ID that names no agent we know is
// 未知成员 (the raw ID stays in the tooltip, R2). This file injects the desktop's agent index. Non-component file.
import { useCallback, useEffect } from "react";
import { isSessionKey, resolveSpendMember as resolveShared, type SpendMember as SharedSpendMember } from "@cutex-desktop/cutex-client/spend";
import { useApp } from "../store";
import { agentIndex } from "./agentLook";
import { resolveAgentRefCached, type AgentRefEntry } from "./agentLink";
import { archivedUnread } from "./useArchivedAgents";

export type SpendMember<E extends AgentRefEntry = AgentRefEntry> = SharedSpendMember<E>;

export { isSessionKey };

/** Resolves a ledger member against an agent index (pure). */
export function resolveSpendMember<E extends AgentRefEntry>(index: ReadonlyMap<string, E>, key: string, ledgerName?: string | null, hostId?: string | null): SpendMember<E> {
  return resolveShared<E>({
    byId: (id) => resolveAgentRefCached(index, { id }),
    byName: (name) => resolveAgentRefCached(index, { name, hostId }),
    names: (e) => [e.session.displayName, e.session.formalAgentName],
  }, key, ledgerName);
}

const NO_AGENTS: ReadonlyMap<string, AgentRefEntry> = new Map();

/** The resolver over the store's agent lists (re-renders when they change); `enabled` false: no members to name, no index. */
export function useSpendMemberResolver(enabled = true): (key: string, ledgerName?: string | null, hostId?: string | null) => SpendMember {
  const index = useApp((s) => (enabled ? agentIndex(s) : NO_AGENTS));
  return useCallback((key: string, ledgerName?: string | null, hostId?: string | null) => resolveSpendMember(index, key, ledgerName, hostId), [index]);
}

/** Reads archived agents while some shown member is a session ID not in the lists (it may be an archived one). */
export function useArchivedForMembers(keys: readonly string[], hostId?: string | null): void {
  const need = useApp((s) => archivedUnread(s) && keys.some((k) => isSessionKey(k) && !agentIndex(s).has(k)));
  useEffect(() => { if (need) void useApp.getState().ensureArchived(hostId ?? undefined); }, [need, hostId]);
}
