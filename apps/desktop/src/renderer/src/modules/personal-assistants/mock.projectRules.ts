import type { PaAssistant, PaProjectRef } from "../../../../shared/personalAssistants";
import {
  type PaProjectFolder, type PaProjectRule, type PaProjectRulesRestore, type PaProjectRulesWrite,
  type PaResolutionQuery, type PaRole, readPaProjectRules, readPaProjectRulesPreview,
  readPaProjectRulesRestoreResult, readPaResolutionPage, readPaRestorePreview,
} from "../../../../shared/personalAssistantsPhase1";
import { XH } from "./mock.config";

// Mock r306 unified project rules (`?pa=rules306`): the host side of personal-assistants-project-rules-v1
// for the renderer preview. 生活助理 is on unified rules it has edited since its migration (all · this host · the 科研
// folder · two single projects, so every level shows; 恢复旧规则 needs a review), 研究助理 still runs on its r305 rules
// (reviewRequired: the proposed conversion changes two projects and new projects, so the owner confirms each), others
// convert as equivalent. Resolution here only imitates cutex (single project > folder > host > all; at one level an
// exclusion wins, then the smaller role); the app itself never resolves. `?paRulesStale`: the first save answers 409
// revision_conflict (someone else saved). `?pa=rules307`: the restore preview and reply count the voided self-edits (2
// once the rules were edited) and no snapshot answers project_rules_rollback_snapshot_unavailable; r306 sends neither.
// Replies go through main's readers, as in the app.
interface RulesMockContext {
  instance: string;
  r307: boolean;
  /** r308: directly paired same-owner hosts a rule may name besides this one (`?pa=xh`). */
  trusted?: ReadonlySet<string>;
  assistants(): PaAssistant[];
  /** The host's projects (not the assistants' own), with an archived flag. */
  projects(): { projectId: string; archived: boolean }[];
  folders(): { revision: number; folders: PaProjectFolder[] };
  once<T>(actionId: string, input: unknown, run: () => T): T;
  audit(a: PaAssistant, verb: string, actionId: string, detail: unknown): void;
  changed(assistantId: string, area: string): void;
  refuse(code: string): never;
  query: URLSearchParams;
}

type Legacy = Record<string, PaRole>;
interface Saved { mode: "unified" | "reviewRequired"; revision: number; rules: PaProjectRule[]; legacy: Legacy; edited: boolean; rolledBack: boolean }
interface Decision { included: boolean; role: PaRole | null; winningRuleId: string | null; decisiveRuleIds: string[]; reason: string }

const CARE: Record<PaRole, number> = { observe: 0, coordinate: 1, confirmForYou: 2 };
const LEVEL = { all: 0, host: 1, folder: 2, project: 3 } as const;
export const RULES_MOCK_FOLDER: PaProjectFolder = { id: "sec-research", name: "科研", members: [] };

export function mockProjectRules(ctx: RulesMockContext) {
  const saved = new Map<string, Saved>();
  let staleOnce = ctx.query.has("paRulesStale");
  const ref = (projectId: string): PaProjectRef => ({ instanceId: ctx.instance, projectId });
  const find = (id: string) => ctx.assistants().find((a) => a.id === id) ?? ctx.refuse("assistant_not_found");
  const include = (id: string, scope: PaProjectRule["scope"], role: PaRole, note?: string): PaProjectRule => ({ id, scope, effect: "include", role, ...(note ? { note } : {}) });
  const stateOf = (a: PaAssistant): Saved => {
    let s = saved.get(a.id);
    if (s) return s;
    const list = ctx.assistants();
    if (a.id === list[0]?.id) {
      s = { mode: "unified", revision: 2, edited: true, rolledBack: false, legacy: { desktop: "coordinate", waveline: "observe" }, rules: [
        include("pr-all", { kind: "all" }, "observe"),
        include("pr-host", { kind: "host", instanceId: ctx.instance }, "coordinate"),
        include("pr-research", { kind: "folder", groupId: RULES_MOCK_FOLDER.id }, "observe"),
        include("pr-wave", { kind: "project", ref: ref("waveline") }, "confirmForYou", "推送排查期间替我确认"),
        { id: "pr-reader", scope: { kind: "project", ref: ref("reader") }, effect: "exclude", role: null },
      ] };
    } else if (a.id === list[1]?.id) {
      s = { mode: "reviewRequired", revision: 0, edited: false, rolledBack: false, rules: [], legacy: { proto: "confirmForYou", waveline: "observe", demo: "observe", "vcc-2026": "coordinate" } };
    } else {
      const legacy: Legacy = Object.fromEntries((a.config.projectRefs ?? []).map((r) => [r.projectId, "coordinate" as PaRole]));
      s = { mode: "unified", revision: 1, edited: false, rolledBack: false, legacy, rules: Object.keys(legacy).map((p, i) => include(`pr-${i}`, { kind: "project", ref: ref(p) }, "coordinate")) };
    }
    saved.set(a.id, s);
    return s;
  };
  const folderOf = (id: string) => ctx.folders().folders.find((f) => f.id === id);
  const matches = (r: PaProjectRule, projectId: string) => {
    const s = r.scope;
    if (s.kind === "all") return true;
    if (s.kind === "host") return s.instanceId === ctx.instance;
    if (s.kind === "folder") return !!folderOf(s.groupId)?.members.some((m) => m.instanceId === ctx.instance && m.projectId === projectId);
    return s.ref.instanceId === ctx.instance && s.ref.projectId === projectId;
  };
  const decide = (rules: readonly PaProjectRule[], projectId: string): Decision => {
    const hit = rules.filter((r) => matches(r, projectId));
    const unknown = rules.some((r) => r.scope.kind === "folder" && !folderOf(r.scope.groupId));
    const top = Math.max(-1, ...hit.map((r) => LEVEL[r.scope.kind]));
    if (unknown && top < LEVEL.project) return { included: false, role: null, winningRuleId: null, decisiveRuleIds: [], reason: "project_scope_folder_unknown" };
    if (top < 0) return { included: false, role: null, winningRuleId: null, decisiveRuleIds: [], reason: "no_matching_rule" };
    const at = hit.filter((r) => LEVEL[r.scope.kind] === top);
    const out = at.find((r) => r.effect === "exclude");
    if (out) return { included: false, role: null, winningRuleId: out.id, decisiveRuleIds: at.map((r) => r.id), reason: "excluded" };
    const win = [...at].sort((x, y) => CARE[x.role!] - CARE[y.role!])[0]!;
    return { included: true, role: win.role, winningRuleId: win.id, decisiveRuleIds: at.map((r) => r.id), reason: "included" };
  };
  const effective = (d: Decision, archived: boolean): Decision => (archived && d.included ? { ...d, included: false, role: null, reason: "project_inactive" } : d);
  const snapshot = (s: Saved) => {
    const f = ctx.folders();
    const unresolvedGroups = [...new Set(s.rules.flatMap((r) => (r.scope.kind === "folder" && !folderOf(r.scope.groupId) ? [r.scope.groupId] : [])))];
    return { revision: s.revision, mode: s.mode, catalogInstanceId: ctx.instance, directoryRevision: f.revision, catalogRevision: `cat-${ctx.projects().length}-${f.revision}`, localOnly: true, ready: unresolvedGroups.length === 0, unresolvedGroups, scopeRefreshPending: false };
  };
  const view = (s: Saved) => structuredClone({ ...snapshot(s), rules: s.rules });
  /** cutex's proposed conversion of 研究助理's r305 rules: the folder now follows its live members. */
  const proposal = (a: PaAssistant, s: Saved): PaProjectRule[] =>
    a.id === ctx.assistants()[1]?.id && !s.rolledBack
      ? [include("pr-proto", { kind: "project", ref: ref("proto") }, "confirmForYou"), include("pr-wave", { kind: "project", ref: ref("waveline") }, "observe"), include("pr-research", { kind: "folder", groupId: RULES_MOCK_FOLDER.id }, "observe")]
      : Object.entries(s.legacy).map(([p, role], i) => include(`pr-${i}`, { kind: "project", ref: ref(p) }, role));
  const digest = (a: PaAssistant, rules: readonly PaProjectRule[]) => `md-${a.id.slice(3, 11)}-${JSON.stringify(rules).length}-${ctx.folders().revision}`;
  const check = (s: Saved, body: { expectedRevision: number; expectedDirectoryRevision: number; expectedCatalogRevision: string }) => {
    const snap = snapshot(s);
    if (snap.revision !== body.expectedRevision || snap.directoryRevision !== body.expectedDirectoryRevision || snap.catalogRevision !== body.expectedCatalogRevision) ctx.refuse("revision_conflict");
  };
  const validate = (rules: readonly PaProjectRule[]) => {
    if (rules.length > 8320) ctx.refuse("scope_too_large");
    if (new Set(rules.map((r) => r.id)).size !== rules.length) ctx.refuse("duplicate_rule_id");
    for (const r of rules) {
      if ((r.effect === "include") !== (r.role !== null)) ctx.refuse("project_rule_role_required");
      const away = (id: string) => id !== ctx.instance && !ctx.trusted?.has(id);
      if ((r.scope.kind === "host" && away(r.scope.instanceId)) || (r.scope.kind === "project" && away(r.scope.ref.instanceId)) || (r.scope.kind === "folder" && r.scope.catalogInstanceId && away(r.scope.catalogInstanceId))) ctx.refuse("destination_scope_required");
      // A folder of another host's catalog is that host's to resolve.
      if (r.scope.kind === "folder" && !r.scope.catalogInstanceId && !folderOf(r.scope.groupId)) ctx.refuse("project_scope_folder_unknown");
    }
  };
  const write = (id: string, body: PaProjectRulesWrite) => structuredClone(ctx.once(body.actionId, [id, body], () => {
    const a = find(id);
    const s = stateOf(a);
    if (staleOnce && s.mode === "unified") {
      staleOnce = false;
      s.revision += 1;
      ctx.changed(id, "projectRules");
      ctx.refuse("revision_conflict");
    }
    check(s, body);
    validate(body.rules);
    if (s.mode === "reviewRequired") {
      if (!body.migrationDigest) ctx.refuse("project_rules_preview_required");
      if (body.migrationDigest !== digest(a, body.rules)) ctx.refuse("revision_conflict");
      s.mode = "unified";
      s.edited = false;
    } else s.edited = true;
    s.rules = structuredClone(body.rules);
    s.revision += 1;
    s.rolledBack = false;
    ctx.audit(a, "configure", body.actionId, { projectRules: body.rules.length });
    ctx.changed(id, "projectRules");
    return view(s);
  }));
  const api = {
    async paProjectRules(id: string) {
      return readPaProjectRules(view(stateOf(find(id))));
    },
    async paProjectRulesSave(id: string, body: PaProjectRulesWrite) {
      return readPaProjectRules(write(id, body));
    },
    async paProjectRulesConfirmMigration(id: string, body: PaProjectRulesWrite) {
      return readPaProjectRules(write(id, body));
    },
    async paProjectRulesPreview(id: string, rules: PaProjectRule[] | null) {
      return readPaProjectRulesPreview(api.rawPreview(id, rules));
    },
    rawPreview(id: string, rules: PaProjectRule[] | null) {
      const a = find(id);
      const s = stateOf(a);
      const migrating = s.mode === "reviewRequired";
      const next = rules ?? (migrating ? proposal(a, s) : s.rules);
      validate(next);
      const projects = ctx.projects();
      if (migrating) {
        const legacyRef = new Set(Object.keys(s.legacy));
        const differences = projects.flatMap(({ projectId, archived }) => {
          const before = s.legacy[projectId] ?? null;
          const d = decide(next, projectId);
          const after = d.included ? d.role : null;
          if (before === after) return [];
          const reason = archived ? (legacyRef.has(projectId) ? "inactiveLegacyReference" : "whenProjectBecomesActive") : d.reason === "project_scope_folder_unknown" ? "unresolvedFolder" : "currentPermissionChanged";
          return [{ ref: ref(projectId), before, after, reason, winningRuleId: d.winningRuleId, legacyRoleRuleId: null, legacyScopeRuleId: null }];
        });
        const newProject = decide(next, "\u0000new");
        // As cutex: the broad rules' role for projects added later, and a legacy exception whose role depends on its folder.
        const futureDifferences: unknown[] = newProject.included && newProject.role !== "coordinate" ? [{ reason: "newProjectRoleChanged", before: "coordinate", after: newProject.role }] : [];
        const inFolder = next.find((r) => r.scope.kind === "folder" && r.effect === "include");
        for (const projectId of Object.keys(s.legacy)) {
          if (!inFolder || !folderOf(RULES_MOCK_FOLDER.id)?.members.some((m) => m.projectId === projectId)) continue;
          const pin = { id: `pr-pin-${projectId}`, scope: { kind: "project", ref: ref(projectId) }, effect: "include", role: s.legacy[projectId] };
          futureDifferences.push({ ref: ref(projectId), reason: "roleDependsOnFolderMembership", beforeWhenIncluded: s.legacy[projectId], afterWhenIncluded: inFolder.role, choices: { preserveDynamic: { roleWhenIncluded: inFolder.role }, pinCurrent: { rule: pin, includedAfterMoving: true } } });
        }
        return structuredClone({ ...snapshot(s), rules: next, differences, futureDifferences, automatic: rules === null && !differences.length && !futureDifferences.length, migrationDigest: digest(a, next) });
      }
      const differences = projects.flatMap(({ projectId, archived }) => {
        const before = effective(decide(s.rules, projectId), archived), after = effective(decide(next, projectId), archived);
        return before.included === after.included && before.role === after.role ? [] : [{ ref: ref(projectId), before, after }];
      });
      return structuredClone({ ...snapshot(s), rules: next, differences, futureDifferences: [], automatic: false });
    },
    async paProjectRulesResolution(id: string, query: PaResolutionQuery) {
      if (XH && ctx.query.has("paXhDown")) ctx.refuse("assistant_unavailable");
      return readPaResolutionPage(api.rawResolution(id, query));
    },
    rawResolution(id: string, query: PaResolutionQuery) {
      const s = stateOf(find(id));
      const limit = query.limit ?? 50;
      const from = query.cursor ? Number(/^r\d+-(\d+)$/.exec(query.cursor)?.[1] ?? NaN) : 0;
      if (!Number.isFinite(from)) ctx.refuse("revision_conflict");
      if (query.cursor && !query.cursor.startsWith(`r${s.revision}-`)) ctx.refuse("revision_conflict");
      const all = ctx.projects().map(({ projectId, archived }) => {
        const ruleDecision = s.mode === "unified" ? decide(s.rules, projectId) : { included: projectId in s.legacy, role: s.legacy[projectId] ?? null, winningRuleId: null, decisiveRuleIds: [], reason: projectId in s.legacy ? "included" : "no_matching_rule" };
        return { ref: ref(projectId), status: archived ? "archived" : "active", effective: effective(ruleDecision, archived), ruleDecision };
      });
      const items = all.slice(from, from + limit);
      return structuredClone({ ...snapshot(s), items, nextCursor: from + limit < all.length ? `r${s.revision}-${from + limit}` : null, destinationInstanceId: ctx.instance, appliedRuleRevision: s.mode === "unified" ? s.revision : null });
    },
    async paProjectRulesRestorePreview(id: string) {
      return readPaRestorePreview(api.rawRestorePreview(id));
    },
    rawRestorePreview(id: string) {
      const a = find(id);
      const s = stateOf(a);
      if (s.mode !== "unified") ctx.refuse(ctx.r307 ? "project_rules_rollback_snapshot_unavailable" : "project_rules_rollback_review_required");
      if (a.lifecycle && a.lifecycle !== "active" && a.lifecycle !== "archived") ctx.refuse("assistant_lifecycle_locked");
      const differences = ctx.projects().flatMap(({ projectId, archived }) => {
        const now = decide(s.rules, projectId);
        const before = now.included ? now.role : null, after = s.legacy[projectId] ?? null;
        if (before === after) return [];
        return [{ ref: ref(projectId), before, after, effectiveBefore: archived ? null : before, effectiveAfter: archived ? null : after }];
      });
      const snap = snapshot(s);
      return structuredClone({
        revision: s.revision, directoryRevision: snap.directoryRevision, catalogRevision: snap.catalogRevision, rollbackDigest: `rb-${a.id.slice(3, 11)}-${s.revision}`,
        requiresReview: s.edited, unresolvedGroups: snap.unresolvedGroups, differences, currentRules: s.rules,
        legacyPolicy: { selection: null, roles: null, projectIds: Object.keys(s.legacy) },
        ...(ctx.r307 ? { retiredProjectRulesActions: s.edited ? 2 : 0 } : {}),
      });
    },
    async paProjectRulesRestore(id: string, body: PaProjectRulesRestore) {
      return readPaProjectRulesRestoreResult(structuredClone(ctx.once(body.actionId, [id, body], () => {
        const a = find(id);
        const s = stateOf(a);
        if (s.mode !== "unified") ctx.refuse(ctx.r307 ? "project_rules_rollback_snapshot_unavailable" : "project_rules_rollback_review_required");
        check(s, body);
        if (body.rollbackDigest === null ? s.edited : body.rollbackDigest !== `rb-${a.id.slice(3, 11)}-${s.revision}`) ctx.refuse("project_rules_rollback_review_required");
        const voided = s.edited ? 2 : 0;
        Object.assign(s, { mode: "reviewRequired", revision: 0, rules: [], edited: false, rolledBack: true });
        ctx.audit(a, "configure", body.actionId, { projectRulesRestored: true });
        ctx.changed(id, "projectRules");
        return { ...view(s), ...(ctx.r307 ? { retiredProjectRulesActions: voided } : {}) };
      })));
    },
  };
  return api;
}
