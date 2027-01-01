// The agent page's place per shown conversation (./AgentView): its tab and, under 进展, the section open as its own
// sub-page (「全部 ›」). Memory only, kept per `host\nsession` so a page beside another agent keeps its own; a session the
// page has not shown starts on 进展 with no sub-page.
import { create } from "zustand";

/**
 * The ordinary layout's tabs (owner 2026-12-22, 方案 1): 进展 (an overview) · 要处理 · 委托 · 规则 · 用量 · 信息 · 管理.
 * The ids are stable: other entries open a tab by id (the agent menu's 「编辑其他设置…」 opens `manage`).
 */
export const AGENT_PAGE_TABS = ["progress", "pins", "delegations", "rules", "usage", "info", "manage"] as const;
export type AgentPageTab = (typeof AGENT_PAGE_TABS)[number];
/** Ids an older caller may still pass: 权限 became part of 规则 (owner 2026-12-22). */
const TAB_ALIASES = new Map<string, AgentPageTab>([["permissions", "rules"]]);

/** A tab id or an old alias of one; anything else is 进展. */
export function agentPageTabOf(id: string): AgentPageTab {
  return (AGENT_PAGE_TABS as readonly string[]).includes(id) ? (id as AgentPageTab) : TAB_ALIASES.get(id) ?? "progress";
}

interface AgentPageState {
  tab: Readonly<Record<string, AgentPageTab>>;
  /** The status section (its item id) open as 进展's sub-page. */
  sub: Readonly<Record<string, string>>;
}

export const useAgentPageState = create<AgentPageState>(() => ({ tab: {}, sub: {} }));

/** Empty suffix means the latest finished turn. A reply carries its exact turn ID. */
export const FORK_SUB_PREFIX = "conversation.fork:";

export const agentPageKey = (hostId: string | null, sessionId: string | null): string => `${hostId ?? ""}\n${sessionId ?? ""}`;

export function setAgentPageTab(key: string, id: AgentPageTab | "permissions"): void {
  const tab = agentPageTabOf(id);
  useAgentPageState.setState((s) => (s.tab[key] === tab ? s : { tab: { ...s.tab, [key]: tab } }));
}

/** Opens a section as 进展's sub-page (null: back to 进展). */
export function setAgentPageSub(key: string, id: string | null): void {
  useAgentPageState.setState((s) => {
    if ((s.sub[key] ?? null) === id) return s;
    const sub = { ...s.sub };
    if (id) sub[key] = id;
    else delete sub[key];
    return { sub };
  });
}
