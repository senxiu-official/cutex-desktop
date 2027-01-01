// Members' 职责 (cutex project-member-scope-v1, owner 2026-12-05; shared/memberScope): cutex holds them, this keeps
// the last list each host answered, indexed by project + persistent session. Read on a host that has the capability,
// by the owner only (the API is the owner's): when a members list or a conversation header first needs it, again when
// one opens after a while (the Director can change it from its tools), and after the owner saves one. The header,
// the members list and the agent menu read and edit it from here.
import { useEffect } from "react";
import { create } from "zustand";
import { apiFor } from "../bridge";
import { translate, type MessageKey } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import { isOwnerFeatures } from "../../../shared/users";
import { MEMBER_SCOPE_FEATURE, MEMBER_SCOPE_MAX, memberScopeKey, memberScopeProblem, normalizeMemberScope } from "../../../shared/memberScope";
import { promptDialog } from "./contextMenu";
import { captureHostAction } from "./hostSwitch";
import { errorCode } from "./transientError";

/** A list read longer ago than this is read again when a view that shows it opens. */
export const MEMBER_SCOPES_STALE_MS = 60_000;

interface HostScopes {
  /** memberScopeKey → scope. */
  scopes: Record<string, string>;
  readAt: number;
}

export const useMemberScopes = create<{ byHost: Record<string, HostScopes | undefined> }>(() => ({ byHost: {} }));
const reading = new Map<string, Promise<void>>();

/** The owner on a host that keeps 职责: it is shown and can be edited. */
export function memberScopesOn(hostId: string): boolean {
  const features = featuresOf(useApp.getState(), hostId);
  return features.has(MEMBER_SCOPE_FEATURE) && isOwnerFeatures(features);
}

/** Reads the host's list again (one read at a time per host); a failed read keeps what was shown. */
export function refreshMemberScopes(hostId: string): Promise<void> {
  if (!memberScopesOn(hostId)) return Promise.resolve();
  const running = reading.get(hostId);
  if (running) return running;
  const current = captureHostAction(hostId);
  const read = (async () => {
    try {
      const list = await apiFor(hostId).memberScopes();
      if (!current()) return;
      const scopes: Record<string, string> = {};
      for (const row of list.members) if (row.scope) scopes[memberScopeKey(row.projectId, row.sessionId)] = row.scope;
      useMemberScopes.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { scopes, readAt: Date.now() } } }));
    } catch {
      /* shown as before; the next view that opens reads again */
    } finally {
      reading.delete(hostId);
    }
  })();
  reading.set(hostId, read);
  return read;
}

/** Reads the list when it was never read or is older than MEMBER_SCOPES_STALE_MS. */
export function ensureMemberScopes(hostId: string, now = Date.now()): void {
  const known = useMemberScopes.getState().byHost[hostId];
  if (!known || now - known.readAt > MEMBER_SCOPES_STALE_MS) void refreshMemberScopes(hostId);
}

/** The scope cutex answered for this membership, or null. */
export function memberScopeOf(hostId: string, projectId: string | null | undefined, sessionId: string | null | undefined): string | null {
  if (!projectId || !sessionId) return null;
  return useMemberScopes.getState().byHost[hostId]?.scopes[memberScopeKey(projectId, sessionId)] ?? null;
}

/** The scope of a session's current local membership (its sidebar row's project), or null. */
export function sessionScopeOf(hostId: string, sessionId: string): { projectId: string; scope: string | null } | null {
  const projectId = sidebarOf(useApp.getState(), hostId)?.hostRows?.[sessionId]?.projectId ?? null;
  return projectId ? { projectId, scope: memberScopeOf(hostId, projectId, sessionId) } : null;
}

/**
 * The scope of one membership for a view, reading the host's list when it is missing or old. `editable`: the owner
 * on a host that keeps 职责 (an edit entry is offered even while there is none).
 */
export function useMemberScope(hostId: string, projectId: string | null | undefined, sessionId: string | null | undefined): { scope: string | null; editable: boolean } {
  const on = useApp((s) => {
    const features = featuresOf(s, hostId);
    return features.has(MEMBER_SCOPE_FEATURE) && isOwnerFeatures(features);
  });
  const scope = useMemberScopes((s) => (projectId && sessionId ? (s.byHost[hostId]?.scopes[memberScopeKey(projectId, sessionId)] ?? null) : null));
  useEffect(() => {
    if (on && projectId && sessionId) ensureMemberScopes(hostId);
  }, [on, hostId, projectId, sessionId]);
  return { scope: on ? scope : null, editable: on && !!projectId && !!sessionId };
}

/** Saves one scope (null / "" clears), then reads the list again as cutex has it. */
export async function saveMemberScope(hostId: string, projectId: string, sessionId: string, text: string | null): Promise<void> {
  const scope = normalizeMemberScope(text);
  if (memberScopeProblem(scope)) throw new Error(translate("memberScope.tooLong" as MessageKey, { max: MEMBER_SCOPE_MAX }));
  const current = captureHostAction(hostId);
  const row = await apiFor(hostId).memberScopeSet(projectId, sessionId, scope);
  if (!current()) return;
  // The answered row at once (the list read below confirms it).
  useMemberScopes.setState((s) => {
    const known = s.byHost[hostId] ?? { scopes: {}, readAt: 0 };
    const scopes = { ...known.scopes };
    const key = memberScopeKey(row.projectId, row.sessionId);
    if (row.scope) scopes[key] = row.scope;
    else delete scopes[key];
    return { byHost: { ...s.byHost, [hostId]: { ...known, scopes } } };
  });
  await refreshMemberScopes(hostId);
}

/**
 * A failed save as the toast says it: cutex's `invalid_scope` (400: not one line of at most 80 characters) and
 * `member_not_found` (409: an archived project, a departed member or a remote session) in plain words; any other
 * refusal keeps the host's own text.
 */
export function memberScopeErrorText(error: unknown): string {
  const code = errorCode(error);
  if (code === "invalid_scope") return translate("memberScope.errorInvalid" as MessageKey, { max: MEMBER_SCOPE_MAX });
  if (code === "member_not_found") return translate("memberScope.errorNotMember" as MessageKey);
  return error instanceof Error ? error.message : String(error);
}

/** 编辑职责…: the one-line editor (empty clears); a refusal goes to a toast. */
export async function editMemberScope(hostId: string, projectId: string, sessionId: string, name: string): Promise<void> {
  if (!memberScopesOn(hostId)) return;
  // The editor starts from what cutex has now: a list never read (or old) is read first, so saving never blanks one.
  const known = useMemberScopes.getState().byHost[hostId];
  if (!known || Date.now() - known.readAt > MEMBER_SCOPES_STALE_MS) await refreshMemberScopes(hostId);
  if (!useMemberScopes.getState().byHost[hostId]) {
    useApp.getState().notify(translate("memberScope.readFailed" as MessageKey), "error");
    return;
  }
  const before = memberScopeOf(hostId, projectId, sessionId) ?? "";
  const text = await promptDialog(translate("memberScope.dialogTitle" as MessageKey, { name }), before, {
    placeholder: translate("memberScope.placeholder" as MessageKey),
    maxLength: MEMBER_SCOPE_MAX,
    hint: translate("memberScope.dialogHint" as MessageKey),
  });
  if (text === null || normalizeMemberScope(text) === normalizeMemberScope(before)) return;
  try {
    await saveMemberScope(hostId, projectId, sessionId, text);
  } catch (e) {
    useApp.getState().notify(translate("memberScope.saveFailed" as MessageKey, { error: memberScopeErrorText(e) }), "error");
  }
}
