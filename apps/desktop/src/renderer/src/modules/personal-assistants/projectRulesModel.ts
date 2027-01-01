// r306 unified project rules (./ProjectRulesCard): the editor's draft helpers and the words for scopes, roles and
// cutex's reasons. Nothing here decides which projects a rule set covers: that is cutex's (preview / resolution).
import { useI18n, type MessageKey } from "../../i18n";
import { refKey, type PaProjectRef } from "../../lib/personalAssistants";
import { useUiPrefs } from "../../lib/prefs";
import type { PaProjectFolder, PaProjectRule, PaRemoteSource, PaRole, PaRuleFutureChange, PaRuleScope, PaRuleSide } from "./phase1Contract";
import { projectName, type PaHost } from "./paHooks";
import { remoteHostLabel } from "./remoteHosts";

export type RuleLevel = PaRuleScope["kind"];
/** Broad to narrow, as the editor lists them (the narrower level wins). */
export const RULE_LEVELS: readonly RuleLevel[] = ["all", "host", "folder", "project"];

export const scopeKey = (s: PaRuleScope): string =>
  s.kind === "all" ? "all" : s.kind === "host" ? `host\n${s.instanceId}` : s.kind === "folder" ? `folder\n${s.catalogInstanceId ?? ""}\n${s.groupId}` : `project\n${refKey(s.ref)}`;

const norm = (r: PaProjectRule) => [r.id, scopeKey(r.scope), r.effect, r.role, r.note ?? null];
export const rulesEqual = (a: readonly PaProjectRule[], b: readonly PaProjectRule[]): boolean => JSON.stringify(a.map(norm)) === JSON.stringify(b.map(norm));

/** Include rules still waiting for their role (an exclude switched back to include). */
export const missingRoles = (rules: readonly PaProjectRule[]): number => rules.filter((r) => r.effect === "include" && !r.role).length;

/** Folders of this desktop's sidebar the rules name (a folder on another host's catalog is that host's to sync). */
export const ruleFolderIds = (rules: readonly PaProjectRule[]): string[] => [...new Set(rules.flatMap((r) => (r.scope.kind === "folder" && !r.scope.catalogInstanceId ? [r.scope.groupId] : [])))];

/** cutex: a rule id is at most 100 characters and unique in the set. */
export const newProjectRuleId = (): string => `pr-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Include ⇄ exclude. An exclude has no role (cutex refuses one); its role is remembered so switching back restores it,
 * and a rule that never had one waits for the owner's choice (the save stays off until then).
 */
export function withEffect(rules: readonly PaProjectRule[], id: string, effect: PaProjectRule["effect"], memory: Readonly<Record<string, PaRole>>): { rules: PaProjectRule[]; memory: Record<string, PaRole> } {
  const nextMemory = { ...memory };
  const next = rules.map((r) => {
    if (r.id !== id || r.effect === effect) return r;
    if (effect === "exclude") {
      if (r.role) nextMemory[id] = r.role;
      return { ...r, effect, role: null };
    }
    return { ...r, effect, role: memory[id] ?? null };
  });
  return { rules: next, memory: nextMemory };
}

// ---- r308 cross-host scope (./ProjectRulesRemote) ----
/** A remote host row as the owner reads it: confirmed, waiting (new or after a change) or offline. */
export function remoteHostState(s: Pick<PaRemoteSource, "status" | "desiredRevision" | "appliedRevision">): "confirmed" | "new" | "pending" | "offline" {
  if (s.status !== "online") return "offline";
  if (s.appliedRevision === 0) return "new";
  return s.appliedRevision === s.desiredRevision ? "confirmed" : "pending";
}
/** The 全部 rule includes (it also takes in hosts paired later). */
export const includesAll = (rules: readonly PaProjectRule[]): boolean => rules.some((r) => r.scope.kind === "all" && r.effect === "include");

const DECISION_REASONS = new Set(["no_matching_rule", "project_scope_folder_unknown", "project_inactive", "project_unknown"]);
const MIGRATION_REASONS = new Set(["currentPermissionChanged", "whenProjectBecomesActive", "inactiveLegacyReference", "unresolvedFolder"]);

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Names for the rule editor and its previews: projects by this app's names, folders by the sidebar (then cutex's catalog). */
/** `home`: the assistant's host (r308: a project of another host is named with its host). */
export function useRuleText(hosts: readonly PaHost[], catalog?: readonly PaProjectFolder[] | null, peers?: ReadonlyMap<string, string>, home?: string | null) {
  const { t } = useI18n();
  const { sidebarSections } = useUiPrefs();
  const hostOf = (instanceId: string) => hosts.find((h) => h.instanceId === instanceId);
  const project = (ref: PaProjectRef) => projectName(hostOf(ref.instanceId), ref.projectId);
  /** A host by its label here, else the assistant host's name for that peer, else a short form of its instance id. */
  const hostLabel = (instanceId: string) => remoteHostLabel(instanceId, hosts, peers);
  const localFolder = (id: string) => sidebarSections.find((s) => s.id === id)?.name ?? catalog?.find((f) => f.id === id)?.name ?? id;
  /** cutex names a folder of another catalog `catalogInstanceId/groupId` (unresolvedGroups). */
  const folder = (id: string) => {
    const at = id.indexOf("/");
    return at > 0 ? t("personal-assistants.prules.scope.folderAt", { name: id.slice(at + 1), host: hostLabel(id.slice(0, at)) }) : localFolder(id);
  };
  const scope = (s: PaRuleScope): string =>
    s.kind === "all" ? t("personal-assistants.prules.scope.all")
      : s.kind === "host" ? t("personal-assistants.prules.scope.host", { host: hostLabel(s.instanceId) })
        : s.kind === "folder" ? (s.catalogInstanceId ? t("personal-assistants.prules.scope.folderAt", { name: localFolder(s.groupId), host: hostLabel(s.catalogInstanceId) }) : t("personal-assistants.prules.scope.folder", { name: localFolder(s.groupId) }))
          : home && s.ref.instanceId !== home ? t("personal-assistants.prules.scope.projectAt", { name: project(s.ref), host: hostLabel(s.ref.instanceId) }) : project(s.ref);
  const role = (r: PaRole | null) => (r ? t(`personal-assistants.role.${r}` as MessageKey) : t("personal-assistants.prules.out"));
  const side = (s: PaRuleSide) => role(s.included ? s.role : null);
  /** Why a project ends up as it does (cutex's decision reason; the deciding rule by its scope). */
  const reason = (reasonCode: string | null, ruleId: string | null, rules: readonly PaProjectRule[]): string | null => {
    const rule = ruleId ? rules.find((r) => r.id === ruleId) : null;
    if (reasonCode === "included" || reasonCode === "excluded") return rule ? t(`personal-assistants.prules.reason.${reasonCode}` as MessageKey, { rule: scope(rule.scope) }) : null;
    if (reasonCode && DECISION_REASONS.has(reasonCode)) return t(`personal-assistants.prules.reason.${reasonCode}` as MessageKey);
    return reasonCode;
  };
  const migrationReason = (code: string | null) => (code && MIGRATION_REASONS.has(code) ? t(`personal-assistants.prules.mig.reason.${code}` as MessageKey) : code);
  /** A change that may come later (r307 typed kinds; an unknown kind by its code). */
  const future = (f: PaRuleFutureChange, rules: readonly PaProjectRule[]): string => {
    switch (f.reason) {
      case "newProjectRoleChanged": return t("personal-assistants.prules.mig.future.newProjectRoleChanged", { before: role(f.before), after: role(f.after) });
      case "roleDependsOnFolderMembership": return t("personal-assistants.prules.future.folderRole", { project: project(f.ref), before: role(f.beforeWhenIncluded), after: role(f.afterWhenIncluded) });
      case "editedBroadRuleMayChangeFutureProjects": return t("personal-assistants.prules.future.broadEdited");
      case "selectedRulePinsMembership": {
        const rule = rules.find((r) => r.id === f.winningRuleId);
        return t(f.includedAfterMoving ? "personal-assistants.prules.future.pinnedIn" : "personal-assistants.prules.future.pinnedOut", { project: project(f.ref), rule: rule ? scope(rule.scope) : f.winningRuleId, role: role(f.previousRoleWhenIncluded) });
      }
      default: return t("personal-assistants.prules.future.unknown", { code: f.code });
    }
  };
  return { t: t as T, hostOf, hostLabel, project, folder, scope, role, side, reason, migrationReason, future };
}
export type RuleText = ReturnType<typeof useRuleText>;

/** Up to this many projects the result is listed in full; more: a summary, the other projects, then 显示全部. */
export const RESOLUTION_FULL_UP_TO = 6;
/** The other projects listed under the summary before 显示全部 (the rest only in the full list). */
export const RESOLUTION_OTHERS_SHOWN = 8;

/** One way a project came out (included or not, its role, the rule that decided), active projects only. */
export const outcomeKey = (i: { status: string; effective: { included: boolean; role: PaRole | null; winningRuleId: string | null; reason: string } }): string =>
  i.status !== "active" ? `status:${i.status}` : `${i.effective.included ? i.effective.role ?? "" : "out"}\n${i.effective.winningRuleId ?? ""}\n${i.effective.reason}`;

/**
 * 各项目的结果 folded (owner 2026-12-16: 28 flat rows pushed the cards under it off the page): the most common outcome
 * as one line, and the projects that came out otherwise (exceptions) listed first, in cutex's order. Null: list in full
 * (few projects, or no outcome shared by two of them).
 */
export function resolutionSummary<T extends Parameters<typeof outcomeKey>[0]>(items: readonly T[]): { common: T; count: number; others: T[] } | null {
  if (items.length <= RESOLUTION_FULL_UP_TO) return null;
  const counts = new Map<string, number>();
  for (const i of items) counts.set(outcomeKey(i), (counts.get(outcomeKey(i)) ?? 0) + 1);
  let best: string | null = null;
  for (const [key, n] of counts) if (!key.startsWith("status:") && n >= 2 && (best === null || n > counts.get(best)!)) best = key;
  if (best === null) return null;
  return { common: items.find((i) => outcomeKey(i) === best)!, count: counts.get(best)!, others: items.filter((i) => outcomeKey(i) !== best) };
}
