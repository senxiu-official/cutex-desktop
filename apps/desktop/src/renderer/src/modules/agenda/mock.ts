// Browser-preview host for 项目议程 (cutex `project-agendas-v1`; contract docs/design/agenda-api.md v2, design
// docs/design/agenda-module.md). It answers in the domain shapes main's agendasApi reads from the host, with the host's
// codes: revision_conflict (a binding one carries {agendaId, bindingRevision}), not_found, agenda_disabled,
// action_id_conflict, invalid_request. Sample data (illustrative, not a real pilot status):
// - desktop: on by the owner; 「浏览器前后台共页」 (pinned, new results since its status), 「r330 发布」 (status over 7 days,
//   a stopped delegation and an unknown state), a paused and a closed one; some of the mock delegations filed under them.
// - demo: on; a research project's directions made by the owner with no delegations yet (「试验模型 X」「敏感性分析」).
// - other projects: the trial default (off).
// `?agendaoff`: desktop off as well. `?noagenda`: the host lacks the capability (raw `project-agendas-v1: absent`).
// `?agendaempty`: desktop on with no agendas. `?agendaApprovalConflict`: an approval's filing loses a race (the approval
// stands; the reply's agendaSelection is `{code: "revision_conflict", agendaId, bindingRevision}`).
// `?agendaApprovalPending`: the approved delegation is bound later (`{state: "pending"}`, then a changed event).
// `?agendaViewer`: a shared viewer's summary view (id, title, state, status line; no actions; refs / events 403).
// `?agendaToolHistory`: the demo Director's completed turn with agenda tool receipts.
// `&agendaHistoryCodeSamples`: include additional refusal and state receipts.
// `?nofeat=artifact-agenda`: legacy fixed references, without audience or automatic attachment.
// `?nofeat=project-agenda-pin-ops-v1`: an older host: pins change only by whole-order writes (setPinOrder), and the
// list has no `pinned`. With it (the default): pin / unpin / movePin over the project's whole order (every state; at
// most 100 pins), the list's and receipt's `pinned`, and the host's refusals (agenda_already_pinned, agenda_not_pinned,
// agenda_pin_at_end, agenda_pin_limit).
// The routing approval on the project 委托 page (modules/delegations/mock.ts) carries the agenda in its decision; that
// mock reaches this one through `window.__cutexMockAgendaApproval` (mocks never import each other; dev/mockTypes.ts).
import type { ModuleMock } from "../../dev/mockTypes";
import {
  AGENDA_CHANGED_EVENT, AGENDA_PIN_OPS_FEATURE, ARTIFACT_AGENDA_FEATURE, PROJECT_AGENDAS_FEATURE, type AgendaAction, type AgendaActionResult, type AgendaActor, type AgendaAskRef,
  type AgendaCounts, type AgendaDetail, type AgendaEvent, type AgendaLookupItem, type AgendaRef, type AgendaSettings, type AgendaState,
} from "../../../../shared/agendas";
import type { DesktopApi, JobResult } from "../../../../shared/ipc";
import { parseArtifactRef } from "../../../../shared/artifactStore";

const params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const now = Date.now();
const ago = (s: number) => new Date(now - s * 1000).toISOString();
const DAY = 86400;
/** The cutex host name the mock host reports (settings `hostId`, each askRef's `hostId`). */
const HOST = "local";
const LINKS = !(params.get("nofeat") ?? "").split(",").includes(ARTIFACT_AGENDA_FEATURE);
const PIN_OPS = !(params.get("nofeat") ?? "").split(",").includes(AGENDA_PIN_OPS_FEATURE);
const PIN_MAX = 100;
/** The project's whole pin order (every state), first to last. */
const pinnedOf = (agendas: Iterable<AgendaDetail>): string[] => [...agendas].filter((a) => a.pinOrder !== null).sort((a, b) => a.pinOrder! - b.pinOrder!).map((a) => a.agendaId);
// The same ids resolve in the artifact preview. The mock modules stay independent.
const REPORT = "af-3f9a1c2e7b8d4e05a1c2d3e4f5a6b7c8";
const REVIEW = "af-dec1de02000000000000000000000004";
const artifacts = new Map([
  [REVIEW, { label: "浏览器前后台切换验收清单", audience: "owner" as const }],
  [REPORT, { label: "窗口遮挡与输入焦点回归报告", audience: "team" as const }],
]);
const OWNER: AgendaActor = { role: "owner", id: null, name: null };
const DIRECTOR: AgendaActor = { role: "agent", id: "eva", name: null };

type Bucket = Exclude<keyof AgendaCounts, "unknown"> | "unknown";
interface Ask { title: string; at: string; state: string; bucket: Bucket; root?: string; returned?: string; accepted?: string; preview?: string }
/** The mock delegations an agenda may file (ids from modules/delegations/mock.ts); `root` is the delegation it follows. */
const ASKS: Record<string, Ask> = {
  "ask-done": { title: "找出所有 queue flush 调用点", at: ago(2400), state: "answered", bucket: "ended", returned: ago(2100), preview: "共 7 处调用，2 处缺少 CAS 校验。" },
  "ask-run": { title: "重构 queue flush 的 CAS 校验", at: ago(70), state: "running", bucket: "running" },
  "ask-question": { title: "确认队列面板要不要拖拽", at: ago(800), state: "running", bucket: "running", root: "ask-run" },
  "ask-accept": { title: "写 r208 发布说明", at: ago(1800), state: "answered", bucket: "ended", returned: ago(1200), accepted: ago(1000), preview: "发布说明已写好，附在 RELEASE.md。" },
  "ask-review": { title: "构建 r208 release", at: ago(1500), state: "pendingReview", bucket: "awaiting", returned: ago(1400) },
  "ask-wait": { title: "更新 queue 面板文案", at: ago(420), state: "queued", bucket: "queued", root: "ask-accept" },
  "ask-stopped": { title: "迁移旧队列数据", at: ago(3000), state: "interrupted", bucket: "interrupted" },
  "ask-unknown-exec": { title: "试一下新的执行状态", at: ago(120), state: "teleporting", bucket: "unknown" },
  root: { title: "重做委托树面板的外观", at: ago(4000), state: "running", bucket: "running" },
  child: { title: "审计间距、字号和圆角", at: ago(3500), state: "running", bucket: "running", root: "root" },
  // The routing approval's delegation (delegations mock node "approval"): follows its requester's delegation.
  approval: { title: "请 Mika 复核对话框按钮顺序", at: ago(300), state: "queued", bucket: "queued", root: "root" },
};

/** A delegation's own filing (absent: it follows its root). `last` = the action that wrote it (undo checks it). */
interface Binding { agendaId: string | null; bindingRevision: number; last: string | null }
interface StoredEvent extends Omit<AgendaEvent, "seq"> { agendaId: string }
interface Project { settings: AgendaSettings; agendas: Map<string, AgendaDetail>; orderRevision: number; bindings: Map<string, Binding>; events: StoredEvent[] }

const counts = (): AgendaCounts => ({ queued: 0, running: 0, awaiting: 0, ended: 0, interrupted: 0, other: 0, unknown: {} });
function agenda(id: string, title: string, goal: string, o: Partial<AgendaDetail> = {}): AgendaDetail {
  return {
    agendaId: id, title, goal, state: "open", statusLine: null, statusAsOf: null, statusBy: null, closedBy: null, closedAt: null,
    pinOrder: null, createdAt: ago(20 * DAY), updatedAt: ago(DAY), revision: 1, refCount: 0, counts: counts(), verified: null,
    lastActivityAt: null, inactiveDays: null, latestResult: null, newerActivity: false, statusStale: false, projection: "complete", notes: "", refs: [], allowedActions: [], limited: false,
    ...o,
  };
}
const ref = (refId: string, label: string, target: AgendaRef["target"]): AgendaRef => ({ refId, label, target });
const ALLOWED = ["update", "setState", "attach", "refs"];
const VIEWER = params.has("agendaViewer");
/** What the host allows on one agenda: nothing for a viewer; only setState (reopen) on one the owner closed. */
const allowedOn = (a: AgendaDetail) => (VIEWER ? [] : a.state === "closed" && a.closedBy?.role === "owner" ? ["setState"] : ALLOWED);
/** A viewer's summary row: id, title, state and status line only (the reader marks it limited). */
const summaryView = (a: AgendaDetail): AgendaDetail => ({ ...agenda(a.agendaId, a.title, ""), state: a.state, statusLine: a.statusLine, limited: true });

/** Where a delegation is filed: its own filing, else its root's (inherited). */
function effective(p: Project, askId: string, depth = 0): { agendaId: string | null; source: "explicit" | "inherited" | "none" } {
  const own = p.bindings.get(askId);
  if (own) return { agendaId: own.agendaId, source: own.agendaId ? "explicit" : "none" };
  const root = ASKS[askId]?.root;
  if (root && depth < 8) { const r = effective(p, root, depth + 1); return r.agendaId ? { agendaId: r.agendaId, source: "inherited" } : { agendaId: null, source: "none" }; }
  return { agendaId: null, source: "none" };
}

function seed(): Map<string, Project> {
  const on = (choice: AgendaSettings["choice"]): AgendaSettings => ({ hostName: HOST, choice, defaultEnabled: false, effectiveEnabled: choice === "on", revision: choice === "inherit" ? 0 : 1, canChange: true });
  const projects = new Map<string, Project>();
  const desktop: Project = { settings: on(params.has("agendaoff") ? "inherit" : "on"), agendas: new Map(), orderRevision: 2, bindings: new Map(), events: [] };
  if (!params.has("agendaempty")) {
    desktop.agendas.set("ag-browser", agenda("ag-browser", "浏览器前后台共页", "切换前后台时保留同一页", {
      pinOrder: 0, statusLine: "等遮挡开启时的第二次点击复验", statusAsOf: ago(3 * DAY), statusBy: DIRECTOR,
      notes: "**下一步**：复测遮挡开启后的第二次点击。\n\n- 中文输入法仍待验证\n- VM 报告已区分已测与待复验项",
      refs: [
        ref("r1", "阶段计划", { kind: "file", hostId: HOST, absolutePath: "D:/at/browser/PLAN.md" }),
        ...(LINKS ? [...artifacts].map(([artifactId, info], i): AgendaRef => ({
          refId: `art-${i}`, ...info, target: { kind: "artifact", hostId: HOST, artifactId, version: "latest" },
        })) : [ref("r2", "VM 验收报告", { kind: "artifact", hostId: HOST, artifactId: REPORT, version: 2 })]),
        ref("r3", "探针复核", { kind: "delegation", hostId: HOST, askId: "ask-done" }),
        ref("r4", "远端日志", { kind: "file", hostId: "remote", absolutePath: "/home/lab/browser/probe.log" }),
      ],
    }));
    desktop.agendas.set("ag-r330", agenda("ag-r330", "r330 发布", "两台主机都装上 r330 并各自确认", {
      pinOrder: 1, statusLine: "等两台主机各自的激活收据", statusAsOf: ago(9 * DAY), statusBy: OWNER,
      refs: [ref("r5", "发布说明", { kind: "url", url: "https://example.com/releases/r330" }), ref("r6", "实验控制台", { kind: "service", hostId: HOST, slug: "host-a-experiment-console" })],
    }));
    desktop.agendas.set("ag-cleanup", agenda("ag-cleanup", "旧日志清理", "腾出 H: 的空间", { state: "paused", statusLine: "等主人确认保留期", statusAsOf: ago(2 * DAY), statusBy: OWNER, lastActivityAt: ago(5 * DAY) }));
    desktop.agendas.set("ag-docs", agenda("ag-docs", "文档迁移", "把旧手册迁到新格式", { state: "closed", closedBy: OWNER, closedAt: ago(4 * DAY), statusLine: "已迁完，旧链接保留跳转", statusAsOf: ago(4 * DAY), statusBy: OWNER }));
    const bind = (askId: string, agendaId: string, kind: "attach" | "approvalSelection" = "attach") => {
      desktop.bindings.set(askId, { agendaId, bindingRevision: 1, last: null });
      const ask = ASKS[askId]!;
      desktop.events.push({ agendaId, kind, at: ask.at, actor: kind === "approvalSelection" ? "owner" : "eva", askRef: { hostId: HOST, askId }, title: ask.title, milestone: null, answerRevision: null });
    };
    bind("ask-done", "ag-browser");
    bind("ask-run", "ag-browser");
    bind("root", "ag-browser");
    bind("ask-accept", "ag-r330");
    bind("ask-review", "ag-r330", "approvalSelection");
    bind("ask-stopped", "ag-r330");
    bind("ask-unknown-exec", "ag-r330");
    // The host's projection of delegation work for filed delegations (returned / accepted milestones, followers' changes).
    for (const [askId, ask] of Object.entries(ASKS)) {
      const agendaId = effective(desktop, askId).agendaId;
      if (!agendaId) continue;
      const askRef = { hostId: HOST, askId };
      if (ask.returned) desktop.events.push({ agendaId, kind: "delegationReturned", at: ask.returned, actor: "system", askRef, title: ask.title, milestone: "returned", answerRevision: 1 });
      if (ask.accepted) desktop.events.push({ agendaId, kind: "delegationAccepted", at: ask.accepted, actor: "system", askRef, title: ask.title, milestone: "accepted", answerRevision: null });
      if (ask.root && !desktop.bindings.has(askId)) desktop.events.push({ agendaId, kind: "delegationChanged", at: ask.at, actor: "system", askRef, title: ask.title, milestone: null, answerRevision: null });
    }
    // An event kind and milestone a later host may add: kept raw on its delegation.
    desktop.events.push({ agendaId: "ag-r330", kind: "delegationActivatedOnHost", at: ago(1300), actor: "system", askRef: { hostId: HOST, askId: "ask-review" }, title: ASKS["ask-review"]!.title, milestone: "activatedOnHost", answerRevision: null });
  }
  projects.set("desktop", desktop);
  const demo: Project = { settings: on("on"), agendas: new Map(), orderRevision: 1, bindings: new Map(), events: [] };
  demo.agendas.set("ag-model-x", agenda("ag-model-x", "试验模型 X", "在三组数据上比较模型 X 与基线", {
    pinOrder: 0, statusLine: "第二组数据还没到，先用第一组跑基线", statusAsOf: ago(DAY), statusBy: OWNER,
    notes: "## 研究计划\n1. 第一组：基线 + 模型 X\n2. 第二组数据到后重复\n3. 写对比表\n\n**待答**：第三组是否用同一预处理？",
    refs: [ref("r7", "实验计划", { kind: "file", hostId: HOST, absolutePath: "D:/research/model-x/PLAN.md" }), ref("r8", "数据说明", { kind: "url", url: "https://example.org/dataset/v2" })],
  }));
  demo.agendas.set("ag-sensitivity", agenda("ag-sensitivity", "敏感性分析", "确认结论对关键参数不敏感", { createdAt: ago(3600), updatedAt: ago(3600) }));
  projects.set("demo", demo);
  return projects;
}

/** Derived fields as the host computes them: counts, refCount, latest result, newer activity, staleness, inactivity. */
function view(p: Project, a: AgendaDetail): AgendaDetail {
  const c = counts();
  let latest: AgendaDetail["latestResult"] = null;
  let activity: string | null = a.lastActivityAt;
  for (const [askId, ask] of Object.entries(ASKS)) {
    if (effective(p, askId).agendaId !== a.agendaId) continue;
    if (ask.bucket === "unknown") c.unknown[ask.state] = (c.unknown[ask.state] ?? 0) + 1;
    else c[ask.bucket]++;
    if (!activity || ask.at > activity) activity = ask.at;
    if (ask.returned && (!latest || ask.returned > latest.at)) latest = { hostId: HOST, askId, title: ask.title, preview: ask.preview ?? null, at: ask.returned, answerRevision: 1 };
  }
  const inactiveDays = activity ? Math.floor((Date.now() - Date.parse(activity)) / (DAY * 1000)) : null;
  const statusStale = !!a.statusAsOf && Date.now() - Date.parse(a.statusAsOf) >= 7 * DAY * 1000;
  const newerActivity = !!a.statusAsOf && !!activity && activity > a.statusAsOf;
  return structuredClone({ ...a, counts: c, refCount: a.refs.length, latestResult: latest, lastActivityAt: activity, inactiveDays, statusStale, newerActivity, allowedActions: allowedOn(a) });
}

const fail = <T>(code: string, message: string, details?: unknown): JobResult<T> => ({ ok: false, code, message, ...(details === undefined ? {} : { details }) });
const ok = <T>(value: T): JobResult<T> => ({ ok: true, value: structuredClone(value) });

function api(core: Parameters<NonNullable<ModuleMock["api"]>>[0]): Partial<DesktopApi> {
  const projects = seed();
  const receipts = new Map<string, { key: string; result: AgendaActionResult; projectId: string }>();
  let seq = 1000;
  const changed = (projectId: string, agendaId?: string) => core.emitHost(AGENDA_CHANGED_EVENT, { projectId, ...(agendaId ? { agendaId } : {}), revision: ++seq });
  const project = (id: string): Project => {
    let p = projects.get(id);
    if (!p) projects.set(id, (p = { settings: { hostName: HOST, choice: "inherit", defaultEnabled: false, effectiveEnabled: false, revision: 0, canChange: true }, agendas: new Map(), orderRevision: 0, bindings: new Map(), events: [] }));
    return p;
  };
  const log = (p: Project, agendaId: string, kind: string, extra: Partial<StoredEvent> = {}) =>
    p.events.push({ agendaId, kind, at: new Date().toISOString(), actor: "owner", askRef: null, title: null, milestone: null, answerRevision: null, ...extra });
  const lookupOf = (p: Project, r: AgendaAskRef): AgendaLookupItem => {
    const e = r.hostId === HOST ? effective(p, r.askId) : { agendaId: null, source: "none" as const };
    const a = e.agendaId ? p.agendas.get(e.agendaId) : undefined;
    const v = a ? view(p, a) : null;
    return {
      hostId: r.hostId, askId: r.askId, source: v ? e.source : "none", bindingRevision: p.bindings.get(r.askId)?.bindingRevision ?? 0,
      agenda: v ? { agendaId: v.agendaId, title: v.title, statusLine: v.statusLine, statusAsOf: v.statusAsOf, statusStale: v.statusStale, refCount: v.refCount } : null,
    };
  };
  /** Write a delegation's own filing (an event on the agenda it leaves and on the one it joins). */
  const file = (p: Project, askId: string, to: string | null, actionId: string, kind: "attach" | "approvalSelection" | "undo") => {
    const before = effective(p, askId).agendaId;
    const rev = (p.bindings.get(askId)?.bindingRevision ?? 0) + 1;
    p.bindings.set(askId, { agendaId: to, bindingRevision: rev, last: actionId });
    const extra = { askRef: { hostId: HOST, askId }, title: ASKS[askId]?.title ?? null };
    if (before && before !== to) log(p, before, "detach", extra);
    if (to) log(p, to, kind, extra);
    return { before, rev };
  };

  window.__cutexMockAgendaApproval = {
    prepare(projectId, askId, selector, expected) {
      const p = project(projectId);
      if (!p.settings.effectiveEnabled) throw Error("agenda_disabled");
      if (!selector.trim()) throw Error("invalid_arguments");
      let to: string | null = null;
      if (selector !== "none") {
        // The host resolves an id first, else a unique title.
        const ids = [...p.agendas.values()].filter((a) => a.agendaId === selector || a.title === selector).map((a) => a.agendaId);
        if (!ids.length) throw Error("agenda_not_found");
        if (!ids.includes(selector) && ids.length > 1) throw Error("agenda_ambiguous");
        to = ids.includes(selector) ? selector : ids[0]!;
      }
      if (expected !== undefined && expected !== (p.bindings.get(askId)?.bindingRevision ?? 0)) throw Error("revision_conflict");
      return {
        commit() {
          if (params.has("agendaApprovalConflict")) return { code: "revision_conflict", agendaId: effective(p, askId).agendaId, bindingRevision: p.bindings.get(askId)?.bindingRevision ?? 0 };
          if (params.has("agendaApprovalPending")) {
            setTimeout(() => { file(p, askId, to, `approval-${++seq}`, "approvalSelection"); changed(projectId); }, 1500);
            return { state: "pending" };
          }
          const { rev } = file(p, askId, to, `approval-${++seq}`, "approvalSelection");
          changed(projectId);
          return { agendaId: to, askRef: { hostId: HOST, askId }, bindingRevision: rev };
        },
      };
    },
  };

  return {
    async agendaSettings(projectId) { return ok(project(projectId).settings); },
    async setAgendaSettings(projectId, patch) {
      const p = project(projectId);
      if (patch.expectedRevision !== p.settings.revision) return fail("revision_conflict", "the switch changed on another device");
      p.settings = { ...p.settings, choice: patch.choice, effectiveEnabled: patch.choice === "inherit" ? p.settings.defaultEnabled : patch.choice === "on", revision: p.settings.revision + 1 };
      changed(projectId);
      return ok(p.settings);
    },
    async agendas(projectId, query = {}) {
      const p = project(projectId);
      if (!p.settings.effectiveEnabled) return fail("agenda_disabled", "project agendas are off for this project");
      const state = query.state ?? "open";
      const items = [...p.agendas.values()].filter((a) => state === "all" || a.state === state).map((a) => { const { notes: _n, refs: _r, ...rest } = VIEWER ? summaryView(a) : view(p, a); return rest; });
      return ok({ hostName: HOST, items, nextCursor: null, asOf: new Date().toISOString(), projection: "complete", allowedActions: VIEWER ? [] : ["create", "setPinOrder"], orderRevision: p.orderRevision, pinned: PIN_OPS && !VIEWER ? pinnedOf(p.agendas.values()) : null });
    },
    async agenda(projectId, agendaId) {
      const p = project(projectId);
      if (!p.settings.effectiveEnabled) return fail("agenda_disabled", "project agendas are off for this project");
      const a = p.agendas.get(agendaId);
      return a ? ok(VIEWER ? summaryView(a) : view(p, a)) : fail("not_found", `no agenda ${agendaId}`);
    },
    async agendaEvents(projectId, agendaId) {
      const p = project(projectId);
      if (!p.agendas.has(agendaId)) return fail("not_found", `no agenda ${agendaId}`);
      if (VIEWER) return fail("forbidden", "the summary view has no history");
      const events: AgendaEvent[] = p.events.map((e, i) => ({ e, seq: i + 1 })).filter(({ e }) => e.agendaId === agendaId)
        .sort((x, y) => y.e.at.localeCompare(x.e.at) || y.seq - x.seq)
        .map(({ e: { agendaId: _a, ...e }, seq: s }) => ({ seq: s, ...e }));
      return ok({ events, nextCursor: null });
    },
    async agendaLookup(projectId, askRefs) {
      const p = project(projectId);
      if (!p.settings.effectiveEnabled) return fail("agenda_disabled", "project agendas are off for this project");
      return ok(askRefs.map((r) => lookupOf(p, r)));
    },
    async agendaAction(projectId, action: AgendaAction) {
      const p = project(projectId);
      if (!p.settings.effectiveEnabled) return fail("agenda_disabled", "project agendas are off for this project");
      if (VIEWER) return fail("forbidden", "a shared viewer cannot change agendas");
      const key = JSON.stringify(action);
      const seen = receipts.get(action.actionId);
      // A replay of the same request returns the first receipt; the same id with another body is refused.
      if (seen) return seen.key === key && seen.projectId === projectId ? ok(seen.result) : fail("action_id_conflict", "the action id was used for a different request");
      const at = new Date().toISOString();
      const touch = (a: AgendaDetail, patch: Partial<AgendaDetail>) => { Object.assign(a, patch, { revision: a.revision + 1, updatedAt: at }); };
      const conflict = () => fail<AgendaActionResult>("revision_conflict", "the agenda changed meanwhile; read it again");
      const done = (r: Partial<AgendaActionResult> & { agendaId: string | null }) => {
        const result: AgendaActionResult = { actionId: action.actionId, op: action.op, revision: null, bindingRevision: null, askRef: null, previousAgendaId: null, orderRevision: null, pinned: null, ...r };
        receipts.set(action.actionId, { key, result, projectId });
        return ok(result);
      };
      switch (action.op) {
        case "create": {
          const id = `ag-${Math.random().toString(36).slice(2, 8)}`;
          const a = agenda(id, action.title.trim(), action.goal.trim(), { createdAt: at, updatedAt: at, notes: action.notes ?? "", ...(action.statusLine ? { statusLine: action.statusLine.trim(), statusAsOf: at, statusBy: OWNER } : {}) });
          p.agendas.set(id, a);
          log(p, id, "create");
          changed(projectId, id);
          return done({ agendaId: id, revision: a.revision });
        }
        case "update": {
          const a = p.agendas.get(action.agendaId);
          if (!a) return fail("not_found", action.agendaId);
          if (a.state === "closed" && a.closedBy?.role === "owner") return fail("owner_reopen_required", "the owner closed this agenda; reopen it first");
          if (a.revision !== action.expectedRevision) return conflict();
          const patch: Partial<AgendaDetail> = {};
          if (action.title !== undefined) patch.title = action.title.trim();
          if (action.goal !== undefined) patch.goal = action.goal.trim();
          if (action.notes !== undefined) patch.notes = action.notes ?? "";
          // A different status line updates the status and its time (§二); null clears it.
          if (action.statusLine !== undefined && (action.statusLine?.trim() || null) !== a.statusLine)
            Object.assign(patch, { statusLine: action.statusLine?.trim() || null, statusAsOf: action.statusLine ? at : null, statusBy: action.statusLine ? OWNER : null });
          touch(a, patch);
          log(p, a.agendaId, "update");
          changed(projectId, a.agendaId);
          return done({ agendaId: a.agendaId, revision: a.revision });
        }
        case "setState": {
          const a = p.agendas.get(action.agendaId);
          if (!a) return fail("not_found", action.agendaId);
          if (a.revision !== action.expectedRevision) return conflict();
          const state: AgendaState = action.state;
          touch(a, a.state === state ? {} : { state, ...(state === "closed" ? { closedBy: OWNER, closedAt: at } : { closedBy: null, closedAt: null }) });
          log(p, a.agendaId, "setState");
          changed(projectId, a.agendaId);
          return done({ agendaId: a.agendaId, revision: a.revision });
        }
        case "setPinOrder": {
          if (action.expectedOrderRevision !== p.orderRevision) return fail("revision_conflict", "the pin order changed on another device");
          if (action.agendaIds.some((id) => !p.agendas.has(id))) return fail("not_found", "an agenda in the order is gone");
          for (const a of p.agendas.values()) a.pinOrder = action.agendaIds.includes(a.agendaId) ? action.agendaIds.indexOf(a.agendaId) : null;
          p.orderRevision++;
          changed(projectId);
          return done({ agendaId: null, orderRevision: p.orderRevision });
        }
        case "pin": case "unpin": case "movePin": {
          if (!PIN_OPS) return fail("invalid_request", "unknown op");
          const a = p.agendas.get(action.agendaId);
          if (!a) return fail("not_found", action.agendaId);
          const order = pinnedOf(p.agendas.values());
          const i = order.indexOf(a.agendaId);
          if (action.op === "pin") {
            if (i >= 0) return fail("agenda_already_pinned", "the agenda is pinned already");
            if (order.length >= PIN_MAX) return fail("agenda_pin_limit", "the project has 100 pins");
            if (action.position === "start") order.unshift(a.agendaId); else order.push(a.agendaId);
          } else if (i < 0) return fail("agenda_not_pinned", "the agenda is not pinned");
          else if (action.op === "unpin") order.splice(i, 1);
          else if ("step" in action) {
            const to = i + action.step;
            if (to < 0 || to >= order.length) return fail("agenda_pin_at_end", "the agenda is at that end");
            [order[i], order[to]] = [order[to]!, order[i]!];
          } else {
            const anchor = "before" in action ? action.before : action.after;
            if (!p.agendas.has(anchor)) return fail("not_found", anchor);
            if (!order.includes(anchor)) return fail("agenda_not_pinned", "the anchor is not pinned");
            order.splice(i, 1);
            order.splice(order.indexOf(anchor) + ("before" in action ? 0 : 1), 0, a.agendaId);
          }
          for (const x of p.agendas.values()) x.pinOrder = order.includes(x.agendaId) ? order.indexOf(x.agendaId) : null;
          p.orderRevision++;
          changed(projectId);
          return done({ agendaId: null, orderRevision: p.orderRevision, pinned: order });
        }
        case "refs": {
          const a = p.agendas.get(action.agendaId);
          if (!a) return fail("not_found", action.agendaId);
          if (a.state === "closed" && a.closedBy?.role === "owner") return fail("owner_reopen_required", "the owner closed this agenda; reopen it first");
          if (a.revision !== action.expectedRevision) return conflict();
          const refs = [...a.refs];
          const c = action.change;
          if (c.type === "add") {
            if (refs.length >= 64) return fail("invalid_request", "an agenda keeps at most 64 references");
            const audience = LINKS && c.target.kind === "artifact" ? artifacts.get(c.target.artifactId)?.audience : undefined;
            refs.push({ refId: `r-${Math.random().toString(36).slice(2, 8)}`, label: c.label.trim(), target: c.target, audience });
          } else if (c.type === "edit" || c.type === "remove") {
            const i = refs.findIndex((x) => x.refId === c.refId);
            if (i < 0) return fail("not_found", c.refId);
            if (c.type === "edit") refs[i] = { ...refs[i]!, label: c.label.trim() };
            else refs.splice(i, 1);
          } else {
            if (c.refIds.length !== refs.length || c.refIds.some((id) => !refs.some((r) => r.refId === id))) return fail("invalid_request", "reorder must list every reference once");
            refs.sort((x, y) => c.refIds.indexOf(x.refId) - c.refIds.indexOf(y.refId));
          }
          touch(a, { refs });
          log(p, a.agendaId, "refs");
          changed(projectId, a.agendaId);
          return done({ agendaId: a.agendaId, revision: a.revision });
        }
        case "attach":
        case "detach": {
          const a = p.agendas.get(action.agendaId);
          if (!a) return fail("not_found", action.agendaId);
          if (a.state === "closed" && a.closedBy?.role === "owner") return fail("owner_reopen_required", "the owner closed this agenda; reopen it first");
          if ("artifactId" in action) {
            if (a.revision !== action.expectedRevision) return conflict();
            const parsed = parseArtifactRef(action.artifactId);
            const info = parsed && artifacts.get(parsed.artifactId);
            if (!LINKS || !parsed || !info) return fail("agenda_artifact_unavailable", action.artifactId);
            const { artifactId, version } = parsed;
            const existing = a.refs.find(r => r.target.kind === "artifact" && r.target.hostId === HOST && r.target.artifactId === artifactId && r.target.version === version);
            if (action.op === "attach") {
              if (existing) return done({ agendaId: a.agendaId, revision: a.revision });
              if (a.refs.length >= 64) return fail("agenda_ref_limit", action.artifactId);
              touch(a, { refs: [...a.refs, { refId: `art-${++seq}`, ...info, target: { kind: "artifact", hostId: HOST, artifactId, version } }] });
            } else {
              if (!existing) return fail("agenda_artifact_unavailable", action.artifactId);
              touch(a, { refs: a.refs.filter(r => r !== existing) });
            }
            log(p, a.agendaId, action.op === "attach" ? "artifactAttached" : "artifactDetached");
            changed(projectId, a.agendaId);
            return done({ agendaId: a.agendaId, revision: a.revision });
          }
          const current = effective(p, action.askRef.askId).agendaId;
          const rev = p.bindings.get(action.askRef.askId)?.bindingRevision ?? 0;
          if (rev !== action.expectedBindingRevision || (action.op === "detach" && current !== action.agendaId))
            return fail("revision_conflict", "the delegation was moved meanwhile", { agendaId: current, bindingRevision: rev });
          const r = file(p, action.askRef.askId, action.op === "attach" ? action.agendaId : null, action.actionId, "attach");
          changed(projectId);
          return done({ agendaId: a.agendaId, revision: a.revision, bindingRevision: r.rev, askRef: action.askRef, previousAgendaId: r.before });
        }
        case "undo": {
          const target = receipts.get(action.undoActionId);
          if (!target || target.projectId !== projectId) return fail("not_found", action.undoActionId);
          if ((target.result.op !== "attach" && target.result.op !== "detach") || !target.result.askRef) return fail("invalid_request", "only a filing can be undone");
          const askRef = target.result.askRef;
          const own = p.bindings.get(askRef.askId);
          const rev = own?.bindingRevision ?? 0;
          if (rev !== action.expectedBindingRevision || rev !== target.result.bindingRevision || own?.last !== action.undoActionId)
            return fail("revision_conflict", "the delegation was moved again since", { agendaId: effective(p, askRef.askId).agendaId, bindingRevision: rev });
          const back = target.result.previousAgendaId;
          const r = file(p, askRef.askId, back, action.actionId, "undo");
          changed(projectId);
          return done({ agendaId: back ?? target.result.agendaId, bindingRevision: r.rev, askRef });
        }
      }
      return fail("invalid_request", "unknown op");
    },
  };
}

function toolHistoryThread() {
  const agendaId = "ag-model-x";
  const projectId = "demo";
  const calls = [
    { args: { op: "list", projectId }, receipt: { ok: true, result: { projectId, items: [{ agendaId }, { agendaId: "ag-sensitivity" }] } } },
    { args: { op: "get", projectId, agendaId }, receipt: { ok: true, result: { agenda: {
      agendaId, projectId, title: "试验模型 X", state: "open", notes: "mock-private-agenda-notes",
    } } } },
    { args: { op: "refs", agendaId }, receipt: { ok: true, result: { revision: 3, refs: [{ label: "mock-private-agenda-ref" }] } } },
    { args: { op: "attach", agendaId, artifactId: REPORT }, receipt: { ok: true, result: { op: "attach", agendaId, revision: 4, artifactId: REPORT } } },
    { args: { op: "update", projectId, agendaId }, receipt: { ok: false, code: "revision_conflict", message: "mock-private-agenda-error" } },
    ...(params.has("agendaHistoryCodeSamples") ? [
      { args: { op: "update", projectId, agendaId }, receipt: { ok: false, code: "agenda_notes_too_large", message: "mock-private-agenda-notes-error" } },
      { args: { op: "update", projectId, agendaId }, receipt: { status: "failed" } },
      { args: { op: "setState", agendaId, state: "paused" }, receipt: { ok: true, result: { op: "setState", agendaId, revision: 5, state: "closed" } } },
    ] : []),
    { args: { op: "undo", projectId }, receipt: null },
  ];
  const time = Math.floor(now / 1000);
  return { thread: { id: "thread-demo-dir", turns: [{
    id: "agenda-tool-preview", status: "completed", startedAt: time - 100, completedAt: time - 92, items: [
      { type: "userMessage", id: "agenda-tool-user", content: [{ type: "text", text: "核对模型试验议程和参考。" }] },
      ...calls.map(({ args, receipt }, index) => {
        const call = { id: `agenda-tool-${index}`, tool: "agenda", arguments: args, status: "completed" };
        const text = JSON.stringify(receipt);
        if (args.op === "update") {
          return { ...call, type: "dynamicToolCall", namespace: "claude", success: false, contentItems: [{ type: "inputText", text }] };
        }
        return { ...call, type: "mcpToolCall", server: "cutex", result: receipt && { content: [{ type: "text", text }] } };
      }),
      { type: "agentMessage", id: "agenda-tool-done", text: "议程回执已记录。" },
    ],
  }] } };
}

export const mock: ModuleMock = {
  features: { new: params.has("noagenda") ? [] : [PROJECT_AGENDAS_FEATURE, ...(LINKS ? [ARTIFACT_AGENDA_FEATURE] : []), ...(PIN_OPS ? [AGENDA_PIN_OPS_FEATURE] : [])] },
  api,
  thread: sessionId => sessionId === "demo-dir" && params.has("agendaToolHistory") ? toolHistoryThread() : null,
};
