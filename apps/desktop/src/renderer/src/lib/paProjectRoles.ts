// r318 a personal assistant asks to change a project's roles (`pa_project_roles`): replace its Director, grant or revoke
// a 副主管 (Agent Operator). The owner's card is the generic approve / deny one (kind `personal_assistant_project_roles`);
// the desktop says the operation in words (modules/approvals/ProjectRolesTitle), names in semibold, and falls back to the
// generic card when the details are incomplete (cutex-client readProjectRolesCard).
import type { ApprovalRecord } from "../../../shared/ipc";
import { PA_PROJECT_ROLES_KIND, readProjectRolesCard, type PaProjectRolesCard } from "../../../shared/personalAssistants";
import type { MessageKey } from "../i18n";
import { sidebarOf, useApp } from "../store";

export { PA_PROJECT_ROLES_KIND };

export function projectRolesCard(record: Pick<ApprovalRecord, "kind" | "details">): PaProjectRolesCard | null {
  return readProjectRolesCard(record);
}

/** The words for the operation (placeholders {assistant} {project} {agent} {successor}). */
export function projectRolesKey(card: PaProjectRolesCard): MessageKey {
  const op = card.operation;
  if (op.kind === "replaceDirector") return op.successorName ? "approvals.projectRoles.replace" : "approvals.projectRoles.replaceNew";
  return op.kind === "grantOperator" ? "approvals.projectRoles.grant" : "approvals.projectRoles.revoke";
}

/** The agent whose role changes: the Director being replaced, or the one gaining / losing 副主管. */
export function projectRolesAgent(card: PaProjectRolesCard): string {
  return card.operation.kind === "replaceDirector" ? card.operation.directorSessionId : card.operation.operatorSessionId;
}

/**
 * The host whose sidebar lists the project: the card's own host when it does (the usual, same-host case), else a
 * followed host that has it (a cross-host scope: the card stays on the assistant's home). The card's host otherwise.
 */
export function projectRolesHost(card: PaProjectRolesCard, cardHost: string): string {
  const s = useApp.getState();
  const has = (hostId: string) => !!sidebarOf(s, hostId)?.projects?.projects.some((p) => p.project_id === card.projectRef.projectId);
  if (has(cardHost)) return cardHost;
  return Object.keys(s.byHost).find(has) ?? cardHost;
}

const MARK = "\u0001";
/**
 * A message with slots filled by nodes: `t(key)` with each placeholder as a marker, split around the markers.
 * Returns the text pieces and slot names in order (the caller renders each slot).
 */
export function templateParts(text: (key: MessageKey, params: Record<string, string>) => string, key: MessageKey, slots: readonly string[]): ({ text: string } | { slot: string })[] {
  const params = Object.fromEntries(slots.map((s) => [s, `${MARK}${s}${MARK}`]));
  const filled = text(key, params);
  return filled.split(new RegExp(`${MARK}(\\w+)${MARK}`)).map((piece, i) => (i % 2 ? { slot: piece } : { text: piece })).filter((p) => !("text" in p) || p.text);
}
