// Pure helpers of 主人变量's views: where a view looks from, how a value and its source read, the expiry choices and what
// puts a level back as it was (撤销).
import type { OwnerVariableContext, OwnerVariableDefinition, OwnerVariableRecord, OwnerVariableScope, OwnerVariableValue, OwnerVariableWrite, ResolvedOwnerVariable } from "@cutex-desktop/cutex-client/ownerVariables";
import type { MessageKey } from "../../i18n";
import type { SidebarSnapshot } from "../../../../shared/ipc";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** An agent's view: its current project on the host (cutex binds an agent's own value to it). */
export function agentContext(sidebar: SidebarSnapshot | null | undefined, sessionId: string): OwnerVariableContext {
  return { kind: "agent", sessionId, projectId: sidebar?.hostRows[sessionId]?.projectId ?? null };
}

export function projectName(sidebar: SidebarSnapshot | null | undefined, projectId: string): string {
  const p = sidebar?.projects?.projects.find((x) => x.project_id === projectId);
  return p?.presentation.display_name || projectId;
}

export function agentName(sidebar: SidebarSnapshot | null | undefined, sessionId: string): string {
  return [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === sessionId)?.displayName || sessionId;
}

export function valueText(t: T, value: OwnerVariableValue): string {
  return typeof value === "boolean" ? t(value ? "owner-variables.value.true" : "owner-variables.value.false") : value;
}

/** What an agent reads, in words: the value, or 未设置 / 已清除 / 已过期. */
export function shownValue(t: T, r: ResolvedOwnerVariable): string {
  if (r.status === "set") return valueText(t, r.record!.value!);
  return t(r.status === "cleared" ? "owner-variables.status.cleared" : r.status === "expired" ? "owner-variables.status.expired" : "owner-variables.status.unset");
}

/**
 * A scope in words (整台主机 / 项目 x / an agent). An agent's value is bound to the project it was set in: named with it,
 * and marked when that is not the agent's current project (a value kept from before a move). Unknown names show the ID.
 */
export function scopeText(t: T, scope: OwnerVariableScope, sidebar: SidebarSnapshot | null | undefined): string {
  if (scope.kind === "global") return t("owner-variables.from.global");
  if (scope.kind === "project") return t("owner-variables.from.project", { name: projectName(sidebar, scope.projectId) });
  const name = agentName(sidebar, scope.sessionId);
  if (!scope.projectId) return name;
  const current = sidebar?.hostRows[scope.sessionId]?.projectId ?? null;
  return t(current === scope.projectId ? "owner-variables.from.agentIn" : "owner-variables.from.agentWas", { name, project: projectName(sidebar, scope.projectId) });
}

export type ExpiryChoice = "never" | "today" | "custom";

/** The end of the local day of `now` (23:59:59.999 local). */
export function endOfToday(now: number): Date {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d;
}

/** `<input type="datetime-local">`'s value for a time (local, minutes). */
export function localInputValue(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The expiry a choice gives (ISO), null for 长期; undefined when the custom time is missing or unreadable. */
export function expiryOf(choice: ExpiryChoice, custom: string, now: number): string | null | undefined {
  if (choice === "never") return null;
  if (choice === "today") return endOfToday(now).toISOString();
  const ms = custom ? new Date(custom).getTime() : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

export function zoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

type WriteBody = OwnerVariableWrite extends infer W ? (W extends unknown ? Omit<W, "expectedRevision"> : never) : never;

/**
 * The write that puts `scope` back as `before` was: no record → inherit (removed); cleared → clear; a value → set it
 * again with its expiry (one that has passed meanwhile: clear, which also hides the levels above as the expired record did).
 */
export function restoreWrite(key: string, scope: OwnerVariableScope, before: OwnerVariableRecord | null, now: number): WriteBody {
  if (!before) return { key, scope, action: "inherit" };
  if (before.value === null || (before.expiresAt !== null && Date.parse(before.expiresAt) <= now)) return { key, scope, action: "clear" };
  return { key, scope, action: "set", value: before.value, expiresAt: before.expiresAt };
}

/** The value a boolean switch shows: what applies (true only when set to true). */
export const switchOn = (r: ResolvedOwnerVariable): boolean => r.status === "set" && r.record!.value === true;

/** Sort: name, then key. */
export const byName = (a: OwnerVariableDefinition, b: OwnerVariableDefinition) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
