import type { PaAssistant, PaProjectRef, PaCapabilityDetails } from "../../../../shared/personalAssistants";
import type { PaScope, PaScopeRule } from "../../../../shared/personalAssistantsPhase1";

export const QUERY = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
export const MODE = QUERY.get("pa") ?? "";
export const PA_PARITY = !["r295", "r296", "r305"].includes(MODE) && QUERY.get("paParity") !== "old";
/** With ?paParity=mixed&paCreated, the workstation's assistant is on an older host. */
export const PA_PARITY_LEGACY_HOST = QUERY.get("paParity") === "mixed" ? "ssh-7a3f01c2" : null;
/**
 * `?paCal=ok|error|none|old`: the calendar subscription (cutex `pa-calendar-subscription`) — synced (ANU Outlook, 23
 * events, 2 skipped), its last sync refused (HTTP 401, the link reset in Outlook), not set up (default), or a host without
 * the feature (no 订阅 entry). Saving a link syncs after ~2 s: a link containing `fail` answers a network error.
 */
export const PA_CAL = QUERY.get("paCal") ?? "none";
/** r299 readiness (every mode but the older hosts). */
export const READINESS = MODE !== "r295" && MODE !== "r296";
export const HOST_ZONE = "UTC";
/** Phase 1 (shared/personalAssistantsPhase1.ts): 范围规则, 简报, adding a reminder. */
export const PHASE1 = READINESS && MODE !== "noPhase1";
/** r303 (nextup feat/r303-pa-default-rules): default approval rules in create-options. */
export const PA_DEFAULT_RULES = READINESS && MODE !== "noRules";
/** r303 passive request markers (`passiveRequestMarkers`; `?pa=noMarkers`: a host without them). */
export const PA_MARKERS = READINESS && MODE !== "noMarkers";
/** r303 request results (acceptance/evidence, report outcomes, the assistant's check, stops, follow-up; `?pa=noResults`:
 *  a host without them). */
export const PA_RESULTS = READINESS && MODE !== "noResults";
export const RULES_FULL_ONCE = MODE === "rulesFull" ? new Set<string>() : null;
export const DEFAULT_RULES = { browser_open: true, ask_delivery: true, managed_service: true, service_lifetime: true, workflow_run: false, browser_claim: false, static_root: false };
/** `?paOwner`: the owner's 小爱 as r299 makes it (dev/mockBridge.ts has its session and project). */
export const PA_OWNER = QUERY.has("paOwner");
/** `?paScope`: the proposed r301 项目范围 (personal-assistants-project-scope-v1; no released host has it). */
/** r306 unified project rules; `?pa=rules307`: the r307 replies (voided self-edit counts, the no-snapshot code). */
/** `?pa=xh` (r308 personal-assistants-cross-host-scope-v1): the r307 rules plus other hosts — per source host its projects
 *  with the role the rules ask for and the role that host confirmed, a pending (new) host, an offline one, paging, remote
 *  request deliveries in 小爱's conversation. `?paXhDown`: the sources and a paired catalog cannot be read (incomplete);
 *  `?paXhStale`: the first 显示更多 of a host meets revision_conflict. */
export const XH = MODE === "xh";
export const PA_RULES = MODE === "rules306" || MODE === "rules307" || XH;
export const PA_SCOPE = QUERY.has("paScope") || PA_RULES;
/** `?paScopePage`: the host pages `effective` by 4 instead of 100 (to see 显示更多). */
export const PA_SCOPE_PAGE = QUERY.has("paScopePage") ? 4 : 100;
/** `?bubbles` (owner 2026-11-30): requests as Eva, the desktop Director, receives them (dev/mockBridge routes her thread here). */
export const BUBBLES = QUERY.has("bubbles");
// `?pacreate` (r307): 生活助理 asks to create projects — its conversation reports the actions (approval needed, blocked,
// built); the approval cards themselves are the approvals mock's (GET /v2/approvals).
export const PACREATE = QUERY.has("pacreate");
// `?badgerow` (dev/mockBridge: projects labelled WvLn, ctxH, team, ROVE, 笔记): the life assistant manages them too, so the
// Shelf's project list shows badges of every length (owner 2026-12-09, one badge width).
export const BADGE_ROW_PROJECTS = QUERY.has("badgerow") ? ["wvln", "ctxh", "team", "rove", "bnotes"] : [];
/** `?pachat` (owner 2026-12-05): Kai's conversation as a chat — text runs in bubbles, tools as a line, a table between. */
export const PACHAT = QUERY.has("pachat");
/** `?pachat=tables`: Kai's replies are a narrow table, a wide table, and text with a table, a list, a quote and code. */
export const PACHAT_TABLES = QUERY.get("pachat") === "tables";
// r318 `?paroles`: the assistant may change project roles (capability + the 项目角色 setting).
export const PAROLES = QUERY.has("paroles");
/** `?paOwnerSettings`: r302 owner settings (默认助理 kept in cutex), uninitialised at first. */
export const PA_OWNER_SETTINGS = QUERY.has("paOwnerSettings");
/** `?paScopePending`: the first scope read of each assistant is a cached one (r301 `scopeRefreshPending`). */
export const scopePendingOnce = QUERY.has("paScopePending") ? new Set<string>() : null;
/** Like the host would: the most specific scope wins; same rank → the more careful role; none → 协调. */
export function effectiveRoles(rules: readonly PaScopeRule[], refs: readonly PaProjectRef[]) {
  const rank = { all: 0, group: 1, host: 2, project: 3 } as const;
  const care = { observe: 0, coordinate: 1, confirmForYou: 2 } as const;
  const same = (a: PaProjectRef, b: PaProjectRef) => a.instanceId === b.instanceId && a.projectId === b.projectId;
  const covers = (s: PaScope, r: PaProjectRef) => s.kind === "all" || (s.kind === "group" && s.members.some((m) => same(m, r))) || (s.kind === "host" && s.instanceId === r.instanceId) || (s.kind === "project" && same(s.ref, r));
  return refs.map((ref) => {
    let best: PaScopeRule | null = null;
    for (const r of rules) if (covers(r.scope, ref) && (!best || rank[r.scope.kind] > rank[best.scope.kind] || (rank[r.scope.kind] === rank[best.scope.kind] && care[r.role] < care[best.role]))) best = r;
    return { ref, role: best?.role ?? "coordinate", ruleId: best?.id ?? null };
  });
}
export const assistantRefs = (a: PaAssistant): PaProjectRef[] => a.config.projectRefs ?? a.config.projectIds.map((projectId) => ({ instanceId: a.config.homeInstanceId, projectId }));
/** r299 create-options of the mock Profiles: only the Claude subscription one has the assistant tools. */
export const CREATE_OPTIONS = [
  { id: "p-claude", name: "claude", runtime: "claude", eligible: true, reason: null, runtimePin: "claude-r58" },
  { id: "p-claude-work", name: "claude-work", runtime: "claude", eligible: false, reason: "assistant_account_unavailable", runtimePin: null },
  { id: "p-gamma", name: "gamma", runtime: "codex", eligible: false, reason: "assistant_profile_runtime_unsupported", runtimePin: null },
  { id: "p-omega", name: "omega", runtime: "codex", eligible: false, reason: "assistant_profile_runtime_unsupported", runtimePin: null },
  { id: "p-relay", name: "relay", runtime: "codex", eligible: false, reason: "assistant_profile_runtime_unsupported", runtimePin: null },
  { id: "p-glm", name: "GLM", runtime: "codex", eligible: false, reason: "assistant_profile_runtime_unsupported", runtimePin: null },
  { id: "p-gemini", name: "Gemini", runtime: "codex", eligible: false, reason: "assistant_profile_runtime_unsupported", runtimePin: null },
];
const DETAIL_KEYS = ["agenda", "notes", "reminders", "readOnlyCalendarSnapshot", "qualifiedProjectRefs", "localDirectorRequests", "recurringDirectorTemplates", "crossHostProjectScope", "projectAdmin", "liveServices", "kitActivation", "publishing", "destructive", "fullOwner"] as const;
/** Executors this host does not have (cross-host scope, project admin, owner operations, full owner). */
const UNSUPPORTED = new Set(["crossHostProjectScope", "projectAdmin", "liveServices", "kitActivation", "publishing", "destructive", "fullOwner"]);
const BINDING_REASON: Record<string, string> = { disabled: "assistant_disabled", provisioning: "provisioning_in_progress", runtimeUnsupported: "assistant_runtime_unsupported" };
/** r299 `capabilityDetails`: configured from the saved grants, effective only with a ready binding and a host executor. */
export function capabilityDetails(a: PaAssistant, availability: string): PaCapabilityDetails {
  const ops = ["liveServices", "kitActivation", "publishing", "destructive"];
  const configured = (key: string) => key === "fullOwner" ? a.grants.fullOwner
    : key === "projectAdmin" ? a.grants.tier === "projectAdmin" || a.grants.tier === "operational"
    : ops.includes(key) ? a.grants.tier === "operational" && (a.grants.operations as string[]).includes(key)
    : true;
  return Object.fromEntries(DETAIL_KEYS.map((key) => {
    const c = configured(key);
    const unsupported = UNSUPPORTED.has(key);
    const reason = unsupported ? "host_unsupported" : availability !== "ready" ? (BINDING_REASON[availability] ?? "session_inactive") : !c ? "not_granted" : null;
    return [key, { configured: c, effective: reason === null, unsupported, reason }];
  }));
}

export class Refusal extends Error {
  constructor(code: string, message = code) {
    super(`${code}: ${message}`);
  }
}
