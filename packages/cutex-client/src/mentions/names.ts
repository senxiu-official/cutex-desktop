// 显示名: cutex's `displayNameOverride` (set by `cutex/session/metadata/update` `displayName`, capability
// `session-metadata`) is a display-only alias. `displayName` already resolves alias > real name, so lists
// and labels show it; the real name (formal agent name = 自己的名字, else the thread name / id) is what the
// agent bus, delegations, mentions and the CLI use, and search matches both. The session ID is the identity.
import type { HostSessionRow, SessionResource } from "@cutex-desktop/protocol";

type Named = Pick<SessionResource, "cutexSessionId" | "displayName"> & Partial<Pick<SessionResource, "formalAgentName" | "displayNameOverride" | "threadName">>;

/** The agent's real name (what it is addressed by), whatever alias it shows. */
export function realAgentName(session: Named): string {
  if (!session.displayNameOverride) return session.displayName;
  return session.formalAgentName || session.threadName || session.cutexSessionId;
}

/** A quick chat (no formal agent name; registered local-only, or a plain `Session` row of an unregistered one). */
export function isQuickChat(session: Pick<SessionResource, "formalAgentName" | "registrationClass">, host?: Pick<HostSessionRow, "kind">): boolean {
  if (session.formalAgentName) return false;
  if (session.registrationClass === "local_only") return true;
  return session.registrationClass == null && host?.kind === "Session";
}

/** Plain name order where the caller has no locale / name-order preference (the desktop passes its own). */
export const plainNameCompare = (a: string, b: string): number => a.localeCompare(b);

/**
 * Exact name matches first (owner 2026-12-11: `@Amiya` listed Amiya-model-review before the agent named Amiya): a stable
 * reorder of `rows` putting those whose name equals `query` (case-insensitive, trimmed) first. Empty query: unchanged.
 */
export function exactMatchFirst<T>(rows: readonly T[], query: string, names: (row: T) => readonly (string | null | undefined)[]): T[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [...rows];
  const exact = (row: T) => names(row).some((n) => typeof n === "string" && n.trim().toLocaleLowerCase() === q);
  return [...rows.filter(exact), ...rows.filter((row) => !exact(row))];
}
