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
import type {
  PaAssistant, PaAuditRow, PaCalendarEvent, PaChange, PaConfig, PaNote, PaOwnSchedule, PaRequest, PaRule, PaRun, PaSeat, PaTemplate, PaView,
} from "../../../../shared/personalAssistants";
import type { PaLifecycleInput, PaLifecycleReceipt, PaPermissionMode, PaProjectRef, PaReminder, PaRuntime, PaRuntimePolicy } from "../../../../shared/personalAssistants";
import { PA_OWNER_SETTINGS_CHANGED_EVENT, PA_OWNER_SETTINGS_FEATURE, type PaOwnerSettings, type PaOwnerSettingsSaveInput, PA_BRIEF_FEATURE, PA_FOLDERS_CHANGED_EVENT, PA_PROJECT_SCOPE_FEATURE, PA_REMINDERS_WRITE_FEATURE, PA_SCOPE_RULES_FEATURE, type PaBriefView, type PaProjectScope, type PaProjectScopeSaveInput, type PaProjectFolder, type PaProjectFoldersSaveInput, type PaScope, type PaScopeRule } from "../../../../shared/personalAssistantsPhase1";
import { PA_AGENT_FEATURE, PA_CHANGED_EVENT, PA_OWNER_VIEWS_FEATURE, PA_QUALIFIED_REFS_FEATURE, PA_READINESS_FEATURE, PA_RECURRING_FEATURE, PERSONAL_ASSISTANTS_FEATURE, type PaCapabilityDetails } from "../../../../shared/personalAssistants";
import type { MockCore, ModuleMock } from "../../dev/mockTypes";
import { PA_COMMUNICATIONS_FEATURE } from "../../../../shared/paContacts";
import { PA_ATTENTION_FEATURE, RECURRING_SCHEDULES_FEATURE } from "../../../../shared/personalAssistants";
import { PA_PROJECT_RULES_FEATURE } from "../../../../shared/personalAssistantsPhase1";
import { PA_PROJECT_CREATION_FEATURE } from "../../../../shared/personalAssistants";
import { PA_CALENDAR_SUBSCRIPTION_FEATURE, type PaCalendarSubscription } from "../../../../shared/personalAssistants";
import type { PaProjectAction } from "../../../../shared/personalAssistantsPhase1";
import type { PaProjectRule, PaProjectRulesRestore, PaProjectRulesWrite, PaResolutionQuery, PaRole } from "../../../../shared/personalAssistantsPhase1";
import { readPaProjectRules, readPaProjectRulesPreview, readPaProjectRulesRestoreResult, readPaResolutionPage, readPaRestorePreview } from "../../../../shared/personalAssistantsPhase1";
import { PA_CROSS_HOST_SCOPE_FEATURE, readPaRemoteExpiredDecisionReply, readPaRemoteOverview, readPaRemoteRequestDecisionReply, readPaRemoteSource, type PaRemoteExpiredDecision, type PaRemoteOverviewQuery, type PaRemoteProjectsQuery, type PaRemoteRequestDecision } from "../../../../shared/personalAssistantsPhase1";

const QUERY = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const MODE = QUERY.get("pa") ?? "";
/**
 * `?paCal=ok|error|none|old`: the calendar subscription (cutex `pa-calendar-subscription`) — synced (ANU Outlook, 23
 * events, 2 skipped), its last sync refused (HTTP 401, the link reset in Outlook), not set up (default), or a host without
 * the feature (no 订阅 entry). Saving a link syncs after ~2 s: a link containing `fail` answers a network error.
 */
const PA_CAL = QUERY.get("paCal") ?? "none";
/** compatible readiness (every mode but the older hosts). */
const READINESS = MODE !== "r295" && MODE !== "r296";
const HOST_ZONE = "UTC";
/** Phase 1 (shared/personalAssistantsPhase1.ts): 范围规则, 简报, adding a reminder. */
const PHASE1 = READINESS && MODE !== "noPhase1";
/** r303 (nextup feat/r303-pa-default-rules): default approval rules in create-options. */
const PA_DEFAULT_RULES = READINESS && MODE !== "noRules";
/** r303 passive request markers (`passiveRequestMarkers`; `?pa=noMarkers`: a host without them). */
const PA_MARKERS = READINESS && MODE !== "noMarkers";
/** r303 request results (acceptance/evidence, report outcomes, the assistant's check, stops, follow-up; `?pa=noResults`:
 *  a host without them). */
const PA_RESULTS = READINESS && MODE !== "noResults";
const RULES_FULL_ONCE = MODE === "rulesFull" ? new Set<string>() : null;
const DEFAULT_RULES = { browser_open: true, ask_delivery: true, managed_service: true, service_lifetime: true, workflow_run: false, browser_claim: false, static_root: false };
/** `?paOwner`: the owner's 小爱 as compatible makes it (dev/mockBridge.ts has its session and project). */
const PA_OWNER = QUERY.has("paOwner");
/** `?paScope`: the proposed r301 项目范围 (personal-assistants-project-scope-v1; no released host has it). */
/** r306 unified project rules; `?pa=rules307`: the r307 replies (voided self-edit counts, the no-snapshot code). */
/** `?pa=xh` (r308 personal-assistants-cross-host-scope-v1): the r307 rules plus other hosts — per source host its projects
 *  with the role the rules ask for and the role that host confirmed, a pending (new) host, an offline one, paging, remote
 *  request deliveries in 小爱's conversation. `?paXhDown`: the sources and a paired catalog cannot be read (incomplete);
 *  `?paXhStale`: the first 显示更多 of a host meets revision_conflict. */
const XH = MODE === "xh";
const PA_RULES = MODE === "rules306" || MODE === "rules307" || XH;
const PA_SCOPE = QUERY.has("paScope") || PA_RULES;
/** `?paScopePage`: the host pages `effective` by 4 instead of 100 (to see 显示更多). */
const PA_SCOPE_PAGE = QUERY.has("paScopePage") ? 4 : 100;
/** `?bubbles` (owner 2026-11-30): requests as Eva, the desktop Director, receives them (dev/mockBridge routes her thread here). */
const BUBBLES = QUERY.has("bubbles");
// `?pacreate` (r307): 生活助理 asks to create projects — its conversation reports the actions (approval needed, blocked,
// built); the approval cards themselves are the approvals mock's (GET /v2/approvals).
const PACREATE = QUERY.has("pacreate");
// `?badgerow` (dev/mockBridge: projects labelled WvLn, team2, team, ROVE, 笔记): the life assistant manages them too, so the
// Shelf's project list shows badges of every length (owner 2026-12-09, one badge width).
const BADGE_ROW_PROJECTS = QUERY.has("badgerow") ? ["wvln", "ctxh", "team", "rove", "bnotes"] : [];
/** `?pachat` (owner 2026-12-05): Kai's conversation as a chat — text runs in bubbles, tools as a line, a table between. */
const PACHAT = QUERY.has("pachat");
// r318 `?paroles`: the assistant may change project roles (capability + the 项目角色 setting).
const PAROLES = QUERY.has("paroles");
/** `?paOwnerSettings`: r302 owner settings (默认助理 kept in cutex), uninitialised at first. */
const PA_OWNER_SETTINGS = QUERY.has("paOwnerSettings");
/** `?paScopePending`: the first scope read of each assistant is a cached one (r301 `scopeRefreshPending`). */
const scopePendingOnce = QUERY.has("paScopePending") ? new Set<string>() : null;
/** Like the host would: the most specific scope wins; same rank → the more careful role; none → 协调. */
function effectiveRoles(rules: readonly PaScopeRule[], refs: readonly PaProjectRef[]) {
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
const assistantRefs = (a: PaAssistant): PaProjectRef[] => a.config.projectRefs ?? a.config.projectIds.map((projectId) => ({ instanceId: a.config.homeInstanceId, projectId }));
/** compatible create-options of the mock Profiles: only the Claude subscription one has the assistant tools. */
const CREATE_OPTIONS = [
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
/** compatible `capabilityDetails`: configured from the saved grants, effective only with a ready binding and a host executor. */
function capabilityDetails(a: PaAssistant, availability: string): PaCapabilityDetails {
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

class Refusal extends Error {
  constructor(code: string, message = code) {
    super(`${code}: ${message}`);
  }
}

const iso = (agoMinutes: number) => new Date(Date.now() - agoMinutes * 60_000).toISOString();
const todayAt = (h: number, m: number, dayOffset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
/** RFC 3339 with this device's offset (the mock host's local time). */
const localIso = (utc: string) => {
  const d = new Date(utc);
  const off = -d.getTimezoneOffset();
  const p = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const wall = new Date(d.getTime() + off * 60_000).toISOString().slice(0, 19);
  return `${wall}${off >= 0 ? "+" : "-"}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
};
/** The next slot of a rule after now (the mock host's local time is this device's). */
function nextRun(rule: PaRule, from = new Date()): string {
  if (rule.kind === "interval") return new Date(from.getTime() + rule.hours * 3_600_000).toISOString();
  const [h, m] = rule.time.split(":").map(Number) as [number, number];
  for (let day = 0; day <= 8; day++) {
    const d = new Date(from);
    d.setDate(d.getDate() + day);
    d.setHours(h, m, 0, 0);
    if (rule.kind === "weekly" && ((d.getDay() + 6) % 7) + 1 !== rule.weekday) continue;
    if (d > from) return d.toISOString();
  }
  return from.toISOString();
}

interface Calendar {
  revision: number;
  source: string | null;
  observedAt: string | null;
  events: PaCalendarEvent[];
}
interface HostState {
  instance: string;
  assistants: PaAssistant[];
  /** Creation order (the position is cutex's sequence). */
  requests: PaRequest[];
  audit: Map<string, PaAuditRow[]>;
  actions: Map<string, string>;
  seq: number;
  /** Profile of each session (activeProfile). */
  profiles: Record<string, string>;
  /** Native-runtime sessions (runtimeUnsupported). */
  native: Set<string>;
  notes: Map<string, PaNote[]>;
  calendars: Map<string, Calendar>;
  /** Calendar subscriptions by assistant (the link itself is never kept: the host only). */
  subscriptions?: Map<string, PaCalendarSubscription>;
  templates: PaTemplate[];
  /** Owner schedules that wake an assistant itself (GET /v2/schedules?targetSessionId=; owner 2026-12-02). */
  ownSchedules: PaOwnSchedule[];
  /** Per template, newest first. */
  runs: Map<string, PaRun[]>;
}

function seats(core: MockCore | null): Record<string, PaSeat> {
  const projects = core?.projectRecords().projects?.projects ?? [];
  const out: Record<string, PaSeat> = {};
  for (const p of projects) out[p.project_id] = { sessionId: MODE === "vacant" && p.project_id === "proto" ? null : (p.director_cutex_session_id ?? null), epoch: p.authority_epoch ?? 1 };
  return out;
}

/** A stand-in for the host's SHA-256 prefix (the preview only needs it stable per link). */
const mockFingerprint = (url: string) => { let h = 0x811c9dc5; for (const c of url) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; return h.toString(16).padStart(8, "0"); };
const EMPTY_SUB: PaCalendarSubscription = { configured: false, sourceName: null, host: null, fingerprint: null, syncPending: false, revision: 0, lastAttemptAt: null, lastSuccessAt: null, nextSyncAt: null, lastError: null, eventCount: 0, skippedCount: 0 };
/** Today's events as a synced Outlook feed (a weekly seminar expanded by the host among them). */
function subscribedEvents(): Calendar["events"] {
  const day = (h: number, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString().replace(/\.\d{3}Z$/, "Z"); };
  return [
    { id: "sub-1", title: "COMP8800 组会", startsAt: day(10), endsAt: day(11) },
    { id: "sub-2", title: "Weekly seminar (repeats)", startsAt: day(14), endsAt: day(15) },
    { id: "sub-3", title: "Office hours", startsAt: day(16, 30), endsAt: day(17, 30) },
  ];
}
function seedSubscriptions(state: HostState): Map<string, PaCalendarSubscription> {
  const out = new Map<string, PaCalendarSubscription>();
  if (PA_CAL !== "ok" && PA_CAL !== "error") return out;
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  for (const a of state.assistants) {
    out.set(a.id, {
      configured: true, sourceName: "ANU Outlook", host: "outlook.office365.com", fingerprint: "4455aabb", syncPending: false, revision: 1,
      lastAttemptAt: ago(PA_CAL === "error" ? 3 : 10), lastSuccessAt: ago(PA_CAL === "error" ? 26 * 60 : 10), nextSyncAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      lastError: PA_CAL === "error" ? { category: "http", httpStatus: 401 } : null, eventCount: 23, skippedCount: 2,
    });
  }
  return out;
}
const emptyState = (instance: string): HostState => ({ instance, assistants: [], requests: [], audit: new Map(), actions: new Map(), seq: 0, profiles: {}, native: new Set(), notes: new Map(), calendars: new Map(), templates: [], ownSchedules: [], runs: new Map() });

function localState(core: MockCore): HostState {
  const instance = "ci-mock-pa-local";
  const s = emptyState(instance);
  if (MODE === "empty") return s;
  const seat = seats(core);
  // The life assistant's agent is a sidebar agent of the preview (Kai, a Claude agent), so its role chip shows there.
  const LIFE_SESSION = core?.projectRecords().active.some((r) => r.cutexSessionId === "kai") ? "kai" : "pa-life-session";
  const life: PaAssistant = {
    id: "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8", revision: 4,
    config: { name: "生活助理", profile: "claude", homeInstanceId: instance, projectIds: ["desktop", "waveline", ...BADGE_ROW_PROJECTS], projectRefs: [{ instanceId: instance, projectId: "desktop" }, { instanceId: instance, projectId: "waveline" }, ...BADGE_ROW_PROJECTS.map((projectId) => ({ instanceId: instance, projectId }))] },
    grants: { tier: "coordinator", operations: [], fullOwner: false },
    coordinationProjectId: "pa-life", sessionId: LIFE_SESSION, enabled: true,
    ...(PACREATE ? { projectCreation: { autoConfirm: false, allowedWorkspaceRoots: [{ path: "D:\\Projects", identity: "dir-1a" }, { path: "D:\\Research", identity: "dir-2b" }] } } : {}),
  };
  const research: PaAssistant = {
    id: "pa-9e3b7d1c5a4f4e2b9c8d7a6b5c4d3e2f", revision: 2,
    config: { name: "研究助理", profile: "codex", homeInstanceId: instance, projectIds: ["proto", "waveline"], projectRefs: [{ instanceId: instance, projectId: "proto" }, { instanceId: instance, projectId: "waveline" }] },
    grants: { tier: "operational", operations: ["liveServices"], fullOwner: false },
    coordinationProjectId: "pa-research", sessionId: "pa-research-session", enabled: true,
  };
  s.assistants = [life, research];
  if (PA_OWNER) s.assistants.push({
    id: "pa-cc6ad18163d0468f92bd5ad861e34449", revision: 1,
    config: { name: "小爱", profile: "claude", homeInstanceId: instance, projectIds: ["desktop"], projectRefs: [{ instanceId: instance, projectId: "desktop" }] },
    grants: { tier: "coordinator", operations: [], fullOwner: false },
    coordinationProjectId: "pa-cc6ad18163d0468f92bd5ad861e34449-home", sessionId: "pa-cc6ad18163d0468f92bd5ad861e34449", enabled: true,
  });
  // r301 (`?paScope`): whole-assistant lifecycle (archive / restore).
  if (PA_SCOPE) for (const a of s.assistants) a.lifecycle = "active";
  s.profiles = { [LIFE_SESSION]: "claude", "pa-research-session": "codex" };
  s.native.add("pa-research-session");
  const daily = "sch-daily-desktop-status";
  const req = (id: string, a: PaAssistant, projectId: string, state: string, outcome: string, constraints: string, ago: number, over: Partial<PaRequest> = {}): PaRequest => ({
    id, assistantId: a.id, projectId, outcome, constraints, sourceRef: "对话 · 今天上午你说的", director: seat[projectId] ?? { sessionId: null, epoch: 1 },
    assistantRevision: a.revision, state, revision: 1, updatedAt: iso(ago), detail: null, projectRef: { instanceId: instance, projectId }, dueAt: null, occurrence: null, ...over,
  });
  // Oldest first (creation order).
  s.requests = [
    req("dr-7b8c9d0e1f2a47e8596ab1c2d3e4f5a6", life, "desktop", "cancelled", "给托盘加一个助理按钮", "", 60 * 50, { revision: 2 }),
    req("dr-6a7b8c9d0e1f46d74859a0b1c2d3e4f5", research, "proto", "declined", "重新训练基线模型", "", 60 * 30, { revision: 3, detail: "本周 GPU 已排满，下周再说。" }),
    req("dr-5f6a7b8c9d0e45c63748f9a0b1c2d3e4", life, "waveline", "completed", "把 iPad 网关的证书续期提醒加到议程", "", 60 * 26, { revision: 5, detail: "已加到每月 1 日的提醒。" }),
    req("dr-4e5f6a7b8c9d44b52637e8f9a0b1c2d3", research, "proto", "clarification", "汇总上周三个实验的结果", "只用已有数据", 300, { revision: 3, detail: "要汇总哪三个实验？请给出实验编号。" }),
    req("dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", life, "desktop", "accepted", "复核个人助理的权限页文案", "按 GLOSSARY 用词", 180, { revision: 3 }),
    req(`dr-${daily}-r3`, life, "desktop", "queued", "汇报 cutex-desktop 当前的状态", "", 90, {
      sourceRef: "定期任务 · 项目状态", dueAt: todayAt(9, 0), occurrence: { scheduleId: daily, templateRevision: 2, scheduledAt: todayAt(9, 0), occurrenceKey: `${daily}-r3` },
    }),
    req("dr-1b2c3d4e5f6a41829304b5c6d7e8f9a0", life, "waveline", "awaitingOwner", "检查 Waveline 的推送提醒在 iPad 上是否重复", "只读排查，先报告再改", 40, { director: { sessionId: "wave-old", epoch: 1 }, revision: 2 }),
    req("dr-0a1b2c3d4e5f40718293a4b5c6d7e8f9", life, "desktop", "awaitingOwner", "给个人助理页面补上中文和英文的截图，放进 previews 目录", "不改动正在运行的应用；只用模拟预览", 12, { sourceRef: "对话 · 10:42 你说「截图放 previews」", dueAt: todayAt(17, 0) }),
  ];
  if (PACREATE) s.requests.push(
    req("dr-kivo0a1b2c3d4e5f60718293a4b5c6d7e", life, "kivo-mirror", "accepted", "在 HOST-A 本地镜像 https://kivo.wiki/data/character 的角色图鉴，解决网页和图片加载慢。首轮把角色列表、详情和图片都存到本机，支持搜索和增量刷新。验收时屏蔽外网，实测能搜到角色、打开详情并看到图片。", "", 2, { revision: 2, director: { sessionId: "lead", epoch: 1 } }),
  );
  // `?pareq` (owner 2026-11-29, requests confirmed in the assistant's conversation): a long request waiting and one the
  // project's 代你确认 rule sent at once (the drafts are the Kai conversation's pa_request_prepare calls, dev/mockBridge).
  if (QUERY.has("pareq") || BUBBLES) s.requests.push(
    req("dr-long0a1b2c3d4e5f60718293a4b5c6d7", life, "desktop", "awaitingOwner", "整理 r302 的发布清单，周五（12 月 4 日）前交给主人：\n1. 列出已合并但还没进套件的分支，标明负责人；\n2. 对照 STATUS 的发布队列，标出缺收据的项；\n3. Remote 和 EVA 的激活步骤按当前套件写，不用旧命令；\n4. 需要主人决定的事单独列在最后；\n5. 每一项附上对应的提交或收据链接。", "只读核对，不改发布脚本", 6, { sourceRef: "对话 · 刚才你说「r302 的清单周五前给我」" }),
    req("dr-rule0a1b2c3d4e5f60718293a4b5c6d7", life, "desktop", "queued", "汇总今天合并的桌面分支，晚上 8 点前给主管", "", 3, { sourceRef: "对话 · 你说「每天晚上汇总一次」" }),
  );
  // r303 passive markers (they change neither revision nor updatedAt).
  if (PA_MARKERS) s.requests.push(
    req("dr-mk1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "desktop", "accepted", "把设置页的导出按钮改成两步确认", "", 60 * 30, { revision: 2, dueAt: iso(60 * 5), staleSince: iso(60 * 30), reportOverdue: true }),
    req("dr-mk2b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "waveline", "queued", "整理 Waveline 的崩溃日志，按版本分组", "只读日志", 60 * 27, { dueAt: iso(60 * 2), staleSince: iso(60 * 27), notPickedUp: true }),
  );
  // r303 request results.
  if (PA_RESULTS) {
    const seat = (p: string) => s.requests.find((r) => r.projectId === p)?.director ?? { sessionId: null, epoch: 1 };
    const crit = { acceptanceCriteria: "同一台设备一小时内同一条提醒只出现一次；旧版本不受影响", evidenceToReturn: "测试记录和改动的提交号" };
    s.requests.push(
      req("dr-rs1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "waveline", "completed", "把 Waveline 推送去重改成按设备 ID", "", 60 * 9, { revision: 5, ...crit, detail: "已改为按设备 ID 去重，附 iPad 和 iPhone 的测试记录（提交 4f2c19a）。", reportOutcome: "succeeded", reportedAt: iso(60 * 9),
        verification: { check: { method: "returnedEvidence", outcome: "passed", detail: "测试记录里两台设备各收到一次提醒，提交号对得上。", sources: ["提交 4f2c19a", "tests/push-dedupe.log"] }, checkedAt: iso(60 * 8), checkedBy: life.sessionId ?? "" } }),
      req("dr-rs2b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "desktop", "completed", "在 Linux 上复现窗口拖动卡顿", "只读排查", 60 * 14, { revision: 4, detail: "按步骤没有复现，可能要真实显卡。", reportOutcome: "failed", reportedAt: iso(60 * 14) }),
      req("dr-rs3b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "desktop", "completed", "补齐设置页的英文提示", "", 60 * 20, { revision: 4, acceptanceCriteria: "设置页每个 (i) 都有英文", detail: "补了 18 处，剩 3 处等用语确定。", reportOutcome: "partial", reportedAt: iso(60 * 20),
        verification: { check: { method: "filesArtifacts", outcome: "partial", detail: "自己读了 i18n.en.ts，还缺 3 处。", sources: ["i18n.en.ts"] }, checkedAt: iso(60 * 19), checkedBy: life.sessionId ?? "" } }),
      req("dr-rs4b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "waveline", "completed", "整理上周的推送失败原因", "", 60 * 26, { revision: 3, detail: "整理在 docs/push-failures.md。", reportedAt: iso(60 * 26) }),
      req("dr-st1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "desktop", "accepted", "重写托盘菜单的分组", "", 60 * 4, { revision: 3, stopRequested: { requestedAt: iso(20), source: { origin: "owner", actor: "owner", actionId: "act-stop-1" }, recipient: seat("desktop") } }),
      req("dr-st2b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", research, "proto", "queued", "跑一遍新的基线评测", "", 60 * 6, { revision: 3, director: { sessionId: null, epoch: 1 }, stopRequested: { requestedAt: iso(45), source: { origin: "ownerInstruction", actor: research.sessionId ?? "", actionId: "act-stop-2" } } }),
      req("dr-st3b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "desktop", "cancelled", "批量重命名旧的预览截图", "", 60 * 7, { revision: 5, stopRequested: { requestedAt: iso(60 * 7 + 30), source: { origin: "owner", actor: "owner", actionId: "act-stop-3" }, recipient: seat("desktop") },
        stopReceipt: { outcome: "partiallyOccurred", detail: "已改名 40 张，剩下的没动；改过的没有改回去。", acknowledgedAt: iso(60 * 7), acknowledgedBy: seat("desktop").sessionId ?? "" } }),
      req("dr-st4b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "waveline", "declined", "把推送服务迁到新机器", "", 60 * 12, { revision: 5, detail: "本周不迁，等证书续期后再说。", stopRequested: { requestedAt: iso(60 * 12 + 10), source: { origin: "assistant", actor: life.sessionId ?? "", actionId: "act-stop-4" }, recipient: seat("waveline") },
        stopReceipt: { outcome: "stopped", detail: "还没开始，什么都没动。", acknowledgedAt: iso(60 * 11), acknowledgedBy: seat("waveline").sessionId ?? "" } }),
      req("dr-fu1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", life, "waveline", "accepted", "确认 iPad 网关证书续期的时间", "", 60 * 2, { revision: 2, waitingOn: "Waveline 主管回复证书到期日", nextCheckAt: new Date(Date.now() + 3 * 3_600_000).toISOString() }),
    );
  }
  // `?paMany` (delegation-926878 review sample, research 2026-11-28): eight open requests, one whose Director changed.
  if (QUERY.has("paMany")) s.requests.push(
    req("dr-m1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6", life, "desktop", "awaitingOwner", "整理本周的发布说明，周五前给我过目", "只汇总已合并的改动", 25),
    req("dr-m2a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6", life, "waveline", "awaitingOwner", "把 iPad 网关证书续期改成提前两周提醒", "", 55),
    req("dr-m3a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6", life, "desktop", "queued", "复查设置页的 (i) 提示是否都有中英文", "", 70),
    req("dr-m4a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6", life, "waveline", "accepted", "统计上周推送失败的次数", "只读日志", 130, { revision: 2 }),
    req("dr-m5a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6", life, "desktop", "clarification", "给托盘菜单加一个「今日」入口", "", 210, { revision: 3, detail: "放在托盘菜单的哪一组？" }),
    // 全部 › À LA UNE (owner 2026-11-29): a second assistant waiting too, so 待你确认 mixes and groups.
    req("dr-m6a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6", research, "proto", "awaitingOwner", "把下周的基线训练改到周三晚上跑", "GPU 排期空出来后再开始", 33),
  );
  const log = (a: PaAssistant, actor: string, verb: string, ago: number, detail: unknown) => {
    const rows = s.audit.get(a.id) ?? [];
    rows.unshift({ seq: ++s.seq, actor, actionId: `act-${s.seq}`, verb, at: iso(ago), detail });
    s.audit.set(a.id, rows);
  };
  log(life, "owner", "create", 60 * 72, { state: "provisioning" });
  log(life, "system", "bind", 60 * 72 - 1, { sessionId: LIFE_SESSION });
  log(life, "owner", "configure", 60 * 48, { before: { projectIds: ["desktop"] }, after: { projectIds: ["desktop", "waveline"] } });
  log(life, LIFE_SESSION, "memoryWrite", 60 * 5, { key: "weekly-plan", revision: 3 });
  log(life, LIFE_SESSION, "prepare", 40, { requestId: "dr-1b2c3d4e5f6a41829304b5c6d7e8f9a0" });
  log(life, "eva", "directorResponse", 170, { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", response: "accept" });
  log(research, "owner", "create", 60 * 40, { state: "provisioning" });
  log(research, "owner", "configure", 60 * 39, { before: { tier: "coordinator", operations: [] }, after: { tier: "operational", operations: ["liveServices"] } });
  s.notes.set(life.id, [
    { key: "owner-preferences", revision: 2, content: "截图和预览只用模拟预览；不碰正在运行的应用。\n文案先中文，再英文。", sourceRef: "对话 · 11-23" },
    { key: "waveline-push", revision: 1, content: "iPad 上推送重复的问题：先等 Waveline 主管的只读排查结果，再决定要不要改。", sourceRef: "对话 · 今天 10:15" },
    { key: "weekly-plan", revision: 3, content: "本周：个人助理第二阶段（定期任务、今日议程、笔记）；周五前整理发布说明。", sourceRef: "对话 · 周一" },
  ]);
  s.notes.set(research.id, [{ key: "experiments", revision: 1, content: "实验编号待你确认：E-11、E-12、E-14？", sourceRef: "对话 · 昨天" }]);
  s.calendars.set(life.id, {
    revision: 2, source: "Outlook", observedAt: iso(60 * 3),
    events: [
      { id: "ev-standup", title: "组会", startsAt: todayAt(10, 0), endsAt: todayAt(10, 30) },
      { id: "ev-lunch", title: "和 Secondary 吃午饭", startsAt: todayAt(12, 30), endsAt: todayAt(13, 30) },
      { id: "ev-review", title: "发布说明复核", startsAt: todayAt(16, 0), endsAt: todayAt(17, 0) },
      { id: "ev-tomorrow", title: "课程答疑", startsAt: todayAt(14, 0, 1), endsAt: todayAt(15, 0, 1) },
    ],
  });
  s.calendars.set(research.id, { revision: 0, source: null, observedAt: null, events: [] });
  const tpl = (id: string, a: PaAssistant, projectId: string, task: string, rule: PaRule, over: Partial<PaTemplate>, confirmed: PaSeat, revision = 2): PaTemplate => ({
    id, revision, rule, enabled: true, nextRunAt: nextRun(rule), createdAt: iso(60 * 24 * 6), updatedAt: iso(60 * 24 * 2), deletedAt: null, lastRun: null,
    template: { assistantId: a.id, assistantRevision: a.revision, projectRef: { instanceId: instance, projectId }, templateRevision: revision, confirmedSeat: confirmed, task },
    ...over,
  });
  const run = (tplId: string, sequence: number, scheduledAt: string, outcome: string, over: Partial<PaRun> = {}): PaRun => ({
    id: `${tplId}-r${sequence}`, sequence, scheduleRevision: 2, scheduledAt, startedAt: scheduledAt, finishedAt: outcome === "pending" ? null : scheduledAt, outcome,
    attempts: 1, lastError: null, requestId: null, coalescedUntil: null, slotLocal: localIso(scheduledAt), ...over,
  });
  const dailyRuns = [
    run(daily, 3, todayAt(9, 0), "handedOff", { requestId: `dr-${daily}-r3` }),
    run(daily, 2, todayAt(9, 0, -1), "handedOff", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", coalescedUntil: todayAt(9, 0, -1) }),
    run(daily, 1, todayAt(9, 0, -3), "refused", { lastError: "director_missing", scheduleRevision: 1 }),
    run(daily, 0, todayAt(9, 0, -4), "cancelled", { lastError: "schedule cancelled, paused, or superseded before admission", scheduleRevision: 1 }),
  ];
  const weekly = "sch-weekly-waveline-due";
  const weeklyRuns = [run(weekly, 1, todayAt(10, 0, -1), "refused", { lastError: "director_changed" })];
  const friday = "sch-friday-desktop-due";
  const fridayRuns = [run(friday, 1, todayAt(17, 0, -5), "handedOff", { requestId: "dr-7b8c9d0e1f2a47e8596ab1c2d3e4f5a6" })];
  const cancelled = "sch-interval-desktop-calendar";
  s.templates = [
    tpl(daily, life, "desktop", "projectStatus", { kind: "daily", time: "09:00" }, { lastRun: dailyRuns[0]! }, seat.desktop ?? { sessionId: null, epoch: 1 }),
    tpl(weekly, life, "waveline", "dueRequests", { kind: "weekly", weekday: 1, time: "10:00" }, { lastRun: weeklyRuns[0]! }, { sessionId: "wave-old", epoch: 1 }),
    tpl(friday, life, "desktop", "dueRequests", { kind: "weekly", weekday: 5, time: "17:00" }, { enabled: false, nextRunAt: null, lastRun: fridayRuns[0]! }, seat.desktop ?? { sessionId: null, epoch: 1 }, 3),
    tpl(cancelled, life, "desktop", "calendarSummary", { kind: "interval", hours: 6 }, { enabled: false, nextRunAt: null, deletedAt: iso(60 * 24 * 3) }, seat.desktop ?? { sessionId: null, epoch: 1 }, 3),
  ];
  s.runs.set(daily, dailyRuns);
  s.runs.set(weekly, weeklyRuns);
  s.runs.set(friday, fridayRuns);
  s.runs.set(cancelled, []);
  // Its own 定期任务 (cutex own_schedule): a daily 9:00 inbox check it made on the owner's word, and a paused weekly one.
  const own = (id: string, rule: PaRule, message: string, over: Partial<PaOwnSchedule> = {}): PaOwnSchedule => ({
    id, revision: 1, rule, enabled: true, nextRunAt: nextRun(rule), createdAt: iso(60 * 3), updatedAt: iso(60 * 3), deletedAt: null, lastRun: null, template: null,
    targetSessionId: life.sessionId!, message, ...over,
  });
  const inbox = "schedule-297f18e38a174b8cb5576e9e60d8fbe8";
  const weeklyReview = "schedule-5c1d2e3f4a5b4c6d8e9f0a1b2c3d4e5f";
  const reviewRuns = [run(weeklyReview, 2, todayAt(18, 0, -3), "handedOff"), run(weeklyReview, 1, todayAt(18, 0, -10), "handedOff")];
  s.ownSchedules = [
    own(inbox, { kind: "daily", time: "09:00" }, [
      "到点了：查一下 ANU 邮箱（只读）。",
      "1. 列出昨天 9:00 以后的新邮件，按「要回复 / 要知道 / 可忽略」分组；",
      "2. 要回复的写一句建议怎么回；",
      "3. 有截止日期的加进今日提醒；",
      "4. 合成一条提醒发给主人，没有新邮件就说没有。",
    ].join("\n")),
    own(weeklyReview, { kind: "weekly", weekday: 5, time: "18:00" }, "周五傍晚：回顾这周的请求和笔记，写一段周小结放进笔记。", { enabled: false, nextRunAt: null, revision: 3, createdAt: iso(60 * 24 * 12), lastRun: reviewRuns[0]! }),
  ];
  s.runs.set(inbox, []);
  s.runs.set(weeklyReview, reviewRuns);
  return s;
}


// 联络 (ContactsCard; contract .claude/reports/pa-communications-contract-20261202.md). On by default; `?paComm=off`: a
// host without the capability (需要主机升级); `?paComm=conflict`: the first write answers revision_conflict. With
// `?paCreated` the workstation's 岸宝 is a cross-host peer. One page per assistant, kept across reads.
const PA_COMM = QUERY.get("paComm") ?? "on";
type CommPage = import("../../../../shared/paContacts").PaCommPage;
type CommGrant = import("../../../../shared/paContacts").PaCommGrant;
const commPages = new Map<string, CommPage>();
const commRecent = new Map<string, import("../../../../shared/paContacts").PaCommRecent[]>();
let commConflict = PA_COMM === "conflict";
const LIFE_ID = "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8";
const RESEARCH_ID = "pa-9e3b7d1c5a4f4e2b9c8d7a6b5c4d3e2f";
const XIAOAI_ID = "pa-cc6ad18163d0468f92bd5ad861e34449";
const ANBAO_ID = "pa-kb0a1b2c3d4e5f60718293a4b5c6d7e8";
const LOCAL_INSTANCE = "ci-mock-pa-local";
const WORKSTATION_INSTANCE = "ci-mock-pa-ssh-7a3f01c2";
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
function commSeed(state: HostState, assistantId: string): CommPage {
  const me = { kind: "assistant" as const, instanceId: state.instance, assistantId };
  const pa = (instanceId: string, id: string) => ({ kind: "assistant" as const, instanceId, assistantId: id });
  const out = (id: string, to: ReturnType<typeof pa>, mode: "default" | "explicit", st: CommGrant["state"], used: string | null = null): CommGrant =>
    ({ id, direction: "outbound", from: me, to, source: "owner", ownerMode: mode, operations: ["note", "request"], state: st, expiresAt: null, lastUsedAt: used });
  const items: CommGrant[] = [];
  if (assistantId === LIFE_ID) {
    items.push(out("cg-life-research", pa(LOCAL_INSTANCE, RESEARCH_ID), "default", "active", iso(60 * 5)));
    items.push(out("cg-life-xiaoai", pa(LOCAL_INSTANCE, XIAOAI_ID), "explicit", "disabled"));
    items.push(out("cg-life-anbao", pa(WORKSTATION_INSTANCE, ANBAO_ID), "explicit", "active", iso(60 * 26)));
    const dir = (id: string, instanceId: string, projectId: string, sessionId: string, label: string, projectLabel: string, st: CommGrant["state"], expiresAt: string | null, used: string | null): CommGrant =>
      ({ id, direction: "inbound", from: { kind: "director", instanceId, projectId, sessionId, authorityEpoch: 3, label, projectLabel }, to: me, source: "autoDirectorReply", operations: ["note", "reply"], state: st, expiresAt, lastUsedAt: used });
    items.push(dir("cg-dir-desktop", LOCAL_INSTANCE, "desktop", "eva", "example-director", "cutex-desktop", "active", inDays(6), iso(60 * 2)));
    items.push(dir("cg-dir-ops", WORKSTATION_INSTANCE, "ops", "ops-lead", "Ops 主管", "Ops", "active", inDays(2), null));
    items.push(dir("cg-dir-wave", LOCAL_INSTANCE, "waveline", "kai", "Waveline 主管", "Waveline", "revoked", null, iso(60 * 24 * 3)));
  } else if (assistantId === RESEARCH_ID) {
    items.push(out("cg-research-life", pa(LOCAL_INSTANCE, LIFE_ID), "default", "active"));
  } else if (assistantId === ANBAO_ID) {
    items.push(out("cg-anbao-life", pa(LOCAL_INSTANCE, LIFE_ID), "explicit", "active", iso(60 * 25)));
  } else if (assistantId === XIAOAI_ID) {
    items.push(out("cg-xiaoai-life", pa(LOCAL_INSTANCE, LIFE_ID), "default", "active"));
  }
  return { revision: 5, directorReplyPolicy: { ttlDays: 7 }, items, nextCursor: null };
}
function commRecentSeed(assistantId: string) {
  if (assistantId !== LIFE_ID) return [];
  const peer = (instanceId: string, id: string) => ({ kind: "assistant" as const, instanceId, assistantId: id });
  return [
    { communicationId: "cm-4", direction: "inbound" as const, peer: { kind: "director" as const, instanceId: LOCAL_INSTANCE, projectId: "desktop", sessionId: "eva", authorityEpoch: 3, label: "example-director", projectLabel: "cutex-desktop" }, kind: "reply" as const, summary: "回归已核对：r313 候选通过，附验证记录", state: "delivered" as const, updatedAt: iso(60 * 2) },
    { communicationId: "cm-3", direction: "outbound" as const, peer: peer(LOCAL_INSTANCE, RESEARCH_ID), kind: "request" as const, summary: "请整理本周论文阅读清单里和课程冲突的部分", state: "accepted" as const, updatedAt: iso(60 * 5) },
    { communicationId: "cm-2", direction: "inbound" as const, peer: peer(WORKSTATION_INSTANCE, ANBAO_ID), kind: "note" as const, summary: "周四下午的课程改到 3 点，已更新日历", state: "replied" as const, updatedAt: iso(60 * 25) },
    { communicationId: "cm-1", direction: "outbound" as const, peer: peer(LOCAL_INSTANCE, XIAOAI_ID), kind: "note" as const, summary: "提醒：周末的体检预约需要确认", state: "blocked" as const, updatedAt: iso(60 * 30) },
  ];
}
function commApi(state: HostState): Partial<DesktopApi> {
  if (PA_COMM === "off") return {};
  const key = (id: string) => `${state.instance}\n${id}`;
  const page = (id: string) => {
    if (!state.assistants.some((a) => a.id === id)) throw new Refusal("assistant_not_found", id);
    let p = commPages.get(key(id));
    if (!p) commPages.set(key(id), (p = commSeed(state, id)));
    return p;
  };
  const wait = () => new Promise((r) => setTimeout(r, 120));
  return {
    async paCommunications(id) { await wait(); return structuredClone(page(id)); },
    async paCommunicationsRecent(id) {
      await wait();
      page(id);
      if (!commRecent.has(key(id))) commRecent.set(key(id), commRecentSeed(id));
      return { items: structuredClone(commRecent.get(key(id))!) };
    },
    async paCommunicationsPatch(id, patch) {
      await wait();
      const p = page(id);
      if (commConflict || patch.expectedRevision !== p.revision) {
        commConflict = false;
        p.revision += 1;
        throw new Refusal("revision_conflict", "the list changed");
      }
      const ch = patch.change;
      let entry: CommGrant | null = null;
      if (ch.kind === "setPeer") {
        entry = p.items.find((g) => g.direction === "outbound" && g.to.kind === "assistant" && g.to.instanceId === ch.target.instanceId && g.to.assistantId === ch.target.assistantId) ?? null;
        if (!entry) p.items.push((entry = { id: `cg-${Date.now().toString(36)}`, direction: "outbound", from: { kind: "assistant", instanceId: state.instance, assistantId: id }, to: { kind: "assistant", ...ch.target }, source: "owner", ownerMode: "explicit", operations: ch.operations, state: "active", expiresAt: null, lastUsedAt: null }));
        Object.assign(entry, { ownerMode: "explicit", operations: ch.operations, state: ch.enabled ? "active" : "disabled" });
      } else if (ch.kind === "revoke" || ch.kind === "resumeDirectorAutoGrant") {
        entry = p.items.find((g) => g.id === ch.grantId) ?? null;
        if (!entry) throw new Refusal("communication_revoked", ch.grantId);
        if (ch.kind === "revoke") Object.assign(entry, { state: "revoked", expiresAt: null });
        else Object.assign(entry, { state: "active", expiresAt: p.directorReplyPolicy.ttlDays === null ? null : inDays(p.directorReplyPolicy.ttlDays) });
      } else {
        p.directorReplyPolicy = { ttlDays: ch.ttlDays };
      }
      p.revision += 1;
      return { revision: p.revision, directorReplyPolicy: structuredClone(p.directorReplyPolicy), entry: entry && structuredClone(entry) };
    },
  };
}

function remoteState(hostId: string): HostState {
  const s = emptyState(`ci-mock-pa-${hostId}`);
  // `?paCreated` (dev/mockBridge.ts): the workstation's own assistant 岸宝, which created its Ops and Backup-Check.
  if (QUERY.has("paCreated")) s.assistants = [{
    id: "pa-kb0a1b2c3d4e5f60718293a4b5c6d7e8", revision: 1,
    config: { name: "岸宝", profile: "claude", homeInstanceId: s.instance, projectIds: [], projectRefs: [] },
    grants: { tier: "coordinator", operations: [], fullOwner: false },
    coordinationProjectId: "pa-kb-home", sessionId: "kb-pa", enabled: true,
  }];
  return s;
}

const PAGE = 50;
/** A newest-first page of rows keyed by a numeric sequence (cursor = the last sequence shown, exclusive). */
function seqPage<T>(rows: readonly { seq: number; row: T }[], cursor: number | null | undefined, limit = PAGE): { items: T[]; nextCursor: number | null } {
  const from = rows.filter((r) => cursor == null || r.seq < cursor).sort((a, b) => b.seq - a.seq);
  const page = from.slice(0, limit);
  return { items: page.map((r) => structuredClone(r.row)), nextCursor: from.length > page.length ? page[page.length - 1]!.seq : null };
}

function mockPaApi(state: HostState, core: MockCore | null): Partial<DesktopApi> {
  const delay = () => new Promise((r) => setTimeout(r, 120));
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
  const briefs = new Map<string, PaBriefView>();
  const briefOf = (a: PaAssistant): PaBriefView => {
    let b = briefs.get(a.id);
    if (!b) {
      const first = a.id === state.assistants[0]?.id;
      b = first
        ? { revision: 1, times: ["08:30", "17:30"], timezone: null, latest: { at: todayAt(8, 30), text: "早上好。今天有 2 件等你确认：Waveline 推送排查要不要交给主管、cutex-desktop 的发布说明。\n在办 3 件，其中设置页拆分已被主管接手。17:00 提醒你确认本周发布说明。", sources: ["requests", "reminders", "calendar"] }, pending: null, stale: false }
        : { revision: 0, times: [], timezone: null, latest: null, pending: null, stale: false };
      // `?pa=briefWriting`: the 17:30 run is being written, done a few seconds later (announced as `brief`);
      // `?pa=briefStale`: the 12:00 run was replaced by 17:30 unwritten (the 08:30 brief stays).
      if (first && MODE === "briefWriting") {
        b.pending = { runId: "brief-run-1730", scheduledAt: todayAt(17, 30), queued: true };
        setTimeout(() => {
          const cur = briefs.get(a.id);
          if (!cur?.pending) return;
          briefs.set(a.id, { ...cur, revision: cur.revision + 1, pending: null, stale: false, latest: { at: new Date().toISOString(), text: "下午好。等你确认的都处理完了；Waveline 推送排查已交给主管。明早 08:30 再写一份。", sources: ["requests", "reminders"] } });
          changed(a.id, "brief");
        }, 8000);
      }
      if (first && MODE === "briefStale") b.stale = true;
      briefs.set(a.id, b);
    }
    return structuredClone(b);
  };
  const added = new Map<string, PaReminder[]>();
  const availability = (a: PaAssistant) => (!a.enabled ? "disabled" : !a.sessionId ? "provisioning" : state.native.has(a.sessionId) ? "runtimeUnsupported" : "ready");
  const activeProfile = (a: PaAssistant) => (a.sessionId ? (state.profiles[a.sessionId] ?? a.config.profile) : null);
  const view = (a: PaAssistant): PaView => {
    const overlaps = state.assistants
      .filter((o) => o.id !== a.id && o.enabled)
      .flatMap((o) => o.config.projectIds.filter((p) => a.config.projectIds.includes(p)).map((projectId) => ({ assistantId: o.id, name: o.config.name, projectId })));
    return {
      assistant: structuredClone(a), overlaps, moreOverlaps: false, availability: availability(a), activeProfile: activeProfile(a),
      capabilities: { localDirectorRequests: true, agenda: true, requiresHandoffConfirmation: true, ownerOperationDelegation: false, recurringDirectorTemplates: MODE !== "r295", readOnlyCalendarSnapshot: MODE !== "r295", qualifiedProjectRefs: MODE !== "r295", crossHostProjectScope: false, ...(PA_MARKERS ? { passiveRequestMarkers: true } : {}), ...(PA_RESULTS ? { requestAcceptanceEvidence: true, requestReportOutcomes: true, requestVerification: true, requestStopReceipts: true, requestFollowup: true } : {}), ...(PAROLES ? { projectRoleAdministration: true } : {}) },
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
  // ---- calendar subscription (?paCal) ----
  const subs = () => (state.subscriptions ??= seedSubscriptions(state));
  const subscriptionOf = (id: string): PaCalendarSubscription => subs().get(id) ?? EMPTY_SUB;
  const runSync = (id: string, fail: boolean) => {
    setTimeout(() => {
      const s = subs().get(id);
      if (!s?.configured) return;
      const now = new Date().toISOString(), next = new Date(Date.now() + 15 * 60_000).toISOString();
      if (fail) { subs().set(id, { ...s, syncPending: false, lastAttemptAt: now, nextSyncAt: next, lastError: { category: "network", httpStatus: null } }); return; }
      subs().set(id, { ...s, syncPending: false, lastAttemptAt: now, lastSuccessAt: now, nextSyncAt: next, lastError: null, eventCount: 3, skippedCount: 1 });
      const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
      state.calendars.set(id, { revision: c.revision + 1, source: `Subscription: ${s.sourceName}`, observedAt: now, events: subscribedEvents() });
      changed(id, "calendar");
    }, 2000);
  };
  /** cutex/schedules/changed (no PA area): the agendas tick, as cutex announces a schedule change. */
  const ownChanged = (targetSessionId: string) => {
    if (!core) return;
    setTimeout(() => core.emitHost("cutex/schedules/changed", { targetSessionId }), 30);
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
  const template = (assistantId: string, key: string) => {
    const t = state.templates.find((x) => x.id === key && x.template?.assistantId === assistantId);
    if (!t) throw new Refusal("template_not_found");
    return t;
  };
  const withSeq = (rows: readonly PaRequest[]) => rows.map((row) => ({ seq: state.requests.indexOf(row) + 1, row }));
  const today = (iso: string | null | undefined) => !!iso && new Date(iso).toDateString() === new Date().toDateString();
  /** `?pa=agendaFail`: agenda reads so far per assistant (the first one succeeds). */
  const agendaReads = new Map<string, number>();
  // r306 unified project rules (`?pa=rules306`, ./mockProjectRules).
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
      async paBrief(id: string) {
        await delay();
        return briefOf(find(id));
      },
      async paBriefSchedule(id: string, body: { actionId: string; expectedRevision: number; times: string[]; timezone: string | null }) {
        await delay();
        return structuredClone(once(body.actionId, [id, body.expectedRevision, body.times, body.timezone], () => {
          const a = find(id);
          const b = briefOf(a);
          if (b.revision !== body.expectedRevision) throw new Refusal("revision_conflict");
          // A schedule reset clears `stale` (cutex compatible).
          const next = { ...b, revision: b.revision + 1, times: [...new Set(body.times)].sort(), timezone: body.timezone, stale: false };
          briefs.set(id, next);
          changed(id, "brief");
          return next;
        }));
      },
      async paReminderCreate(id: string, body: { actionId: string; at: string; message: string }) {
        await delay();
        return structuredClone(once(body.actionId, [id, body.at, body.message], () => {
          find(id);
          const r: PaReminder = { alarmId: `al-${body.actionId.slice(-8)}`, at: body.at, message: body.message, state: "pending" };
          added.set(id, [...(added.get(id) ?? []), r]);
          changed(id, "assistant");
          return r;
        }));
      },
    } : {}),
    async paList() {
      await delay();
      const status = MODE === "r295" ? null : Object.fromEntries(state.assistants.map((a) => [a.id, { availability: availability(a), activeProfile: activeProfile(a), ...(READINESS ? { capabilityDetails: capabilityDetails(a, availability(a)), runtime: runtimeOf(a) } : {}) }]));
      return { homeInstanceId: state.instance, items: structuredClone(state.assistants), status, nextCursor: null };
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
          // A folder whose name says it is gone stands for one cutex cannot anchor.
          if (change.kind === "projectCreation" && [...change.policy.allowedWorkspaceRoots, change.policy.defaultProjectRoot ?? ""].some((p) => /missing/i.test(p))) throw new Refusal("invalid_workspace_root", "workspace root does not exist");
          const before = structuredClone(a);
          const beforeRuntime = runtimeOf(a);
          if (change.kind === "runtime") runtimes.set(id, agentRuntime(a, change.policy.initialPermissionMode, change.policy));
          else apply(a, change);
          a.revision += 1;
          audit(a, "configure", actionId, change.kind === "runtime" ? { before: beforeRuntime.policy, after: change.policy } : { before: pick(before, change), after: pick(a, change) });
          changed(id, "assistant");
          return view(a);
        }),
      );
    },
    async paAgenda(id, q = {}) {
      await delay();
      const a = find(id);
      const reads = (agendaReads.get(id) ?? 0) + 1;
      agendaReads.set(id, reads);
      if (MODE === "agendaFail" && reads > 1) throw new Refusal("host_unreachable", "The host did not answer.");
      const now = new Date().toISOString();
      const src = (status: string, reason: string | null = null, observedAt: string | null = now, timezone: string | null = HOST_ZONE) => ({ instanceId: state.instance, timezone, observedAt, status, reason });
      const zones = READINESS ? {
        displayTimezone: q.displayTimezone ?? HOST_ZONE, hostTimezone: HOST_ZONE, observedAt: now,
        sources: {
          requests: src("ready"), reminders: src("ready"), schedules: src("ready"), dueRequests: src("ready"),
          projects: a.id === state.assistants[0]?.id ? src("ready") : src("unknown", "directory_unavailable", null),
          calendar: (state.calendars.get(id)?.source ? src("snapshot", "imported_snapshot", state.calendars.get(id)!.observedAt, "UTC") : src("disconnected", "calendar_disconnected", null, "UTC")),
        },
      } : {};
      const items = state.requests.filter((r) => r.assistantId === id && a.config.projectIds.includes(r.projectId) && !["completed", "declined", "cancelled"].includes(r.state));
      const own = a.id === state.assistants[0]?.id;
      const seat = seats(core);
      const cal = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
      const r296 = MODE !== "r295";
      return {
        date: q.date ?? new Date().toISOString().slice(0, 10), timezone: READINESS ? (q.displayTimezone ?? HOST_ZONE) : "host", ...zones, items: structuredClone(items), nextCursor: null,
        reminders: [
          ...(own ? [
            { alarmId: "al-1", at: todayAt(9, 30), message: "看一下 Waveline 推送排查的进展", state: "delivered" },
            { alarmId: "al-2", at: todayAt(17, 0), message: "提醒你确认本周发布说明", state: "pending" },
          ] : []),
          ...structuredClone(added.get(id) ?? []),
        ].sort((x, y) => x.at.localeCompare(y.at)),
        nextReminderCursor: null,
        schedules: own ? [{ id: "sch-1", name: "每日议程整理", nextRunAt: todayAt(21, 0) }] : [],
        nextScheduleCursor: null,
        projects: r296 ? a.config.projectIds.map((projectId) => (seat[projectId] ? { projectRef: { instanceId: state.instance, projectId }, director: seat[projectId]!, lifecycle: "active", issue: null } : { projectRef: { instanceId: state.instance, projectId }, director: null, lifecycle: null, issue: "project_not_found" })) : null,
        nextProjectCursor: null,
        dueRequests: r296 ? structuredClone(state.requests.filter((r) => r.assistantId === id && today(r.dueAt))) : null,
        nextDueCursor: null,
        calendar: r296 ? { revision: cal.revision, status: cal.source ? "ready" : "disconnected", source: cal.source, observedAt: cal.observedAt, items: structuredClone(cal.events.filter((e) => today(e.startsAt) || (new Date(e.startsAt) < new Date() && new Date(e.endsAt) > new Date()))), nextCursor: null } : null,
      };
    },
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
    async paTemplates(id) {
      await delay();
      find(id);
      return { items: structuredClone(state.templates.filter((t) => t.template?.assistantId === id).sort((a, b) => a.id.localeCompare(b.id))), nextCursor: null };
    },
    async paTemplateConfirm(id, key, input) {
      await delay();
      const out = structuredClone(
        once(input.actionId, [id, key, input], () => {
          const a = find(id);
          if (input.projectRef.instanceId !== state.instance) throw new Refusal("destination_scope_required");
          if (!a.config.projectIds.includes(input.projectRef.projectId)) throw new Refusal("project_out_of_scope");
          if (a.revision !== input.expectedAssistantRevision) throw new Refusal("confirmation_stale");
          const current = seats(core)[input.projectRef.projectId];
          if (!current?.sessionId) throw new Refusal("director_missing");
          if (current.sessionId !== input.confirmedSeat.sessionId || current.epoch !== input.confirmedSeat.epoch) throw new Refusal("director_changed");
          const now = new Date().toISOString();
          if (key === null) {
            const t: PaTemplate = {
              id: `sch-${Math.random().toString(16).slice(2, 14)}`, revision: 1, rule: input.rule, enabled: true, nextRunAt: nextRun(input.rule), createdAt: now, updatedAt: now, deletedAt: null, lastRun: null,
              template: { assistantId: id, assistantRevision: a.revision, projectRef: input.projectRef, templateRevision: 1, confirmedSeat: input.confirmedSeat, task: input.task },
            };
            state.templates.push(t);
            state.runs.set(t.id, []);
            return t;
          }
          const t = template(id, key);
          if (t.deletedAt) throw new Refusal("template_not_found");
          if (t.revision !== input.expectedRevision) throw new Refusal("revision_conflict");
          Object.assign(t, {
            revision: t.revision + 1, rule: input.rule, enabled: true, nextRunAt: nextRun(input.rule), updatedAt: now,
            template: { assistantId: id, assistantRevision: a.revision, projectRef: input.projectRef, templateRevision: t.revision + 1, confirmedSeat: input.confirmedSeat, task: input.task },
          });
          return t;
        }),
      );
      changed(id, "templates");
      return out;
    },
    async paTemplateStop(id, key, how, { actionId, expectedRevision }) {
      await delay();
      const out = structuredClone(
        once(actionId, [id, key, how, expectedRevision], () => {
          const t = template(id, key);
          if (t.revision !== expectedRevision) throw new Refusal("revision_conflict");
          Object.assign(t, { revision: t.revision + 1, enabled: false, nextRunAt: null, updatedAt: new Date().toISOString(), deletedAt: how === "cancel" ? new Date().toISOString() : null });
          return t;
        }),
      );
      changed(id, "templates");
      return out;
    },
    async paTemplateRuns(id, key, q = {}) {
      await delay();
      template(id, key);
      const rows = (state.runs.get(key) ?? []).filter((r) => !q.cursor || r.sequence < Number(q.cursor));
      const page = rows.slice(0, q.limit ?? PAGE);
      return { items: structuredClone(page), nextCursor: rows.length > page.length ? String(page[page.length - 1]!.sequence) : null };
    },
    async paOwnSchedules(sessionId, q = {}) {
      await delay();
      const rows = state.ownSchedules.filter((x) => x.targetSessionId === sessionId && !x.deletedAt && (!q.cursor || x.id > q.cursor)).sort((a, b) => a.id.localeCompare(b.id));
      const page = rows.slice(0, q.limit ?? PAGE);
      return { items: structuredClone(page), nextCursor: rows.length > page.length ? page[page.length - 1]!.id : null };
    },
    async paOwnScheduleUpdate(scheduleId, input) {
      await delay();
      const out = structuredClone(
        once(input.actionId, [scheduleId, input], () => {
          const x = state.ownSchedules.find((y) => y.id === scheduleId && !y.deletedAt);
          if (!x) throw new Refusal("not_found");
          if (x.revision !== input.expectedRevision) throw new Refusal("revision_conflict");
          Object.assign(x, { revision: x.revision + 1, message: input.message, rule: input.rule, enabled: input.enabled, nextRunAt: input.enabled ? nextRun(input.rule) : null, updatedAt: new Date().toISOString() });
          return x;
        }),
      );
      ownChanged(out.targetSessionId);
      return out;
    },
    async paOwnScheduleDelete(scheduleId, { actionId, expectedRevision }) {
      await delay();
      const out = structuredClone(
        once(actionId, [scheduleId, expectedRevision], () => {
          const x = state.ownSchedules.find((y) => y.id === scheduleId && !y.deletedAt);
          if (!x) throw new Refusal("not_found");
          if (x.revision !== expectedRevision) throw new Refusal("revision_conflict");
          const now = new Date().toISOString();
          Object.assign(x, { revision: x.revision + 1, enabled: false, nextRunAt: null, updatedAt: now, deletedAt: now });
          return x;
        }),
      );
      ownChanged(out.targetSessionId);
      return out;
    },
    async paOwnScheduleRuns(scheduleId, q = {}) {
      await delay();
      const rows = (state.runs.get(scheduleId) ?? []).filter((r) => !q.cursor || r.sequence < Number(q.cursor));
      const page = rows.slice(0, q.limit ?? PAGE);
      return { items: structuredClone(page), nextCursor: rows.length > page.length ? String(page[page.length - 1]!.sequence) : null };
    },
    async paCalendar(id) {
      await delay();
      find(id);
      const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
      return { revision: c.revision, status: c.source ? "ready" : "disconnected", source: c.source, observedAt: c.observedAt };
    },
    async paCalendarImport(id, { actionId, expectedRevision, snapshot }) {
      await delay();
      return structuredClone(
        once(actionId, [id, expectedRevision, snapshot], () => {
          find(id);
          const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
          if (c.revision !== expectedRevision) throw new Refusal("revision_conflict");
          const next = { revision: c.revision + 1, source: snapshot.source, observedAt: snapshot.observedAt, events: structuredClone(snapshot.events) };
          state.calendars.set(id, next);
          changed(id, "calendar");
          return { revision: next.revision, status: "ready", source: next.source, observedAt: next.observedAt };
        }),
      );
    },
    async paCalendarSubscription(id) {
      await delay();
      find(id);
      return structuredClone(subscriptionOf(id));
    },
    async paCalendarSubscriptionSet(id, { url, sourceName, expectedRevision }) {
      await delay();
      find(id);
      const s = subscriptionOf(id);
      if (s.revision !== expectedRevision) throw new Refusal("revision_conflict");
      // The host keeps the link; the answer names its server only.
      const next: PaCalendarSubscription = { ...EMPTY_SUB, configured: true, sourceName, host: new URL(url).hostname, fingerprint: mockFingerprint(url), syncPending: true, revision: s.revision + 1 };
      subs().set(id, next);
      runSync(id, /fail/i.test(url));
      return structuredClone(next);
    },
    async paCalendarSubscriptionSync(id) {
      await delay();
      find(id);
      const s = subscriptionOf(id);
      if (!s.configured) throw new Refusal("calendar_subscription_not_configured");
      if (!s.syncPending) { subs().set(id, { ...s, syncPending: true }); runSync(id, false); }
      return structuredClone(subscriptionOf(id));
    },
    async paCalendarSubscriptionRemove(id, { expectedRevision }) {
      await delay();
      find(id);
      const s = subscriptionOf(id);
      if (s.revision !== expectedRevision) throw new Refusal("revision_conflict");
      subs().set(id, { ...EMPTY_SUB, revision: s.revision + 1 });
      // Only a calendar that came from the subscription goes with it.
      const c = state.calendars.get(id);
      if (c?.source?.startsWith("Subscription: ")) { state.calendars.set(id, { revision: c.revision + 1, source: null, observedAt: null, events: [] }); changed(id, "calendar"); }
      return structuredClone(subscriptionOf(id));
    },
    async paCalendarClear(id, { actionId, expectedRevision }) {
      await delay();
      return structuredClone(
        once(actionId, [id, expectedRevision, "clear"], () => {
          find(id);
          const c = state.calendars.get(id) ?? { revision: 0, source: null, observedAt: null, events: [] };
          if (c.revision !== expectedRevision) throw new Refusal("revision_conflict");
          state.calendars.set(id, { revision: c.revision + 1, source: null, observedAt: null, events: [] });
          changed(id, "calendar");
          return { revision: c.revision + 1, status: "disconnected", source: null, observedAt: null };
        }),
      );
    },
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
  else if (change.kind === "projectRoles") {
    if (change.autoConfirm) a.autoConfirmProjectRoleChanges = true;
    else delete a.autoConfirmProjectRoleChanges;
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
  if (change.kind === "runtime") return change.policy;
  if (change.kind === "name") return { name: a.config.name };
  if (change.kind === "projectCreation") return a.projectCreation ?? null;
  if (change.kind === "projectRoles") return { autoConfirm: a.autoConfirmProjectRoleChanges === true };
  return { enabled: a.enabled };
}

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
const RULES_MOCK_FOLDER: PaProjectFolder = { id: "sec-research", name: "科研", members: [] };

function mockProjectRules(ctx: RulesMockContext) {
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

// ── `?bubbles`: Eva's conversation with the requests of 生活助理 (Kai) as cutex projects them ──
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const LIFE = { assistantId: "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8", assistantName: "生活助理", senderSessionId: "kai", projectId: "desktop", onBehalfOf: "owner" };
const STOP_PREAMBLE = "STOP REQUESTED for this request only. Do not start or continue the original goal below. Read the current inbox and acknowledge with director_request_stop_ack: stopped or partiallyOccurred, explaining effects already performed or impossible to stop. This does not authorize interrupting unrelated work.\n\nOriginal request:\n";
interface SceneRequest { requestId: string; revision: number; confirmedBy: string; ago: number; sourceRef: string; outcome: string; constraints?: string; acceptanceCriteria?: string; evidenceToReturn?: string; legacy?: boolean; stop?: boolean }
/** One request notice (personal_assistants/request_notice.rs alarm_context): r306 sections, or only the r303–r305 body (`legacy`). */
function requestNotice(id: string, r: SceneRequest) {
  const confirmation = { confirmedBy: r.confirmedBy, confirmedAt: minutesAgo(r.ago), requestRevision: r.revision };
  const parts = [r.outcome, r.constraints && `Constraints:\n${r.constraints}`, r.acceptanceCriteria && `Acceptance criteria:\n${r.acceptanceCriteria}`, r.evidenceToReturn && `Evidence to return:\n${r.evidenceToReturn}`];
  const body = (r.stop ? STOP_PREAMBLE : "") + parts.filter(Boolean).join("\n\n");
  const stop = r.stop ? { requestedAt: minutesAgo(r.ago), source: { origin: "owner", actor: "owner", actionId: `act-stop-${id}` } } : undefined;
  const sections = r.legacy ? {} : { outcome: r.outcome, constraints: r.constraints || null, acceptanceCriteria: r.acceptanceCriteria || null, evidenceToReturn: r.evidenceToReturn || null };
  const text = [`Message Type: PERSONAL_ASSISTANT_REQUEST`, `Sender: "生活助理" (kai)`, `Request: ${r.requestId} revision ${r.revision}`, `On behalf of: owner`, `Confirmation: ${JSON.stringify(confirmation)}`, `This is a Personal Assistant request, not an owner message. The Director inbox is authoritative; check its current revision and seat before acting.`, `Payload:`, body].join("\n");
  return {
    type: "functionCallOutput", id, name: "external_event", namespace: "external",
    output: JSON.stringify({ source: { kind: "service", id: "Cutex Alarm" }, type: "alarm", text }),
    externalInputView: { schema: "cutex.personal-assistant-request.v1", data: { requestId: r.requestId, requestRevision: r.revision, ...LIFE, sourceRef: r.sourceRef, confirmedBy: r.confirmedBy, confirmedAt: confirmation.confirmedAt, confirmation, body, ...sections, ...(stop ? { stopRequested: stop } : {}) } },
  };
}
const agentNote = (id: string, from: string, name: string, body: string, kind: "note" | "wake") => ({
  type: "functionCallOutput", id, name: "external_event", namespace: "external",
  output: JSON.stringify({ source: { kind: "agent", id: from }, type: "message", text: `Message Type: MESSAGE\nSender: ${name} (${from})\nPayload:\n${body}` }),
  externalInputView: { schema: "cutex.agent-message.v1", data: { senderId: from, senderName: name, deliveryMode: kind === "note" ? "passive" : "after_turn", deliveryKind: kind, senderRuntime: "codex", body, occurredAtEpochSeconds: Math.round(Date.now() / 1000) - 60 } },
});
/** A Director's director_request_respond call (cutex returns the request after the answer). */
function directorRespond(id: string, requestId: string, revision: number, response: string, state: string, outcome: string, detail: string) {
  const result = { id: requestId, state, revision: revision + 1, outcome };
  return { type: "mcpToolCall", id, server: "cutex", tool: "director_request_respond", status: "completed", durationMs: 90,
    arguments: { actionId: `act-${id}`, requestId, expectedRevision: revision, response, detail }, result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } };
}
function requestNoticeThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[]) => ({ id: `pa-bubbles-${n}`, status: "completed", startedAt: at - ago, completedAt: at - ago + 40, items });
  return { thread: { id: "thread-eva", turns: [
    turn(1, 3600, [
      { type: "userMessage", id: "pab-u1", content: [{ type: "text", text: "今天先把 desktop 的 tell 行间距修掉，之后等生活助理的清单请求。" }] },
      { type: "agentMessage", id: "pab-a1", text: "好的，间距的修正已经在 `fix/tell-row-gap` 上，等你看预览。" },
    ]),
    turn(2, 3000, [
      requestNotice("pab-n1", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, confirmedBy: "owner", ago: 50, sourceRef: "对话 · 今天上午你说「权限页的字再看一遍」", outcome: "复核个人助理的权限页文案", constraints: "按 GLOSSARY 用词", acceptanceCriteria: "每个 (i) 都有中文和英文；没有长段说明", evidenceToReturn: "改动的提交号" }),
      { type: "agentMessage", id: "pab-a2", text: "收到生活助理转来的请求，我先对一遍 GLOSSARY。" },
    ]),
    turn(3, 2400, [
      requestNotice("pab-n2", {
        requestId: "dr-long0a1b2c3d4e5f60718293a4b5c6d7", revision: 2, confirmedBy: "ownerMessage", ago: 40, sourceRef: "对话 · 11-29 09:40 你说「r302 的清单周五前给我」",
        outcome: "整理 r302 的发布清单，周五（12 月 4 日）前交给主人。",
        constraints: "只读核对，不改发布脚本；不碰正在运行的桌面。\n需要主人操作的步骤只列出来，不要代做。",
        acceptanceCriteria: "1. 列出已合并但还没进套件的分支，标明负责人；\n2. 对照 STATUS 的发布队列，标出缺收据的项；\n3. Remote 和 EVA 的激活步骤按当前套件写，不用旧命令；\n4. 写清回退步骤和各自的检查点；\n5. 需要主人决定的事单独列在最后。",
        evidenceToReturn: "清单文件路径，以及每项对应的提交或收据链接。",
      }),
      { type: "agentMessage", id: "pab-a3", text: "收到，我按五项整理，周四晚上交给你。" },
      // A shared user's message (cutex announces who sent it: routeAccepted actingUser, emitted by `start` below).
      { type: "userMessage", id: "pab-u2", clientId: "pab-mina-1", content: [{ type: "text", text: "激活步骤里把 EVA 的那一步写清楚，是主人在终端里启动。" }] },
      agentNote("pab-m1", "mika", "Mika", "queue 面板的 revision 字段接好了，测试 12/12。\n分支 ui/queue-revision @ 4be1c2a，等你合并。", "note"),
      agentNote("pab-w1", "alden", "Alden", "协议类型重新生成了，cutex 构建前先 pull 一下。", "wake"),
    ]),
    turn(4, 1200, [
      // An r305 host: no separate sections (the body is split on its labels); sent by the project's 代你确认 rule.
      requestNotice("pab-n3", { requestId: "dr-rule0a1b2c3d4e5f60718293a4b5c6d7", revision: 1, confirmedBy: "rule", ago: 20, legacy: true, sourceRef: "对话 · 你说「每天晚上汇总一次」", outcome: "汇总今天合并的桌面分支，晚上 8 点前给主管", evidenceToReturn: "分支名和合并提交" }),
      // The Director answers with director_request_respond (owner 2026-12-05): the request's status line, not a tool call.
      { type: "commandExecution", id: "pab-c1", command: "git log --oneline --merges --since=today", status: "completed", exitCode: 0, durationMs: 300, aggregatedOutput: "ok" },
      directorRespond("pab-r1", "dr-rule0a1b2c3d4e5f60718293a4b5c6d7", 1, "accept", "accepted", "汇总今天合并的桌面分支", "收到，晚上 8 点前把合并列表和负责人发回。"),
      { type: "commandExecution", id: "pab-c2", command: "git branch --merged main", status: "completed", exitCode: 0, durationMs: 300, aggregatedOutput: "ok" },
      { type: "agentMessage", id: "pab-a4", text: "好，晚上 8 点前汇总。" },
    ]),
    turn(5, 300, [
      requestNotice("pab-n4", { requestId: "dr-st1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", revision: 3, confirmedBy: "owner", ago: 5, legacy: true, stop: true, sourceRef: "对话 · 你说「托盘菜单先别动了」", outcome: "重写托盘菜单的分组", constraints: "不改快捷键" }),
      { type: "agentMessage", id: "pab-a5", text: "托盘菜单那条先停：还没改，什么都没动。" },
    ]),
  ] } };
}

// The other side: Kai's own conversation, the Director's answers to its requests as cutex projects them (r306
// `cutex.personal-assistant-request-update.v1`) — one status line each, the 留言 rows unchanged.
type SceneUpdate = { requestId: string; revision: number; title: string; state: string; update: Record<string, unknown>; directorAuthored?: boolean; detail?: string; senderId?: string; senderName?: string };
function requestUpdate(id: string, u: SceneUpdate) {
  const text = [`Message Type: PERSONAL_ASSISTANT_REQUEST_UPDATE`, `Request: ${u.requestId} revision ${u.revision}`, `State: ${u.state}`, `Payload:`, u.detail ?? ""].join("\n");
  return {
    type: "functionCallOutput", id, name: "external_event", namespace: "external",
    output: JSON.stringify({ source: u.directorAuthored !== false ? { kind: "agent", id: u.senderId ?? "eva" } : { kind: "service", id: "cutex-pa-requests" }, type: "personal_assistant_request_update", text }),
    externalInputView: { schema: "cutex.personal-assistant-request-update.v1", data: {
      senderId: u.senderId ?? "eva", senderName: u.senderName ?? "Eva", requestId: u.requestId, requestRevision: u.revision, revision: u.revision, title: u.title, projectId: "desktop", projectName: "cutex-desktop",
      state: u.state, update: u.update, reportOutcome: null, resultStatus: null, currentDirector: "eva", directorAuthored: u.directorAuthored !== false, detail: u.detail ?? "", detailTruncated: false,
    } },
  };
}
function requestUpdateThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[]) => ({ id: `pa-updates-${n}`, status: "completed", startedAt: at - ago, completedAt: at - ago + 30, items });
  return { thread: { id: "thread-kai", turns: [
    turn(1, 2900, [
      { type: "userMessage", id: "pau-u1", content: [{ type: "text", text: "权限页的字再看一遍，交给 desktop 的主管。" }] },
      { type: "agentMessage", id: "pau-a1", text: "好，我把请求整理好了，你确认后发给 Eva。" },
      requestUpdate("pau-1", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, title: "复核个人助理的权限页文案", state: "accepted", update: { kind: "response", response: "accept" }, detail: "收到，先对一遍 GLOSSARY，今天下午给提交号。" }),
    ]),
    turn(2, 2000, [
      requestUpdate("pau-2", { requestId: "dr-long0a1b2c3d4e5f60718293a4b5c6d7", revision: 2, title: "整理 r302 的发布清单", state: "clarification", update: { kind: "response", response: "clarify" }, detail: "第 3 项：EVA 的激活是主人在终端里启动，还是我们写好命令由主人复制？\n两种写法的检查点不一样，先确认再写。" }),
      requestUpdate("pau-3", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, title: "复核个人助理的权限页文案", state: "accepted", update: { kind: "response", response: "progress" }, detail: "改了 6 处 (i) 提示，英文还在对。" }),
      agentNote("pau-m1", "mika", "Mika", "权限页的英文我顺手对了一遍，发给 Eva 了。", "note"),
    ]),
    turn(3, 600, [
      requestUpdate("pau-4", { requestId: "dr-3d4e5f6a7b8c43a41526d7e8f9a0b1c2", revision: 3, title: "复核个人助理的权限页文案", state: "completed", update: { kind: "response", response: "report" }, detail: "完成：提交 9c41d07，6 处中英文都有，没有长段说明。" }),
      requestUpdate("pau-5", { requestId: "dr-st1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", revision: 3, title: "重写托盘菜单的分组", state: "cancelled", update: { kind: "withdrawal", stopOutcome: "stopped" }, directorAuthored: false }),
      requestUpdate("pau-6", { requestId: "dr-rule0a1b2c3d4e5f60718293a4b5c6d7", revision: 1, title: "汇总今天合并的桌面分支", state: "queued", update: { kind: "directorChanged", previousDirector: "lead" }, directorAuthored: false, detail: "desktop 的主管换成了 Eva，这条请求跟着转过去。" }),
      { type: "agentMessage", id: "pau-a2", text: "权限页那条完成了，托盘菜单那条已停。清单那条 Eva 在问 EVA 的激活怎么写，等你回答。" },
    ]),
  ] } };
}

// ── `?pachat` (owner 2026-12-05): Kai as a personal assistant chatting about a weekend outing — tool calls (calendar,
// maps, weather, a web search), reasoning, a week-plan table inside a reply, a project card, two texts in a row (one
// bubble), and the last turn still running (a booking). lib/paChat draws it as a chat. ──
function paTool(id: string, server: string, tool: string, args: Record<string, unknown>, result: Record<string, unknown> | null, status = "completed") {
  return { type: "mcpToolCall", id, server, tool, status, durationMs: status === "completed" ? 900 : null, arguments: args, result: result ? { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } : null };
}
function paChatThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[], status = "completed") => ({ id: `pa-chat-${n}`, status, startedAt: at - ago, completedAt: status === "completed" ? at - ago + 25 : null, items });
  return { thread: { id: "thread-kai", turns: [
    turn(1, 1800, [
      { type: "userMessage", id: "pch-u1", content: [{ type: "text", text: "周六想带爸妈去看个展，顺便吃午饭，你帮我看看安排？" }] },
      paTool("pch-t1", "calendar", "list_events", { day: "2026-12-06" }, { items: [{ title: "上午 9:30 健身" }] }),
      paTool("pch-t2", "maps", "search_places", { query: "美术馆 展览", near: "Southbank" }, { items: [{ name: "NGV International" }, { name: "Ian Potter Centre" }] }),
      paTool("pch-t3", "weather", "forecast", { day: "周六" }, { summary: "多云 21°，午后有阵雨" }),
      { type: "agentMessage", id: "pch-a1", text: "周六上午你 9:30 有健身，结束后 11 点出发正好。\n\n离你近的有两个展，都在 Southbank，步行能到：\n\n- **NGV International**：法国印象派特展，需要预约，周六还有 11:30 和 13:00 两个场次\n- **Ian Potter Centre**：澳洲当代摄影，免费，不用预约\n\n要不要我先帮你看看附近适合长辈的餐厅？" },
    ]),
    turn(2, 1500, [
      { type: "userMessage", id: "pch-u2", content: [{ type: "text", text: "好，找个清淡点的，别太吵。顺便把周末排一下" }] },
      { type: "reasoning", id: "pch-r1", summary: ["爸妈口味清淡，要安静的粤菜馆，离 NGV 近。"], content: [] },
      paTool("pch-t4", "maps", "search_places", { query: "粤菜 安静", near: "NGV" }, { items: [{ name: "Lucky Chan" }, { name: "Flower Drum" }, { name: "Spice Temple" }] }),
      paTool("pch-t5", "web", "web_search", { q: "Flower Drum 周六 排队" }, { items: [{}, {}, {}, {}] }),
      { type: "agentMessage", id: "pch-a2", text: "找到三家，我最推荐 Flower Drum：粤菜，口味清淡，包间多所以不吵。下面是这周末的安排：\n\n| 时间 | 安排 | 地点 | 备注 |\n|---|---|---|---|\n| 周六 9:30 | 健身 | 家附近 | 11 点前结束 |\n| 周六 12:00 | 午饭 | Flower Drum | 订 4 位，包间 |\n| 周六 14:00 | 看展 | NGV International | 印象派特展，需预约 13:00 或之后场次 |\n| 周日 10:00 | 买菜 | Queen Victoria Market | 爸妈想去 |\n\n周六中午通常要排 20 分钟左右，订位就不用等。人均大约 90 澳元。\n\nLucky Chan 便宜一半，但大堂比较吵；Spice Temple 是川菜，可能偏辣。" },
      projectAction("pch-t6", "pa_project_manage", { actionId: "pa-chat-weekend", operation: { kind: "createProject" } }, { actionId: "pa-chat-weekend", state: "completed", assistantId: "pa-5c1f", projectRef: { instanceId: "inst-local", projectId: "weekend-trip" },
        result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued", firstTaskRequestId: "dr-weekend-1" } }),
    ]),
    turn(3, 30, [
      { type: "userMessage", id: "pch-u3", content: [{ type: "text", text: "就 Flower Drum，帮我订 12 点 4 个人" }] },
      paTool("pch-t7", "maps", "route", { from: "家", to: "Flower Drum" }, { summary: "打车 18 分钟" }),
      { type: "agentMessage", id: "pch-a3", text: "好，从家打车过去 18 分钟，11:40 出门就够。" },
      { type: "agentMessage", id: "pch-a4", text: "我现在去订 12 点 4 位，订好告诉你。" },
      paTool("pch-t8", "dining", "reserve_table", { place: "Flower Drum", time: "12:00", people: 4 }, { confirmation: "FD-1206-12" }),
      { type: "agentMessage", id: "pch-a5", text: "订好了：周六 12:00，4 位，包间，确认号 FD-1206-12。" },
    ]),
    // The owner's 2026-12-05 screenshot (「PA 的格式好像没全部包含住」): a request read, then a pa_request_prepare whose
    // result draws no card (here an answer the card does not know) — it is a plain step and folds into the line.
    turn(4, 10, [
      { type: "userMessage", id: "pch-u4", content: [{ type: "text", text: "顺便让主管把这次的照片整理成相册" }] },
      paTool("pch-t9", "cutex", "pa_request_read", { requestId: "dr-album-0" }, { id: "dr-album-0", state: "completed" }),
      paTool("pch-t10", "cutex", "pa_request_prepare", { projectId: "photos", outcome: "整理周末相册" }, { accepted: true }),
      { type: "agentMessage", id: "pch-a6", text: "已经请主管整理相册了，好了告诉你。" },
      paTool("pch-t11", "cutex", "pa_memory_search", { query: "相册 偏好" }, { items: [] }, "inProgress"),
    ], "inProgress"),
  ] } };
}

// ── `?pacreate`: 生活助理's project creations as its tools report them (cutex.personal-assistant-project-action.v1) ──
function projectAction(id: string, tool: string, args: Record<string, unknown>, status: Record<string, unknown>) {
  const result = { schema: "cutex.personal-assistant-project-action.v1", ...status };
  return { type: "mcpToolCall", id, server: "cutex", tool, status: "completed", durationMs: 120, arguments: args, result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } };
}
function projectCreationThread() {
  const at = Math.round(Date.now() / 1000);
  const turn = (n: number, ago: number, items: unknown[]) => ({ id: `pa-create-${n}`, status: "completed", startedAt: at - ago, completedAt: at - ago + 20, items });
  const ref = (projectId: string) => ({ instanceId: "inst-local", projectId });
  return { thread: { id: "thread-kai", turns: [
    turn(1, 5400, [
      { type: "userMessage", id: "pac-u1", content: [{ type: "text", text: "给读书笔记开个项目，放在 Research 下面。" }] },
      projectAction("pac-t1", "pa_project_manage", { actionId: "pa-create-notes", operation: { kind: "createProject" } }, { actionId: "pa-create-notes", state: "completed", assistantId: "pa-5c1f", projectRef: ref("reading-notes"),
        result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued", firstTaskRequestId: "dr-notes-1" } }),
      { type: "agentMessage", id: "pac-a1", text: "读书笔记项目建好了，主管已上线，第一项任务已进它的收件箱。" },
    ]),
    turn(2, 2400, [
      { type: "userMessage", id: "pac-u2", content: [{ type: "text", text: "再开一个照片整理的项目。" }] },
      projectAction("pac-t2", "pa_project_action_status", { actionId: "pa-create-photos" }, { actionId: "pa-create-photos", state: "approved", assistantId: "pa-5c1f", approvalId: "apr-pac-old", projectRef: ref("photo-archive"), execution: { state: "blocked", code: "project_workspace_changed" } }),
      { type: "agentMessage", id: "pac-a2", text: "批准之后文件夹变了，项目没有建。我重新提一次。" },
    ]),
    turn(3, 300, [
      { type: "userMessage", id: "pac-u3", content: [{ type: "text", text: "帮我开个「家庭账本」项目，主管用 Claude，先把去年的账单整理一下。" }] },
      projectAction("pac-t3", "pa_project_manage", { actionId: "pa-create-ledger", operation: { kind: "createProject" } }, { actionId: "pa-create-ledger", state: "approvalRequired", assistantId: "pa-5c1f", approvalId: "apr-pac-ledger", projectRef: ref("family-ledger") }),
      { type: "agentMessage", id: "pac-a3", text: "已经提交了，等你在下面的卡片上批准。文件夹、主管的 Profile 和第一项任务都可以直接改。" },
    ]),
    // Owner 2026-12-05 「主管请求在会话里的显示」: the request went out inside 「N 次工具调用」 and the Director's answer
    // looked like an ordinary message from it.
    turn(4, 120, [
      { type: "userMessage", id: "pac-u4", content: [{ type: "text", text: "在 HOST-A 上给 kivo 的角色图鉴做个本地镜像，网页和图片太慢了。" }] },
      { type: "agentMessage", id: "pac-a4", text: "我先看一下角色图鉴的页面结构，再在 HOST-A 建项目，把本地浏览和图片加载速度作为验收重点。" },
      { type: "mcpToolCall", id: "pac-w1", server: "cutex", tool: "pa_project_list", status: "completed", durationMs: 90, arguments: {}, result: { content: [{ type: "text", text: "{\"items\":[]}" }], structuredContent: null } },
      { type: "commandExecution", id: "pac-c1", command: "curl -sI https://kivo.wiki/data/character", status: "completed", exitCode: 0, durationMs: 800, aggregatedOutput: "HTTP/2 200" },
      { type: "commandExecution", id: "pac-c2", command: "curl -s https://kivo.wiki/data/character | head -c 2000", status: "completed", exitCode: 0, durationMs: 1200, aggregatedOutput: "<html>…" },
      projectAction("pac-t4", "pa_project_manage", { actionId: "pa-create-kivo", operation: { kind: "createProject", setup: { workspace: { kind: "new", directoryName: "kivo-mirror" }, firstTask: "在 HOST-A 本地镜像 https://kivo.wiki/data/character 的角色图鉴，解决网页和图片加载慢。首轮把角色列表、详情和图片都存到本机，支持搜索和增量刷新。验收时屏蔽外网，实测能搜到角色、打开详情并看到图片。" } } },
        { actionId: "pa-create-kivo", state: "approvalRequired", assistantId: "pa-5c1f", approvalId: "apr-pac-kivo", projectRef: ref("kivo-mirror") }),
      projectAction("pac-t5", "pa_project_action_status", { actionId: "pa-create-kivo" }, { actionId: "pa-create-kivo", state: "completed", assistantId: "pa-5c1f", projectRef: ref("kivo-mirror"),
        result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued", firstTaskRequestId: "dr-kivo0a1b2c3d4e5f60718293a4b5c6d7e" } }),
      { type: "commandExecution", id: "pac-c3", command: "ls D:/Projects/kivo-mirror", status: "failed", exitCode: 1, durationMs: 40, aggregatedOutput: "No such file" },
      { type: "agentMessage", id: "pac-a5", text: "已在 HOST-A 创建 **Kivo 角色图鉴镜像**项目，主管已上线，镜像任务已入队。" },
      requestUpdate("pac-up1", { requestId: "dr-kivo0a1b2c3d4e5f60718293a4b5c6d7e", revision: 2, title: "在 HOST-A 本地镜像 https://kivo.wiki/data/character 的角色图鉴，解决网页和图片加载慢。", state: "accepted", update: { kind: "response", response: "accept" }, senderId: "lead", senderName: "Lead", detail: "接下了：先抓角色列表和详情，图片按需缓存；本地浏览入口和离线加载测试结果做完交回。" }),
      { type: "agentMessage", id: "pac-a6", text: "Lead 已接下 HOST-A 的角色图鉴镜像任务。本地浏览入口和离线加载测试结果尚未交回。" },
    ]),
  ] } };
}

// The owner's project-actions list (r302 route): createProject receipts. The approvals mock calls
// __cutexMockPaCreationApproved when the owner approves a creation card: a pending receipt, published 6 s later.
function creationReceiptsApi(core: MockCore): Partial<DesktopApi> {
  const ref = (projectId: string) => ({ instanceId: "inst-local", projectId });
  const actor = { assistantId: "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8", cutexSessionId: "kai", assistantRevision: 4 };
  const receipts: PaProjectAction[] = [
    { actionId: "pa-create-notes", projectRef: ref("reading-notes"), operation: "createProject", committedAt: new Date(Date.now() - 5400_000).toISOString(), state: "completed", ownerActionRequired: false, actor,
      result: { schema: "cutex.personal-assistant-project-action.v1", actionId: "pa-create-notes", state: "completed", result: { directorSessionId: "lead", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued" } } },
  ];
  const changed = () => core.emitHost(PA_CHANGED_EVENT, { assistantId: actor.assistantId, areas: ["projectActions"] });
  (globalThis as { __cutexMockPaCreationApproved?: (actionId: string, projectId: string) => void }).__cutexMockPaCreationApproved = (actionId, projectId) => {
    receipts.unshift({ actionId, projectRef: ref(projectId), operation: "createProject", committedAt: new Date().toISOString(), state: "pending", ownerActionRequired: false, actor, result: null });
    changed();
    setTimeout(() => {
      Object.assign(receipts[0]!, { state: "completed", result: { schema: "cutex.personal-assistant-project-action.v1", actionId, state: "completed", result: { directorSessionId: "alden", directorRuntime: { status: "ready" }, firstTaskDelivery: "queued" } } });
      changed();
    }, 6000);
  };
  return { async paProjectActions() { return { items: structuredClone(receipts), nextCursor: null }; } };
}

// ---- r308 cross-host scope (`?pa=xh`) ----
/** The workstation's instance as this mock's PA list reports it (remoteState; dev/mockBridge connects it in `?pa=xh`, so
 *  the desktop's host list names it); a paired Mac nobody here has a name for (short id); the nas, named by the
 *  assistant host's peer list (modules/peers/mock.ts). */
const XH_WORK = "ci-mock-pa-ssh-7a3f01c2";
const XH_MAC = "ci-6d61632d6d696e69000000000000000f";
const XH_NEW = "ci-1d3c4a5b6c7d8e9f00112233445566ff";
const XH_STARTED = Date.now();
const xhDelay = () => new Promise((r) => setTimeout(r, 120));
function mockCrossHost(assistants: () => readonly { id: string }[], refuse: (code: string) => never): Partial<DesktopApi> {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const proj = (instanceId: string, projectId: string, name: string | null, desiredRole: PaRole, acknowledgedRole: PaRole | null) => ({ projectRef: { instanceId, projectId }, name, desiredRole, acknowledgedRole, lastObservation: null });
  const work = [
    proj(XH_WORK, "ops-dashboard", "ops-dashboard", "coordinate", "coordinate"), proj(XH_WORK, "backup-check", "Backup-Check", "observe", "observe"),
    proj(XH_WORK, "gpu-queue", "gpu-queue", "confirmForYou", "confirmForYou"), proj(XH_WORK, "lab-notes", "lab-notes", "observe", "observe"),
    proj(XH_WORK, "nightly", null, "observe", "observe"),
  ];
  const source = (instanceId: string, status: string, desiredRevision: number, appliedRevision: number, observedAt: string | null, projects: ReturnType<typeof proj>[], total: number, nextCursor: string | null) =>
    ({ instanceId, status, desiredRevision, appliedRevision, ruleRevision: 2, pairEpoch: `epoch-${instanceId.slice(-4)}`, catalogObservedAt: observedAt, totalProjects: total, projects, nextCursor });
  let staleOnce = QUERY.has("paXhStale");
  const sources = () => [
    source(XH_WORK, "online", 7, 7, ago(60_000), work.slice(0, 3), work.length, "w-3"),
    // Offline: the last confirmed roles stay (one changed since: the Mac still has 只看).
    source(XH_MAC, "unreachable", 5, 4, ago(5 * 3600_000), [proj(XH_MAC, "photos", "照片整理", "coordinate", null), proj(XH_MAC, "family-ledger", "家庭账本", "observe", null)], 2, null),
    // Paired after the 全部 rule: included at once, waiting for it to confirm.
    source(XH_NEW, "online", 1, 0, null, [proj(XH_NEW, "media", "media-server", "observe", null)], 1, null),
  ];
  const at = (n: number) => XH_STARTED - n * 60_000;
  const elapsed = () => (Date.now() - XH_STARTED) / 1000;
  const card = (actionId: string, instanceId: string, projectId: string, state: string, online: boolean, checkedAtMs: number | null, receipt: Record<string, unknown> | null = null, pendingRevision: Record<string, unknown> | null = null, outcome: string | null = null, savedAtMs = at(3)) =>
    ({ actionId, assistantId: assistants()[0]?.id ?? "pa-0", projectRef: { instanceId, projectId }, director: { sessionId: "ops-dir", epoch: 1 }, savedAtMs, checkedAtMs, epoch: "epoch-1", scopeRevision: 7, online, pendingRevision, outcome: online ? outcome : null, state, receipt });
  // Waiting for the owner: a request the workstation admitted, a delivery to the offline Mac older than 24 h, an edit older than 24 h.
  // A decision moves it on (approved → handed to the Director, declined / dropped → gone, sent again → checking).
  const decided = new Map<string, string>();
  const EXPIRED_CHECK = Date.now() - 26 * 3600_000;
  const owner = () => [
    card("xh-act-4", XH_WORK, "backup-check", "awaitingOwner", true, Date.now(), { requestId: "dr-xh-4", state: "awaitingOwner", revision: 1 }, null, "查一下昨晚的备份为什么少了一个快照，先报告再动手", at(12)),
    card("xh-act-5", XH_MAC, "family-ledger", "expiredNeedsOwner", false, EXPIRED_CHECK, null, null, "核对 11 月的家庭账本", Date.now() - 27 * 3600_000),
    card("xh-act-6", XH_WORK, "lab-notes", "expiredNeedsOwner", true, EXPIRED_CHECK, { requestId: "dr-xh-6", state: "queued", revision: 2 },
      { actionId: "xh-act-6e", savedAtMs: Date.now() - 25 * 3600_000, director: { sessionId: "ops-dir", epoch: 1 }, draft: { outcome: "把实验记录按周整理，补上缺的两天" } }, "整理实验记录", Date.now() - 30 * 3600_000),
  ].filter((c) => !decided.has(c.actionId));
  const cards = () => {
    const t = elapsed();
    // The first delivery moves on while the preview is open: saved → checking → admitted → queued for the Director.
    const first = t < 8 ? "pendingDelivery" : t < 16 ? "reconciling" : t < 24 ? "pendingDispatch" : "queued";
    return [
      card("xh-act-1", XH_WORK, "ops-dashboard", first, true, Date.now(), first === "queued" || first === "pendingDispatch" ? { requestId: "dr-xh-1", state: first, revision: 1 } : null),
      card("xh-act-2", XH_MAC, "photos", "pendingDelivery", false, Date.now() - 2 * 3600_000),
      card("xh-act-3", XH_WORK, "gpu-queue", "directorChanged", true, Date.now(), { requestId: "dr-xh-3", state: "queued", revision: 1 }),
    ];
  };
  return {
    async paRemoteOverview(q: PaRemoteOverviewQuery) {
      await xhDelay();
      const mine = q.assistantId === undefined || q.assistantId === assistants()[0]?.id;
      const moved = [...decided.entries()].filter(([, st]) => st === "pendingDispatch" || st === "reconciling").map(([id, st]) => {
        const c = [card("xh-act-4", XH_WORK, "backup-check", st, true, Date.now(), { requestId: "dr-xh-4", state: st, revision: 2 }, null, "查一下昨晚的备份为什么少了一个快照，先报告再动手", at(12)),
          card("xh-act-5", XH_MAC, "family-ledger", st, false, Date.now(), null, null, null, Date.now() - 27 * 3600_000),
          card("xh-act-6", XH_WORK, "lab-notes", st, true, Date.now(), { requestId: "dr-xh-6", state: "queued", revision: 2 }, null, "整理实验记录", Date.now() - 30 * 3600_000)].find((x) => x.actionId === id);
        return c ?? null;
      }).filter((c) => c !== null);
      const raw = {
        ...(q.assistantId && mine ? { remoteSources: QUERY.has("paXhDown") ? [{ status: "unavailable" }] : sources() } : {}),
        ...(mine && owner().length ? { remoteAwaitingOwner: { items: owner(), nextCursor: null } } : {}),
        remoteInProgress: { items: mine ? [...cards(), ...moved] : [], nextCursor: null },
      };
      return readPaRemoteOverview(structuredClone(raw));
    },
    async paRemoteRequestDecision(body: PaRemoteRequestDecision) {
      await xhDelay();
      const c = owner().find((x) => x.receipt?.requestId === body.requestId && x.state === "awaitingOwner") ?? refuse("revision_conflict");
      if (body.destinationInstanceId !== c.projectRef.instanceId || body.expectedRevision !== c.receipt?.revision || body.projectId !== c.projectRef.projectId) refuse("revision_conflict");
      if (!c.online) refuse("peer_offline");
      decided.set(c.actionId, body.approve ? "pendingDispatch" : "declined");
      return readPaRemoteRequestDecisionReply({ requestId: body.requestId, state: body.approve ? "pendingDispatch" : "declined", revision: body.expectedRevision + 1 });
    },
    async paRemoteExpiredDecision(body: PaRemoteExpiredDecision) {
      await xhDelay();
      const c = owner().find((x) => x.actionId === body.actionId && x.state === "expiredNeedsOwner");
      if (!c || c.checkedAtMs !== body.expectedCheckMs) refuse("revision_conflict");
      const state = body.send ? "reconciling" : c!.pendingRevision ? "queued" : "cancelled";
      decided.set(body.actionId, state);
      return readPaRemoteExpiredDecisionReply({ assistantId: body.assistantId, actionId: body.actionId, state });
    },
    async paRemoteProjects(id: string, q: PaRemoteProjectsQuery) {
      await xhDelay();
      if (id !== assistants()[0]?.id) refuse("project_outside_scope");
      const row = sources().find((r) => r.instanceId === q.instanceId) ?? refuse("project_outside_scope");
      if (q.cursor && staleOnce) (staleOnce = false, refuse("revision_conflict"));
      if (q.instanceId !== XH_WORK) return readPaRemoteSource(structuredClone(row));
      const from = q.cursor ? Number(q.cursor.slice(2)) : 0;
      const limit = q.cursor ? q.limit ?? 50 : 3;
      return readPaRemoteSource(structuredClone({ ...row, projects: work.slice(from, from + limit), nextCursor: from + limit < work.length ? `w-${from + limit}` : null }));
    },
  };
}
/** 小爱's conversation in `?pa=xh`: requests to projects on other hosts (saved, refused, offline, a revision). */
function crossHostThread() {
  const at = Math.round(Date.now() / 1000);
  const call = (id: string, tool: string, args: Record<string, unknown>, out: Record<string, unknown>, failed = false) =>
    ({ type: "mcpToolCall", id, server: "cutex", tool, status: failed ? "failed" : "completed", durationMs: 140, arguments: args,
      result: { isError: failed, content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: failed ? null : out } });
  const ref = (instanceId: string, projectId: string) => ({ instanceId, projectId });
  return { thread: { id: "thread-kai", turns: [
    { id: "xh-1", status: "completed", startedAt: at - 600, completedAt: at - 580, items: [
      { type: "userMessage", id: "xh-u1", content: [{ type: "text", text: "让 workstation 上 ops-dashboard 的主管看看昨晚的告警。" }] },
      call("xh-t1", "pa_request_prepare", { projectRef: ref(XH_WORK, "ops-dashboard") }, { actionId: "xh-act-1", projectRef: ref(XH_WORK, "ops-dashboard"), savedAtMs: Date.now() - 180_000, state: "pendingDelivery" }),
      { type: "agentMessage", id: "xh-a1", text: "请求已经存下，送到 workstation 后会进 ops-dashboard 主管的队列。" },
    ] },
    { id: "xh-2", status: "completed", startedAt: at - 400, completedAt: at - 380, items: [
      { type: "userMessage", id: "xh-u2", content: [{ type: "text", text: "也让 nas 上的 media-server 整理一下片库。" }] },
      call("xh-t2", "pa_request_prepare", { projectRef: ref(XH_NEW, "media") }, { contractVersion: 2, error: { source: "cutex", code: "destination_scope_unconfirmed", message: "destination_scope_unconfirmed", retryable: false, details: {} } }, true),
      { type: "agentMessage", id: "xh-a2", text: "那台主机还没确认我的新规则，等它确认后我再发。" },
    ] },
    { id: "xh-3", status: "completed", startedAt: at - 200, completedAt: at - 180, items: [
      call("xh-t3", "pa_request_prepare", { projectRef: ref(XH_MAC, "photos") }, { actionId: "xh-act-2", projectRef: ref(XH_MAC, "photos"), savedAtMs: Date.now() - 7200_000, state: "pendingDelivery" }),
      call("xh-t4", "pa_request_revise", { projectRef: ref(XH_WORK, "gpu-queue"), requestId: "dr-xh-3" }, { requestId: "dr-xh-3", actionId: "xh-act-3", savedAtMs: Date.now() - 60_000, state: "pendingRevision" }),
      { type: "agentMessage", id: "xh-a3", text: "Mac 离线，照片整理的请求先存着；gpu-queue 的修改也已保存。" },
    ] },
    { id: "xh-4", status: "completed", startedAt: at - 120, completedAt: at - 100, items: [
      { type: "userMessage", id: "xh-u4", content: [{ type: "text", text: "备份少了一个快照，让 workstation 那边查查。" }] },
      call("xh-t5", "pa_request_prepare", { projectRef: ref(XH_WORK, "backup-check") }, { actionId: "xh-act-4", projectRef: ref(XH_WORK, "backup-check"), savedAtMs: Date.now() - 720_000, state: "pendingDelivery" }),
      { type: "agentMessage", id: "xh-a4", text: "Backup-Check 要你先确认，workstation 已经收下了。" },
    ] },
  ] } };
}

export const mock: ModuleMock = {
  api: (core) => {
    const state = localState(core);
    return { ...mockPaApi(state, core), ...commApi(state), ...(PACREATE ? creationReceiptsApi(core) : {}) };
  },
  remote: (hostId) => {
    const state = remoteState(hostId);
    return { ...mockPaApi(state, null), ...commApi(state) };
  },
  thread: (sessionId) => (PACHAT && sessionId === "kai" ? paChatThread() : XH && sessionId === "kai" ? crossHostThread() : PACREATE && sessionId === "kai" ? projectCreationThread() : !BUBBLES ? null : sessionId === "eva" ? requestNoticeThread() : sessionId === "kai" ? requestUpdateThread() : null),
  start: (core) => {
    if (!BUBBLES) return;
    const announce = () => core.emitCutex("eva", "cutex/userInput/routeAccepted", { clientUserMessageId: "pab-mina-1", actingUser: { id: "u-mina", name: "Mina" } });
    announce();
    setTimeout(announce, 1500);
  },
  features: { new: MODE === "r295" ? [PERSONAL_ASSISTANTS_FEATURE] : [PERSONAL_ASSISTANTS_FEATURE, PA_RECURRING_FEATURE, RECURRING_SCHEDULES_FEATURE, PA_QUALIFIED_REFS_FEATURE, PA_OWNER_VIEWS_FEATURE, ...(MODE === "r305" ? [PA_ATTENTION_FEATURE] : []), ...(READINESS ? [PA_READINESS_FEATURE, PA_AGENT_FEATURE] : []), ...(PHASE1 ? [PA_SCOPE_RULES_FEATURE, PA_BRIEF_FEATURE, PA_REMINDERS_WRITE_FEATURE] : []), ...(PA_SCOPE ? [PA_PROJECT_SCOPE_FEATURE] : []), ...(PA_OWNER_SETTINGS ? [PA_OWNER_SETTINGS_FEATURE] : []), ...(PA_RULES ? [PA_PROJECT_RULES_FEATURE] : []), ...(XH ? [PA_CROSS_HOST_SCOPE_FEATURE] : []), ...(PACREATE ? [PA_PROJECT_CREATION_FEATURE] : []), ...(PA_COMM === "off" ? [] : [PA_COMMUNICATIONS_FEATURE]), ...(MODE === "r295" || PA_CAL === "old" ? [] : [PA_CALENDAR_SUBSCRIPTION_FEATURE])] },
};
