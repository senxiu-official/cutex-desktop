// cutex's own tools that have no row family of their own (owner 2026-12-09: 「用了 pa_project_activity_read」,
// 「调用工具 agent_resume」). One table for the desktop timeline (renderer lib/taskRows verb "cutex", components/TaskRows),
// a personal assistant's chat line (renderer lib/paChat) and the phone's agent / PA chat (cutex-mobile chat/cutexTools,
// chat/paChatSteps): words with the agent, the project and a plain name in place, a short result, the raw arguments and
// result on expand. The tool list comes from cutex agent_bus/tool_policy.rs CUTEX_TOOL_RULES (r325); a tool missing here
// keeps the generic row with its raw name. Word ids: taskrow.cutex.<key> / taskrow.cutex.sum.<key> (each app words them
// in its own catalog under its own prefix); the icon: ui-icons EVENT_ICONS[call.event].

/** The ui-icons EVENT_ICONS kind a call's row wears (a subset of EventIconKind; cutex-client has no icon dependency). */
export type CutexCallEvent = "task" | "agentCreate" | "read" | "delegationState" | "delegation" | "artifact" | "message" | "alarm" | "service" | "note" | "agentArchive";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);
const SESSION = /^cutex\.[0-9a-f-]{6,}$|^cutex\.…[0-9a-f]{6,}$/i;

export interface CutexToolSummary { key: string; vars?: Record<string, string | number> }
/** One call, as the row shows it. `who` / `project` / `name` fill the words' slots. */
export interface CutexToolCall {
  tool: string;
  key: string;
  event: CutexCallEvent;
  who: { id: string | null; name: string | null } | null;
  project: string | null;
  name: string | null;
  summary: CutexToolSummary | null;
  /** The words' full key when they are another row's (a personal assistant's chat line reusing an existing row's
   *  words, lib/paChat); otherwise taskrow.cutex.<key>. */
  fullKey?: string;
}

interface Spec {
  /** taskrow.cutex.<key>, or a function picking the key from the arguments (an operation, a target present or not). */
  key: string | ((a: Obj, r: Obj | null) => string);
  event: CutexCallEvent;
  /** Argument names that name an agent (a session id or a name), first present wins; or a function for a nested one. */
  who?: readonly string[] | ((a: Obj) => string | null);
  /** Argument names that hold a project id, or a function for a nested one. */
  project?: readonly string[] | ((a: Obj) => string | null);
  /** The plain target (a service slug, a workflow, a file, a tool). */
  name?: (a: Obj, r: Obj | null) => string | null;
  /** A short result line; only a count or what the call did, never a restatement of the words. */
  summary?: (a: Obj, r: Obj | null) => CutexToolSummary | null;
}

const first = (a: Obj, keys: readonly string[] | undefined): string | null => {
  for (const k of keys ?? []) { const v = str(a[k]); if (v) return v; }
  return null;
};
const pick = (a: Obj, from: Spec["who"]): string | null => (typeof from === "function" ? from(a) : first(a, from));
const quote = (v: unknown) => (str(v) ? `“${str(v)}”` : null);
/** A service by its display name (the call's, else the one cutex returned), else its slug. */
const service = (a: Obj, r: Obj | null) => str(a.display_name) ?? str(obj(r?.service)?.displayName) ?? str(a.slug) ?? str(r?.slug);
const workflowName = (a: Obj, r: Obj | null) => str(a.name) ?? str(r?.name) ?? str(a.run_id) ?? str(r?.run_id);
// r337 (cutex agent_bus/mcp_account.rs): agent-facing tools say account — account_list, pa_account_*, `accountId` in, `accountName`
// / `currentAccountName` out. History keeps the older spelling, so both are read.
const profile = (a: Obj, r: Obj | null) => str(r?.accountName) ?? str(r?.profileName) ?? str(a.accountId) ?? str(a.profileId);
const currentProfile = (a: Obj, r: Obj | null) => str(r?.currentAccountName) ?? str(r?.currentProfileName) ?? str(a.accountId) ?? str(a.profileId);

/** project_request's words by `op` (and `decision` for a reply); an op this version does not know: projectRequest. */
const PROJECT_REQUEST_KEY: Readonly<Record<string, string>> = {
  submit: "requestSubmit",
  list: "requestList",
  supplement: "requestSupplement",
  withdraw: "requestWithdraw",
  "respond.answer": "requestAnswer",
  "respond.decline": "requestDecline",
  "respond.clarify": "requestClarify",
  "respond.coordinate": "requestCoordinate",
};

const SPECS: Readonly<Record<string, Spec>> = {
  // ── agents and members ({{director}} tools) ──
  agent_pause: { key: "agentPause", event: "task", who: ["target"] },
  agent_resume: { key: "agentResume", event: "task", who: ["target"] },
  agent_restore: { key: "agentRestore", event: "agentCreate", who: ["cutex_session_id"] },
  agent_name_history: { key: (a) => (first(a, ["target"]) ? "nameHistory" : "nameHistorySelf"), event: "read", who: ["target"] },
  member_settings: { key: (a) => (a.scope !== undefined ? "memberScope" : "memberSettings"), event: "task", who: ["target"] },
  member_replace: { key: "memberReplace", event: "agentCreate", who: ["predecessor_cutex_session_id"] },
  profile_list: { key: "profileList", event: "read" },
  account_list: { key: "profileList", event: "read" },
  // ── delegations ──
  delegation_notices_read: { key: "noticesRead", event: "delegationState" },
  delegation_deliver: { key: "delegationDeliver", event: "delegation", name: (a) => str(a.delegation) },
  delegation_routing: { key: (a) => (/^(read|read_run_control|lookup_action)$/.test(str(a.operation) ?? "") ? "delegationRoutingRead" : "delegationRouting"), event: "delegation", project: ["project_id"] },
  director_handover_review: { key: (a) => (str(a.decision) === "discard" ? "handoverDiscard" : "handoverAccept"), event: "delegation" },
  director_start_review: { key: (a) => (str(a.decision) === "discard" ? "startDiscard" : "startAccept"), event: "delegation" },
  director_start_read: { key: "startRead", event: "read" },
  director_contact_receipt: { key: "contactReceipt", event: "read" },
  director_request_stop_ack: { key: "requestStopAck", event: "delegationState" },
  // 成员请示 (cutex project-member-requests): a member asks / adds / withdraws, the Director replies; a refusal is the
  // usual `ok: false` envelope.
  project_request: {
    key: (a) => {
      const op = str(a.op) === "respond" ? `respond.${str(a.decision) ?? ""}` : str(a.op) ?? "";
      return Object.prototype.hasOwnProperty.call(PROJECT_REQUEST_KEY, op) ? PROJECT_REQUEST_KEY[op]! : "projectRequest";
    },
    event: "delegation", project: ["projectId"], name: (a, r) => str(a.requestId) ?? str(r?.requestId),
  },
  // ── artifacts, grants, workflows ──
  artifact_list: { key: (a) => (str(a.scope) === "mine" ? "artifactListMine" : "artifactList"), event: "artifact", name: (a) => quote(a.q) },
  mention_grant_list: { key: "grantList", event: "read" },
  mention_grant_reshare: { key: "grantReshare", event: "message", who: (a) => str(obj(a.target)?.session_id) },
  workflow_start: { key: "workflowStart", event: "task", name: (a) => str(a.name) },
  workflow_read: { key: "workflowRead", event: "read", name: workflowName },
  workflow_list: { key: "workflowList", event: "read" },
  workflow_stop: { key: "workflowStop", event: "task", name: workflowName },
  // ── alarms and schedules ──
  alarm_list: { key: "alarmList", event: "alarm" },
  alarm_cancel: { key: "alarmCancel", event: "alarm", name: (a, r) => str(r?.message) ?? str(a.alarm_id) },
  schedule_list: { key: "scheduleList", event: "alarm" },
  // ── services ──
  service_register: { key: "serviceRegister", event: "service", name: service },
  service_update: { key: "serviceUpdate", event: "service", name: service },
  service_restart: { key: "serviceRestart", event: "service", name: service },
  service_stop: { key: "serviceStop", event: "service", name: service },
  service_touch: { key: "serviceTouch", event: "service", name: service },
  service_unregister: { key: "serviceUnregister", event: "service", name: service },
  service_list: { key: "serviceList", event: "service" },
  // ── the owner's side, the web ──
  owner_pins: { key: "ownerPins", event: "note" },
  // 主人变量 (cutex ownerVariables): read-only; named keys, or a list of what is set for the agent.
  owner_variable: { key: (a) => ((list(a.keys) ?? []).length ? "ownerVariableRead" : "ownerVariableList"), event: "read", name: (a) => variableKeys(a) },
  web_search: { key: "webSearch", event: "read", name: (a) => quote(a.query) },
  registered_mcp: {
    key: (a) => (str(a.operation) === "set" ? (a.enabled === false ? "registeredMcpOff" : "registeredMcpOn") : "registeredMcpList"), event: "task",
    who: ["targetSessionId"], name: (a) => str(a.serviceId),
  },
  browser_identities: { key: "browserIdentities", event: "read" },
  // ── personal assistants (pa_*; the read / request / memory ones already have chat words in lib/paChat) ──
  pa_project_activity_read: {
    key: (a) => (paProjects(a).length === 1 ? "projectActivity" : "projectActivityAll"), event: "read",
    // Some projects could not be read (outside the assistant's scope, an old host): say how many.
    summary: (_a, r) => { const n = (list(r?.items) ?? []).filter((i) => str(obj(i)?.error)).length; return n ? { key: "unreadable", vars: { n } } : null; },
  },
  pa_director_runtime: { key: (a) => `directorRuntime.${str(a.change) === "offline" || str(a.change) === "restart" ? str(a.change) : "online"}`, event: "task", project: (a) => str(obj(a.projectRef)?.projectId) },
  pa_standalone_search: { key: "standaloneSearch", event: "read", name: (a) => quote(obj(a.filter)?.query) },
  pa_standalone_preview: { key: (a) => (targets(a).length === 1 ? "standalonePreview" : "standalonePreviewMany"), event: "read", who: (a) => (targets(a).length === 1 ? targets(a)[0]! : null), name: (a) => String(targets(a).length) },
  pa_standalone_archive: { key: (a) => (str(a.operation) === "restore" ? "standaloneRestore" : "standaloneArchive"), event: "agentArchive", who: (a) => str(obj(a.target)?.sessionId) },
  pa_standalone_batch: { key: (a) => `standaloneBatch.${str(a.operation) === "restore" ? "restore" : str(a.operation) === "deleteArchived" ? "delete" : "archive"}`, event: "agentArchive", name: (a) => String(targets(a).length) },
  pa_profile_quota: { key: "profileQuota", event: "read", name: profile },
  pa_profile_suggest: { key: "profileSuggest", event: "read", name: currentProfile },
  pa_account_quota: { key: "profileQuota", event: "read", name: profile },
  pa_account_suggest: { key: "profileSuggest", event: "read", name: currentProfile },
  pa_reset_credit_list: { key: "resetCreditList", event: "read", name: profile },
  pa_reset_credit_request: { key: "resetCreditRequest", event: "task", name: profile },
};

/** The keys an owner_variable call reads: up to three, then 「…」. */
function variableKeys(a: Obj): string | null {
  const keys = (list(a.keys) ?? []).flatMap((k) => str(k) ?? []);
  return keys.length ? keys.slice(0, 3).join(", ") + (keys.length > 3 ? ", …" : "") : null;
}
/** The projects a pa_project_activity_read call names (`items[].projectRef.projectId`). */
function paProjects(a: Obj): string[] {
  return (list(a.items) ?? []).flatMap((i) => str(obj(obj(i)?.projectRef)?.projectId) ?? []);
}
/** The agents a pa_standalone_preview / _batch call names (`targets[]`: a target or `{target}`). */
function targets(a: Obj): string[] {
  return (list(a.targets) ?? []).flatMap((t) => str(obj(t)?.sessionId) ?? str(obj(obj(t)?.target)?.sessionId) ?? []);
}

/** The words key of a call (the table own keys; never a value the host sent). */
export const callWordsKey = (call: CutexToolCall): string => call.fullKey ?? "taskrow.cutex." + call.key;
/** The key of a call short result line. */
export const callSummaryKey = (summary: CutexToolSummary): string => "taskrow.cutex.sum." + summary.key;

export function hasCutexToolRow(tool: string): boolean {
  return Object.prototype.hasOwnProperty.call(SPECS, tool);
}

/** The session a name resolved to, as the result says it: agent_name_history `cutexSessionId`, member_settings
 *  `targetSessionId`, agent_pause / agent_resume `target`. Only a session id counts. */
function answeredSession(r: Obj | null): string | null {
  for (const key of ["cutexSessionId", "targetSessionId", "cutex_session_id", "target"]) {
    const v = str(r?.[key]);
    if (v && SESSION.test(v)) return v;
  }
  return null;
}

/** The tools this table covers (tests, inventory). */
export const cutexToolRowNames = (): readonly string[] => Object.keys(SPECS);

/** A call of a covered cutex tool as the row shows it; null for any other tool. */
export function cutexToolCall(tool: string, a: Obj, r: Obj | null): CutexToolCall | null {
  const spec = hasCutexToolRow(tool) ? SPECS[tool]! : null;
  if (!spec) return null;
  const ref = pick(a, spec.who);
  // A session id, with the name cutex answered when it did (agent_pause / agent_resume); else a formal name, with the
  // session id the result gave for it (owner 2026-12-11: the row then shows the agent's current name and avatar).
  const who = ref ? (SESSION.test(ref) ? { id: ref, name: str(r?.name) } : { id: answeredSession(r), name: ref }) : null;
  const project = tool === "pa_project_activity_read" ? (paProjects(a).length === 1 ? paProjects(a)[0]! : null) : pick(a, spec.project);
  let summary: CutexToolSummary | null = null;
  try { summary = spec.summary?.(a, r) ?? null; } catch { summary = null; }
  return {
    tool,
    key: typeof spec.key === "function" ? spec.key(a, r) : spec.key,
    event: spec.event,
    who,
    project,
    name: safe(() => spec.name?.(a, r) ?? null),
    summary,
  };
}

function safe<T>(f: () => T | null): T | null {
  try { return f(); } catch { return null; }
}

/**
 * A tool row's words with its targets put in: `{who}` / `{project}` / `{name}` from `slots`; a slot with nothing
 * to show goes with the space around it (「查看了 {who}」 without a who → 「查看了」).
 */
export function fillToolPhrase(template: string, slots: { who?: string | null; project?: string | null; name?: string | null }): string {
  return template
    .replace(/\s*\{(who|project|name)\}\s*/g, (m, k: "who" | "project" | "name") => {
      const v = slots[k];
      return v ? m.replace(`{${k}}`, v) : m.startsWith(" ") && m.endsWith(" ") ? " " : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** ToolSearch `select:mcp__cutex__agent_resume,Read` → ["agent_resume", "Read"] (the server prefix dropped); null for a search. */
export function loadedTools(query: string): string[] | null {
  if (!query.startsWith("select:")) return null;
  return query.slice("select:".length).split(",").map((name) => name.trim().replace(/^mcp__.+?__/, "")).filter(Boolean);
}

/** agent_list's online / offline counts: `agents_total` − `agents_offline`, else the listed agents' statuses; null without either. */
export function agentListPresence(result: Record<string, unknown> | null | undefined): { online: number; offline: number } | null {
  const total = result?.agents_total, offline = result?.agents_offline;
  if (typeof total === "number" && typeof offline === "number" && total >= offline && offline >= 0) return { online: total - offline, offline };
  if (!Array.isArray(result?.agents)) return null;
  const agents = result.agents as unknown[];
  const off = agents.filter((x) => obj(x)?.status === "offline").length;
  return { online: agents.length - off, offline: off };
}

/** agent_list narrowed by `name` / `project`, and whether it asked for the directory (sections). */
export function agentListQuery(a: Record<string, unknown>): { name: string | null; project: string | null; directory: boolean } {
  const sections = Array.isArray(a.sections) ? a.sections : null;
  return { name: str(a.name), project: str(a.project), directory: !sections || sections.includes("directory") || sections.includes("agents") };
}
