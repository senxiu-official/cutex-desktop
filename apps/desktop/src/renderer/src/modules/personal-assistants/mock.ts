// Mock 个人助理 (cutex r295 personal-assistants-local-v1 + r296 recurring / qualified refs / owner views) for the renderer
// preview. This PC has two assistants: 生活助理 (ready; cutex-desktop + waveline) and 研究助理 (Native runtime →
// runtimeUnsupported; waveline + proto, so waveline overlaps), with requests in every state, today's reminders / a
// schedule, a short history, coordination notes, an imported calendar and 定期任务: a daily 项目状态 that ran (sent,
// merged, refused, cancelled runs), a weekly 到期请求 whose Director changed (needs 重新确认), a paused one and a
// cancelled one. Other hosts have none. `?pa=empty`: no assistants anywhere (the empty desk); `?pa=vacant`: proto has no
// Director; `?pa=r295`: the host advertises r295 only (no 定期任务 / notes / owner views; polled); `?pa=r296`: an r296
// host without compatible readiness (no create-options, capability details, agenda zones or source states). Otherwise the
// host is compatible: create-options (claude usable, the others with the host's reasons), evaluated `capabilityDetails` and
// the agenda in the asked zone with per-source states (研究助理's projects can't be read); `?pa=agendaFail`: after
// the first read, every agenda read fails (today keeps what it read, marked old).
// compatible also runs assistants as normal agents (`personal-assistants-agent-v1`: 生活助理 自动, 研究助理 still the old
// restricted kind) and the phase-1 calls (shared/personalAssistantsPhase1.ts) (范围规则, 简报 times, adding a reminder;
// 记一下 is in the 备忘 mock): 生活助理 has a project rule and a 08:30 brief, 研究助理 has no brief (off).
// `?pa=noPhase1`: an compatible host without the phase-1 features. r303 create-options also carry the default approval rules
// of a new assistant (`approvalRules`; `?pa=noRules`: a host without them) and `defaultProjectRole`; the create reply
// carries the rules it wrote (`approvalRules: {revision, rules}`); `?pa=rulesFull`: the first create answers 409
// approval_rules_full (the same action id then succeeds). r303 passive markers: one accepted request the Director has
// not reported on (待汇报) and one queued that nobody took (还没人接), both past due; `?pa=noMarkers`: neither. r303
// results: reported succeeded (checked by the assistant), failed, partial, reported without an outcome, a stop
// waiting for its receipt, one with no Director yet, stopped with part already done, declined before the stop's
// receipt, and one the assistant is following up; 撤回 of an accepted request records a stop (`?pa=noResults`: none).
// `?pa=r305` (with `?readstate`): the local host announces personalAssistantsAttentionV1 and files the waiting requests as
// 需要你 items of the assistant's agent (dev/mockAttention); the 需要你 list shows each assistant once.
// Writes behave like cutex: action ids replay, revisions are checked (409 revision_conflict), confirm moves a request to
// queued and re-reads the project's current seat, a template confirms only the current seat; each committed write
// announces `cutex/personalAssistant/changed` like r296. Each host reports its own instance id in the list
// (`homeInstanceId`): the page pairs projects by it, never by a project's name or id.
import type { ApprovalKind, ApprovalRule, DesktopApi } from "../../../../shared/ipc";
import {
  type PaAssistant, type PaChange, type PaConfig, type PaRequest, type PaView, type PaLifecycleInput,
  type PaLifecycleReceipt, type PaPermissionMode, type PaProjectRef, type PaRuntime, type PaRuntimePolicy,
  PA_AGENT_FEATURE, PA_CHANGED_EVENT, PA_NOTES_DELETE_FEATURE, PA_OWNER_VIEWS_FEATURE, PA_QUALIFIED_REFS_FEATURE, PA_READINESS_FEATURE,
  PA_RECURRING_FEATURE, PERSONAL_ASSISTANTS_FEATURE, PA_ATTENTION_FEATURE, RECURRING_SCHEDULES_FEATURE,
  PA_PROJECT_CREATION_FEATURE, PA_CALENDAR_SUBSCRIPTION_FEATURE, PA_PROFILE_ACCESS_ALL_FEATURE, PA_PARITY_DEFAULTS, PA_PARITY_FEATURE, paChange,
} from "../../../../shared/personalAssistants";
import {
  PA_OWNER_SETTINGS_CHANGED_EVENT, PA_OWNER_SETTINGS_FEATURE, type PaOwnerSettings,
  type PaOwnerSettingsSaveInput, PA_BRIEF_FEATURE, PA_FOLDERS_CHANGED_EVENT, PA_PROJECT_SCOPE_FEATURE,
  PA_REMINDERS_WRITE_FEATURE, PA_SCOPE_RULES_FEATURE, type PaProjectScope, type PaProjectScopeSaveInput,
  type PaProjectFolder, type PaProjectFoldersSaveInput, type PaScopeRule, PA_PROJECT_RULES_FEATURE,
  PA_CROSS_HOST_SCOPE_FEATURE,
} from "../../../../shared/personalAssistantsPhase1";
import type { MockCore, ModuleMock } from "../../dev/mockTypes";
import { PA_COMMUNICATIONS_FEATURE, PA_MESSAGE_WAKE_FEATURE } from "../../../../shared/paContacts";
import {
  QUERY, MODE, PA_CAL, READINESS, HOST_ZONE, PHASE1, PA_DEFAULT_RULES, PA_MARKERS, PA_RESULTS, RULES_FULL_ONCE,
  DEFAULT_RULES, XH, PA_RULES, PA_SCOPE, PA_SCOPE_PAGE, BUBBLES, PACREATE, PACHAT, PACHAT_TABLES, PAROLES, PA_OWNER_SETTINGS,
  PA_PARITY, PA_PARITY_LEGACY_HOST, scopePendingOnce, effectiveRoles, assistantRefs, CREATE_OPTIONS, capabilityDetails, Refusal,
} from "./mock.config";
import { type HostState, seats, localState, remoteState, PAGE, seqPage } from "./mock.state";
import { PA_COMM, commApi } from "./mock.contacts";
import { RULES_MOCK_FOLDER, mockProjectRules } from "./mock.projectRules";
import {
  requestNoticeThread, requestUpdateThread, paChatThread, paTablesThread, projectCreationThread, creationReceiptsApi,
} from "./mock.threads";
import { XH_WORK, XH_MAC, XH_NEW, mockCrossHost, crossHostThread } from "./mock.crossHost";
import { mockAgenda } from "./mock.agenda";
import { mockSchedules } from "./mock.schedules";

function mockPaApi(state: HostState, core: MockCore | null, paritySupported = PA_PARITY): Partial<DesktopApi> {
  const projectAssistant = (a: PaAssistant): PaAssistant => paritySupported
    ? { ...a, parity: a.parity ?? { ...PA_PARITY_DEFAULTS } }
    : a;
  const delay = () => new Promise<void>((r) => setTimeout(r, 120));
  // `?pa=r305` (with `?readstate`): the local host files waiting requests as 需要你 items of the assistant's agent.
  if (MODE === "r305" && core) core.paAttention.source(() => state.requests.flatMap((r) => {
    const sessionId = state.assistants.find((a) => a.id === r.assistantId)?.sessionId;
    return r.state === "awaitingOwner" && sessionId ? [{ sessionId, assistantId: r.assistantId, requestId: r.id, at: r.updatedAt }] : [];
  }));
  const find = (id: string) => {
    const a = state.assistants.find((x) => x.id === id);
    if (!a) throw new Refusal("assistant_not_found");
    return a;
  };
  // compatible normal-agent runtime: the first assistant (or one created here) runs as an agent; the others are the old kind.
  const runtimes = new Map<string, PaRuntime>();
  const agentRuntime = (a: PaAssistant, mode: PaPermissionMode, policy?: PaRuntimePolicy): PaRuntime => ({
    behavior: "agent", permissionMode: mode, workspace: `~/.cutex/personal-assistants/${a.coordinationProjectId}`,
    policy: policy ?? { version: 1, initialPermissionMode: mode, checkInFullAccess: false, authorizedWriteProjects: [] },
  });
  const runtimeOf = (a: PaAssistant): PaRuntime => {
    const known = runtimes.get(a.id);
    if (known) return structuredClone(known);
    const r: PaRuntime = a.id === state.assistants[0]?.id ? agentRuntime(a, "auto") : { behavior: "legacyRestricted", permissionMode: null, policy: null, workspace: null };
    runtimes.set(a.id, r);
    return structuredClone(r);
  };
  // Phase 1: rules, brief times, reminders added here.
  const rules = new Map<string, { revision: number; rules: PaScopeRule[] }>();
  const rulesOf = (a: PaAssistant) => {
    let r = rules.get(a.id);
    if (!r) {
      const wave = a.id === state.assistants[0]?.id && a.config.projectIds.includes("waveline");
      r = { revision: 1, rules: wave ? [{ id: "rule-wave", scope: { kind: "project", ref: { instanceId: a.config.homeInstanceId, projectId: "waveline" } }, role: "observe", note: "只看进度，先不替我发请求" }] : [] };
      rules.set(a.id, r);
    }
    return r;
  };
  const ruleSet = (a: PaAssistant) => {
    const r = rulesOf(a);
    return { revision: r.revision, rules: structuredClone(r.rules), effective: effectiveRoles(r.rules, assistantRefs(a)) };
  };
  // 项目范围 (`?paScope`): the first assistant manages every project but 「Reader」. The host side of the r301 contract:
  // exclude > include > the narrowest rule (folder > host > all; exclude wins at one rank); a folder rule takes its
  // members from the folder catalog this app writes (PUT project-folders); a folder the catalog lacks makes the scope
  // not ready and covers nothing.
  type ScopeSaved = Pick<PaProjectScope, "revision" | "rules" | "include" | "exclude">;
  const projectScopes = new Map<string, ScopeSaved>();
  let projectFolders: { revision: number; folders: PaProjectFolder[] } = PA_RULES
    ? { revision: 1, folders: [{ ...RULES_MOCK_FOLDER, members: ["demo", "ifm-ema"].map((projectId) => ({ instanceId: state.instance, projectId })) }] }
    : { revision: 0, folders: [] };
  let ownerSettings: PaOwnerSettings = { revision: 0, initialized: false, defaultAssistant: null, updatedAt: null };
  const defaultProjectScope = (a: PaAssistant): ScopeSaved => {
    const first = a.id === state.assistants[0]?.id;
    return first
      ? { revision: 1, rules: [{ id: "ps-all", scope: { kind: "all" }, effect: "include" }], include: [], exclude: [{ instanceId: a.config.homeInstanceId, projectId: "reader" }] }
      : { revision: 1, rules: [], include: assistantRefs(a), exclude: [] };
  };
  const projectScopeOf = (a: PaAssistant): PaProjectScope => {
    const cur = projectScopes.get(a.id) ?? defaultProjectScope(a);
    const key = (r: PaProjectRef) => `${r.instanceId}\n${r.projectId}`;
    const rank = { all: 0, host: 1, group: 2 } as const;
    const own = new Set(state.assistants.map((x) => x.coordinationProjectId));
    const folderOf = (id: string) => projectFolders.folders.find((f) => f.id === id);
    const unresolvedGroups = cur.rules.flatMap((r) => (r.scope.kind === "group" && !folderOf(r.scope.groupId) ? [r.scope.groupId] : []));
    const refs = (core?.projectRecords().projects?.projects ?? []).filter((p) => !own.has(p.project_id)).map((p) => ({ instanceId: state.instance, projectId: p.project_id }));
    const out = new Set(cur.exclude.map(key)), into = new Set(cur.include.map(key));
    const effective = unresolvedGroups.length ? [] : refs.filter((r) => {
      if (out.has(key(r))) return false;
      if (into.has(key(r))) return true;
      let best: (typeof cur.rules)[number] | null = null;
      for (const rule of cur.rules) {
        const s = rule.scope;
        const hit = s.kind === "all" || (s.kind === "host" && s.instanceId === r.instanceId) || (s.kind === "group" && !!folderOf(s.groupId)?.members.some((m) => key(m) === key(r)));
        if (!hit) continue;
        if (!best || rank[s.kind] > rank[best.scope.kind] || (rank[s.kind] === rank[best.scope.kind] && rule.effect === "exclude")) best = rule;
      }
      return best?.effect === "include";
    }).sort((x, y) => key(x).localeCompare(key(y)));
    const ready = unresolvedGroups.length === 0;
    const scopeRefreshPending = !!scopePendingOnce && !scopePendingOnce.has(a.id) && !!scopePendingOnce.add(a.id);
    return { ...structuredClone(cur), effective, nextCursor: null, ready, reason: ready ? null : "project_scope_group_unresolved", unresolvedGroups, scopeRefreshPending };
  };
  /** The first page as the host sends it; later pages: GET .../project-scope/effective (cursor = the next offset). */
  const firstPage = (s: PaProjectScope): PaProjectScope => ({ ...s, effective: s.effective.slice(0, PA_SCOPE_PAGE), nextCursor: s.effective.length > PA_SCOPE_PAGE ? `o${PA_SCOPE_PAGE}` : null });
  const effectivePage = (a: PaAssistant, cursor: string) => {
    const s = projectScopeOf(a);
    const from = Number(/^o(\d+)$/.exec(cursor)?.[1] ?? NaN);
    if (!Number.isFinite(from)) throw new Refusal("invalid_cursor");
    const end = from + PA_SCOPE_PAGE;
    return { items: s.effective.slice(from, end), nextCursor: s.effective.length > end ? `o${end}` : null, revision: s.revision, ready: s.ready, reason: s.reason };
  };
  /** r301 POST /{id}/archive | /restore: the record (its agent and project with it on a real host). */
  const lifecycleWrite = (id: string, body: PaLifecycleInput, archived: boolean): PaLifecycleReceipt => structuredClone(once(body.actionId, [id, archived, body.expectedRevision], () => {
    const a = find(id);
    if (a.revision !== body.expectedRevision) throw new Refusal("revision_conflict");
    a.lifecycle = archived ? "archived" : "active";
    a.revision += 1;
    audit(a, archived ? "archive" : "restore", body.actionId, null);
    changed(id, "assistant");
    return { assistantId: id, sessionId: a.sessionId, actionId: body.actionId, state: archived ? "archived" : "active", revision: a.revision, defaultInvalidationReason: archived ? "assistantArchived" : null };
  }));
  const availability = (a: PaAssistant) => (!a.enabled ? "disabled" : !a.sessionId ? "provisioning" : state.native.has(a.sessionId) ? "runtimeUnsupported" : "ready");
  const activeProfile = (a: PaAssistant) => (a.sessionId ? (state.profiles[a.sessionId] ?? a.config.profile) : null);
  const view = (a: PaAssistant): PaView => {
    const overlaps = state.assistants
      .filter((o) => o.id !== a.id && o.enabled)
      .flatMap((o) => o.config.projectIds.filter((p) => a.config.projectIds.includes(p)).map((projectId) => ({ assistantId: o.id, name: o.config.name, projectId })));
    return {
      assistant: structuredClone(projectAssistant(a)), overlaps, moreOverlaps: false, availability: availability(a), activeProfile: activeProfile(a),
      capabilities: { localDirectorRequests: true, agenda: true, requiresHandoffConfirmation: true, ownerOperationDelegation: false, recurringDirectorTemplates: MODE !== "r295", readOnlyCalendarSnapshot: MODE !== "r295", qualifiedProjectRefs: MODE !== "r295", crossHostProjectScope: false, ...(PA_MARKERS ? { passiveRequestMarkers: true } : {}), ...(PA_RESULTS ? { requestAcceptanceEvidence: true, requestReportOutcomes: true, requestVerification: true, requestStopReceipts: true, requestFollowup: true } : {}), ...(PAROLES ? { projectRoleAdministration: true } : {}), ...(paritySupported ? { paParityV1: true } : {}) },
      ...(READINESS ? { capabilityDetails: capabilityDetails(a, availability(a)), runtime: runtimeOf(a) } : {}),
    };
  };
  const audit = (a: PaAssistant, verb: string, actionId: string, detail: unknown) => {
    const rows = state.audit.get(a.id) ?? [];
    rows.unshift({ seq: ++state.seq, actor: "owner", actionId, verb, at: new Date().toISOString(), detail });
    state.audit.set(a.id, rows);
  };
  /** r296: a committed change is announced (r295 announces nothing). */
  const changed = (assistantId: string, area: string, requestId?: string) => {
    if (MODE === "r295" || !core) return;
    if (MODE === "r305" && area === "requests") { const s = state.assistants.find((a) => a.id === assistantId)?.sessionId; if (s) setTimeout(() => core.paAttention.changed(s), 30); }
    setTimeout(() => core.emitHost(PA_CHANGED_EVENT, { assistantId, areas: [area, "audit"], ...(requestId ? { requestId } : {}) }), 30);
  };
  /** cutex action replay: the same id with the same input answers the same; another input conflicts. */
  const once = <T>(actionId: string, input: unknown, run: () => T): T => {
    const digest = JSON.stringify(input);
    const prior = state.actions.get(actionId);
    if (prior !== undefined) {
      const [d, reply] = JSON.parse(prior) as [string, T];
      if (d !== digest) throw new Refusal("action_conflict");
      return reply;
    }
    const reply = run();
    state.actions.set(actionId, JSON.stringify([digest, reply]));
    return reply;
  };
  const request = (assistantId: string, id: string) => {
    const r = state.requests.find((x) => x.id === id && x.assistantId === assistantId);
    if (!r) throw new Refusal("request_not_found");
    return r;
  };
  const withSeq = (rows: readonly PaRequest[]) => rows.map((row) => ({ seq: state.requests.indexOf(row) + 1, row }));
  const context = { state, core, delay, find, changed, once };
  const agenda = mockAgenda(context);
  // r306 unified project rules (`?pa=rules306`, ./mock.projectRules).
  const projectRules = PA_RULES ? mockProjectRules({
    instance: state.instance, r307: MODE === "rules307" || XH, trusted: XH ? new Set([XH_WORK, XH_MAC, XH_NEW]) : undefined, assistants: () => state.assistants, folders: () => projectFolders, once, audit, changed, query: QUERY,
    refuse: (code) => { throw new Refusal(code); },
    projects: () => {
      const own = new Set(state.assistants.map((x) => x.coordinationProjectId));
      return (core?.projectRecords().projects?.projects ?? []).filter((p) => !own.has(p.project_id)).map((p) => ({ projectId: p.project_id, archived: p.lifecycle === "archived" || p.project_id === "vcc-2026" }));
    },
  }) : null;
  const crossHost = XH && core ? mockCrossHost(() => state.assistants, (code) => { throw new Refusal(code); }) : null;
  return {
    ...(crossHost ?? {}),
    // r311 owner view: the PAs helping a project (this host's assistants whose projects include it, plus one on another
    // host for cutex-desktop). `?projectAssistants=off`: an older host without the route (null: the block is hidden).
    async projectAssistingAssistants(projectId: string) {
      await delay();
      if (QUERY.get("projectAssistants") === "off") return null;
      const own = state.assistants.filter((a) => a.enabled && a.sessionId && a.config.projectIds.includes(projectId)).map((a, i) => ({
        projectId, sessionId: a.sessionId!, displayName: a.config.name, hostId: "HOST-A", online: i === 0 ? true : null,
        projectRole: a.grants.tier === "coordinator" ? "coordinate" as const : "confirmForYou" as const, requestableActions: ["sendRequest" as const, "leaveNote" as const],
      }));
      const remote = projectId === "desktop" ? [{ projectId, sessionId: "pa-work-remote", displayName: "工作助理", hostId: "workstation", online: false, projectRole: "confirmForYou" as const, requestableActions: ["leaveNote" as const] }] : [];
      return [...own, ...remote];
    },
    ...(projectRules ? Object.fromEntries(Object.entries(projectRules).filter(([k]) => k.startsWith("pa")).map(([k, f]) => [k, async (...args: never[]) => (await delay(), (f as (...a: never[]) => unknown)(...args))])) : {}),
    ...(READINESS ? {
      async paCreateOptions() {
        await delay();
        return { permissionModes: ["auto", "fullAccess"], defaultPermissionMode: "auto", homeInstanceId: state.instance, profiles: structuredClone(CREATE_OPTIONS), capabilities: { localDirectorRequests: true, agenda: true, requiresHandoffConfirmation: true, ownerOperationDelegation: false, recurringDirectorTemplates: true, readOnlyCalendarSnapshot: true, qualifiedProjectRefs: true, crossHostProjectScope: false }, observedAt: new Date().toISOString(), hostTimezone: HOST_ZONE,
          ...(PA_DEFAULT_RULES ? { approvalRules: { defaults: { ...DEFAULT_RULES }, expiry: { mode: "revoked" }, onlyCurrentProject: false, includeHighRiskVariants: false }, defaultProjectRole: PA_RULES ? "coordinate" : "confirmForYou" } : {}) };
      },
    } : {}),
    ...(PA_SCOPE ? {
      async paProjectScope(id: string) {
        await delay();
        return firstPage(projectScopeOf(find(id)));
      },
      async paProjectScopeEffective(id: string, cursor: string) {
        await delay();
        return effectivePage(find(id), cursor);
      },
      async paProjectScopeSave(id: string, body: PaProjectScopeSaveInput) {
        await delay();
        return structuredClone(once(body.actionId, [id, body.expectedRevision, body.rules, body.include, body.exclude], () => {
          const a = find(id);
          const cur = projectScopes.get(id) ?? defaultProjectScope(a);
          if (cur.revision !== body.expectedRevision) throw new Refusal("revision_conflict");
          projectScopes.set(id, { revision: cur.revision + 1, rules: structuredClone(body.rules), include: structuredClone(body.include), exclude: structuredClone(body.exclude) });
          audit(a, "configure", body.actionId, { projectScopeRules: body.rules.length });
          changed(id, "projectScope");
          return firstPage(projectScopeOf(a));
        }));
      },
      async paArchive(id: string, body: PaLifecycleInput) { await delay(); return lifecycleWrite(id, body, true); },
      async paRestore(id: string, body: PaLifecycleInput) { await delay(); return lifecycleWrite(id, body, false); },
      async paOwnerSettings() {
        await delay();
        return structuredClone(ownerSettings);
      },
      async paOwnerSettingsSave(body: PaOwnerSettingsSaveInput) {
        await delay();
        return structuredClone(once(body.actionId, [body.expectedRevision, body.defaultAssistant], () => {
          if (ownerSettings.revision !== body.expectedRevision) throw new Refusal("revision_conflict");
          ownerSettings = { revision: ownerSettings.revision + 1, initialized: true, defaultAssistant: structuredClone(body.defaultAssistant), updatedAt: new Date().toISOString() };
          const revision = ownerSettings.revision;
          if (core) setTimeout(() => core.emitHost(PA_OWNER_SETTINGS_CHANGED_EVENT, { revision, areas: ["defaultAssistant"] }), 30);
          return ownerSettings;
        }));
      },
      async paProjectFolders() {
        await delay();
        return structuredClone(projectFolders);
      },
      async paProjectFoldersSave(body: PaProjectFoldersSaveInput) {
        await delay();
        return structuredClone(once(body.actionId, [body.expectedRevision, body.folders], () => {
          if (projectFolders.revision !== body.expectedRevision) throw new Refusal("revision_conflict");
          projectFolders = { revision: projectFolders.revision + 1, folders: structuredClone(body.folders) };
          const revision = projectFolders.revision;
          if (core) setTimeout(() => core.emitHost(PA_FOLDERS_CHANGED_EVENT, { revision }), 30);
          return projectFolders;
        }));
      },
    } : {}),
    ...(PHASE1 ? {
      async paScopeRules(id: string) {
        await delay();
        return ruleSet(find(id));
      },
      async paScopeRulesSave(id: string, body: { actionId: string; expectedRevision: number; rules: PaScopeRule[] }) {
        await delay();
        return structuredClone(once(body.actionId, [id, body.expectedRevision, body.rules], () => {
          const a = find(id);
          const r = rulesOf(a);
          if (r.revision !== body.expectedRevision) throw new Refusal("revision_conflict");
          rules.set(id, { revision: r.revision + 1, rules: structuredClone(body.rules) });
          audit(a, "configure", body.actionId, { scopeRules: body.rules.length });
          changed(id, "assistant");
          return ruleSet(a);
        }));
      },
      paBrief: agenda.paBrief,
      paBriefSchedule: agenda.paBriefSchedule,
      paReminderCreate: agenda.paReminderCreate,
    } : {}),
    async paList() {
      await delay();
      const status = MODE === "r295" ? null : Object.fromEntries(state.assistants.map((a) => [a.id, { availability: availability(a), activeProfile: activeProfile(a), ...(READINESS ? { capabilityDetails: capabilityDetails(a, availability(a)), runtime: runtimeOf(a) } : {}) }]));
      return { homeInstanceId: state.instance, items: structuredClone(state.assistants.map(projectAssistant)), status, nextCursor: null };
    },
    async paGet(id) {
      await delay();
      return view(find(id));
    },
    async paCreate({ actionId, config, permissionMode, approvalRules, projectCreation }) {
      await delay();
      if (RULES_FULL_ONCE && !RULES_FULL_ONCE.has(actionId)) {
        RULES_FULL_ONCE.add(actionId);
        throw new Refusal("approval_rules_full", "The host's auto-approval rule store is full.");
      }
      const reply = once(actionId, [config, permissionMode ?? null, approvalRules ?? null, projectCreation ?? null], () => {
        // r303: rules are written before binding (source paCreationDefault); the preview only logs what they would be.
        const kinds = Object.entries({ ...DEFAULT_RULES, ...approvalRules }).filter(([, on]) => on).map(([k]) => k);
        if (config.homeInstanceId !== state.instance) throw new Refusal("home_instance_mismatch");
        const id = `pa-${Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32)}`;
        const session = `${id}-session`;
        const a: PaAssistant = { id, revision: 2, config: structuredClone(config as PaConfig), grants: { tier: "coordinator", operations: [], fullOwner: false }, coordinationProjectId: `pa-${id.slice(3, 9)}`, sessionId: session, enabled: true };
        // project-workspace-root: the policy chosen in the form, anchored like a projectCreation change.
        if (projectCreation) {
          if ([...projectCreation.allowedWorkspaceRoots, projectCreation.defaultProjectRoot ?? ""].some((p) => /missing/i.test(p))) throw new Refusal("invalid_workspace_root", "workspace root does not exist");
          apply(a, { kind: "projectCreation", policy: projectCreation });
        }
        state.assistants.push(a);
        state.profiles[session] = config.profile;
        if (config.profile === "codex") state.native.add(session);
        state.calendars.set(id, { revision: 0, source: null, observedAt: null, events: [] });
        if (READINESS) runtimes.set(id, agentRuntime(a, permissionMode ?? "auto"));
        audit(a, "create", actionId, { state: "provisioning" });
        changed(id, "assistant");
        if (!PA_DEFAULT_RULES) return view(a);
        const now = new Date().toISOString();
        const rules: ApprovalRule[] = kinds.map((kind, i) => ({ ruleId: `rule-${id.slice(3, 11)}-${i}`, revision: 1, enabled: true, subject: { type: "agent", cutexSessionId: session, displayName: config.name }, projectId: null, kinds: [kind as ApprovalKind], constraints: {}, expiry: { mode: "revoked" }, highRiskKindsExplicit: [], createdAt: now, updatedAt: now, createdBy: "paCreationDefault", lastMatchedAt: null, expired: false }));
        return { ...view(a), approvalRules: { revision: 100 + state.assistants.length, rules } };
      });
      return structuredClone(reply);
    },
    async paUpdate(id, { actionId, expectedRevision, change }) {
      await delay();
      return structuredClone(
        once(actionId, [id, expectedRevision, change], () => {
          const a = find(id);
          if (a.revision !== expectedRevision) throw new Refusal("revision_conflict");
          if (change.kind === "grants" && change.grants.fullOwner && !a.grants.fullOwner) throw new Refusal("full_owner_native_confirmation_required", "Granting full owner access requires native owner confirmation, which this host does not support yet.");
          if (change.kind === "scopedSettings" && change.projectRefs.some((r) => r.instanceId !== state.instance)) throw new Refusal("destination_scope_required");
          if (change.kind === "runtime" && !READINESS) throw new Refusal("unsupported_change");
          if (change.kind === "name" && !PA_SCOPE) throw new Refusal("unsupported_change");
          if (change.kind === "projectCreation" && !PACREATE) throw new Refusal("unsupported_change");
          if (change.kind === "projectRoles" && !PAROLES) throw new Refusal("unsupported_change");
          if (change.kind === "parity" && !paritySupported) throw new Refusal("unsupported_change");
          // A folder whose name says it is gone stands for one cutex cannot anchor.
          if (change.kind === "projectCreation" && [...change.policy.allowedWorkspaceRoots, change.policy.defaultProjectRoot ?? ""].some((p) => /missing/i.test(p))) throw new Refusal("invalid_workspace_root", "workspace root does not exist");
          const before = structuredClone(projectAssistant(a));
          const beforeRuntime = runtimeOf(a);
          if (change.kind === "runtime") runtimes.set(id, agentRuntime(a, change.policy.initialPermissionMode, change.policy));
          else apply(a, change.kind === "parity" ? paChange(change) : change);
          a.revision += 1;
          audit(a, "configure", actionId, change.kind === "runtime" ? { before: beforeRuntime.policy, after: change.policy } : { before: pick(before, change), after: pick(a, change) });
          changed(id, "assistant");
          return view(a);
        }),
      );
    },
    paAgenda: agenda.paAgenda,
    async paAudit(id, q = {}) {
      await delay();
      find(id);
      const rows = (state.audit.get(id) ?? []).filter((r) => q.cursor == null || r.seq < q.cursor);
      const page = rows.slice(0, q.limit ?? 50);
      return { items: structuredClone(page), nextCursor: page.length && rows.length > page.length ? page[page.length - 1]!.seq : null };
    },
    async paRequests(id, q = {}) {
      await delay();
      find(id);
      return seqPage(withSeq(state.requests.filter((r) => r.assistantId === id && (!q.state || r.state === q.state))), q.cursor, q.limit);
    },
    async paOwnerRequests(q) {
      await delay();
      if (q.project && q.project.instanceId !== state.instance) throw new Refusal("destination_scope_required");
      return seqPage(
        withSeq(state.requests.filter((r) => (!q.project || r.projectId === q.project.projectId) && (!q.directorSessionId || r.director.sessionId === q.directorSessionId) && (q.directorEpoch === undefined || r.director.epoch === q.directorEpoch) && (!q.state || r.state === q.state))),
        q.cursor,
        q.limit,
      );
    },
    async paRequest(id, requestId) {
      await delay();
      const a = find(id);
      const r = request(id, requestId);
      const current = seats(core)[r.projectId] ?? null;
      const changedSeat = JSON.stringify(current) !== JSON.stringify(r.director);
      const open = r.state === "awaitingOwner" || r.state === "queued";
      return {
        request: structuredClone(r), currentDirector: current, currentAssistantRevision: a.revision,
        projectIssue: current ? null : "project_not_found",
        needsReview: open ? changedSeat || !a.enabled || !a.config.projectIds.includes(r.projectId) : (r.state === "accepted" || r.state === "clarification") && changedSeat,
      };
    },
    async paConfirm(id, requestId, { actionId, expectedRevision, director }) {
      await delay();
      return structuredClone(
        once(actionId, [id, requestId, expectedRevision, director], () => {
          const a = find(id);
          const r = request(id, requestId);
          if (r.revision !== expectedRevision) throw new Refusal("revision_conflict");
          if (r.state !== "awaitingOwner") throw new Refusal("invalid_transition");
          const current = seats(core)[r.projectId];
          if (!current?.sessionId) throw new Refusal("director_missing");
          if (JSON.stringify(current) !== JSON.stringify(director)) throw new Refusal("director_changed");
          Object.assign(r, { state: "queued", revision: r.revision + 1, director: current, assistantRevision: a.revision, updatedAt: new Date().toISOString() });
          audit(a, "confirm", actionId, { requestId, director: current });
          changed(id, "requests", requestId);
          return r;
        }),
      );
    },
    async paCancel(id, requestId, { actionId, expectedRevision }) {
      await delay();
      return structuredClone(
        once(actionId, [id, requestId, expectedRevision], () => {
          const a = find(id);
          const r = request(id, requestId);
          if (r.revision !== expectedRevision) throw new Refusal("revision_conflict");
          // r303: an accepted request (or one waiting for clarification) only records a stop for its Director; the state
          // stays until the receipt. Others are cancelled at once.
          if (PA_RESULTS && (r.state === "accepted" || r.state === "clarification")) {
            if (r.stopRequested && !r.stopReceipt) throw new Refusal("request_stop_pending");
            Object.assign(r, { revision: r.revision + 1, stopRequested: { requestedAt: new Date().toISOString(), source: { origin: "owner", actor: "owner", actionId }, ...(r.director.sessionId ? { recipient: { ...r.director } } : {}) } });
          } else Object.assign(r, { state: "cancelled", revision: r.revision + 1, updatedAt: new Date().toISOString() });
          audit(a, "cancel", actionId, { requestId });
          changed(id, "requests", requestId);
          return r;
        }),
      );
    },
    async paNotes(id, q = {}) {
      await delay();
      find(id);
      const rows = (state.notes.get(id) ?? []).filter((n) => !q.q || n.key.includes(q.q) || n.content.includes(q.q)).sort((a, b) => a.key.localeCompare(b.key));
      const from = rows.filter((n) => !q.cursor || n.key > q.cursor);
      const page = from.slice(0, q.limit ?? PAGE);
      return { items: structuredClone(page), nextCursor: from.length > page.length ? page[page.length - 1]!.key : null };
    },
    // personal-assistants-notes-delete-v1: one entry at the revision shown; another revision is a conflict.
    async paNoteDelete(id, { actionId, key, expectedRevision }) {
      await delay();
      const a = find(id);
      return once(actionId, { id, key, expectedRevision }, () => {
        const rows = state.notes.get(id) ?? [];
        const row = rows.find((n) => n.key === key);
        if (!row) throw new Refusal("note_not_found");
        if (row.revision !== expectedRevision) throw new Refusal("revision_conflict");
        state.notes.set(id, rows.filter((n) => n.key !== key));
        audit(a, "memoryDelete", actionId, { key, revision: expectedRevision });
        changed(id, "notes");
        return { key, revision: expectedRevision, deleted: true };
      });
    },
    ...mockSchedules(context),
  };
}

function apply(a: PaAssistant, change: PaChange): void {
  // chat-bubbles-v1 (module chat-bubbles): the assistant's bubble.
  if (change.kind === "chatBubble") a.config.chatBubble = change.chatBubble;
  else if (change.kind === "settings") Object.assign(a.config, { name: change.name, projectIds: [...change.projectIds] });
  else if (change.kind === "scopedSettings") Object.assign(a.config, { name: change.name, projectIds: change.projectRefs.map((r) => r.projectId).sort(), projectRefs: structuredClone(change.projectRefs) });
  else if (change.kind === "grants") a.grants = structuredClone(change.grants);
  else if (change.kind === "enabled") a.enabled = change.enabled;
  else if (change.kind === "name") a.config.name = change.name;
  else if (change.kind === "parity") a.parity = structuredClone(change.parity);
  else if (change.kind === "projectRoles") {
    if (change.autoConfirm) a.autoConfirmProjectRoleChanges = true;
    else delete a.autoConfirmProjectRoleChanges;
  }
  else if (change.kind === "profileAccess") a.profileAccess = { mode: "selected", profileIds: [...change.policy.profileIds] };
  else if (change.kind === "profileAccessAll") {
    if (change.excludedProfileIds.length) a.profileAccess = { mode: "all", excludedProfileIds: [...change.excludedProfileIds] };
    else delete a.profileAccess;
  }
  else if (change.kind === "projectCreation") {
    const anchor = (path: string) => ({ path, identity: `dir-${path.length.toString(16)}` });
    a.projectCreation = { autoConfirm: change.policy.autoConfirm, allowedWorkspaceRoots: change.policy.allowedWorkspaceRoots.map(anchor), ...(change.policy.defaultProjectRoot ? { defaultProjectRoot: anchor(change.policy.defaultProjectRoot) } : {}) };
  }
}
function pick(a: PaAssistant, change: PaChange): unknown {
  if (change.kind === "chatBubble") return { chatBubble: a.config.chatBubble ?? null };
  if (change.kind === "settings" || change.kind === "scopedSettings") return { name: a.config.name, projectIds: a.config.projectIds };
  if (change.kind === "grants") return a.grants;
  if (change.kind === "parity") return a.parity;
  if (change.kind === "runtime") return change.policy;
  if (change.kind === "name") return { name: a.config.name };
  if (change.kind === "projectCreation") return a.projectCreation ?? null;
  if (change.kind === "projectRoles") return { autoConfirm: a.autoConfirmProjectRoleChanges === true };
  if (change.kind === "profileAccess" || change.kind === "profileAccessAll") return a.profileAccess ?? { mode: "all", excludedProfileIds: [] };
  return { enabled: a.enabled };
}

export const mock: ModuleMock = {
  api: (core) => {
    const state = localState(core);
    return { ...mockPaApi(state, core), ...commApi(state), ...(PACREATE ? creationReceiptsApi(core) : {}) };
  },
  remote: (hostId) => {
    const state = remoteState(hostId);
    return { ...mockPaApi(state, null, PA_PARITY && hostId !== PA_PARITY_LEGACY_HOST), ...commApi(state) };
  },
  thread: (sessionId) => (PACHAT_TABLES && sessionId === "kai" ? paTablesThread() : PACHAT && sessionId === "kai" ? paChatThread() : XH && sessionId === "kai" ? crossHostThread() : PACREATE && sessionId === "kai" ? projectCreationThread() : !BUBBLES ? null : sessionId === "eva" ? requestNoticeThread() : sessionId === "kai" ? requestUpdateThread() : null),
  start: (core) => {
    if (!BUBBLES) return;
    const announce = () => core.emitCutex("eva", "cutex/userInput/routeAccepted", { clientUserMessageId: "pab-mina-1", actingUser: { id: "u-mina", name: "Mina" } });
    announce();
    setTimeout(announce, 1500);
  },
  features: { new: MODE === "r295" ? [PERSONAL_ASSISTANTS_FEATURE] : [PERSONAL_ASSISTANTS_FEATURE, PA_RECURRING_FEATURE, RECURRING_SCHEDULES_FEATURE, PA_QUALIFIED_REFS_FEATURE, PA_OWNER_VIEWS_FEATURE, ...(QUERY.get("paNotesDelete") === "off" ? [] : [PA_NOTES_DELETE_FEATURE]), ...(MODE === "r305" ? [PA_ATTENTION_FEATURE] : []), ...(READINESS ? [PA_READINESS_FEATURE, PA_AGENT_FEATURE] : []), ...(PA_PARITY ? [PA_PARITY_FEATURE] : []), ...(PHASE1 ? [PA_SCOPE_RULES_FEATURE, PA_BRIEF_FEATURE, PA_REMINDERS_WRITE_FEATURE] : []), ...(PA_SCOPE ? [PA_PROJECT_SCOPE_FEATURE] : []), ...(PA_OWNER_SETTINGS ? [PA_OWNER_SETTINGS_FEATURE] : []), ...(PA_RULES ? [PA_PROJECT_RULES_FEATURE] : []), ...(XH ? [PA_CROSS_HOST_SCOPE_FEATURE] : []), ...(PACREATE ? [PA_PROJECT_CREATION_FEATURE] : []), ...(PA_COMM === "off" ? [] : [PA_COMMUNICATIONS_FEATURE]), ...(PA_COMM === "off" || QUERY.get("paWake") === "off" ? [] : [PA_MESSAGE_WAKE_FEATURE]), ...(MODE === "r295" || PA_CAL === "old" ? [] : [PA_CALENDAR_SUBSCRIPTION_FEATURE]), ...(MODE === "r295" || QUERY.get("paQuota") === "off" ? [] : [PA_PROFILE_ACCESS_ALL_FEATURE])] },
};
