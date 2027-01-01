import type {
  PaAssistant, PaAuditRow, PaCalendarEvent, PaNote, PaOwnSchedule, PaRequest, PaRule, PaRun, PaSeat,
  PaTemplate, PaCalendarSubscription,
} from "../../../../shared/personalAssistants";
import type { MockCore } from "../../dev/mockTypes";
import {
  QUERY, MODE, PA_CAL, PA_MARKERS, PA_RESULTS, PA_OWNER, PA_SCOPE, BUBBLES, PACREATE, BADGE_ROW_PROJECTS,
} from "./mock.config";

export const iso = (agoMinutes: number) => new Date(Date.now() - agoMinutes * 60_000).toISOString();
export const todayAt = (h: number, m: number, dayOffset = 0) => {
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
export function nextRun(rule: PaRule, from = new Date()): string {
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
export interface HostState {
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

export function seats(core: MockCore | null): Record<string, PaSeat> {
  const projects = core?.projectRecords().projects?.projects ?? [];
  const out: Record<string, PaSeat> = {};
  for (const p of projects) out[p.project_id] = { sessionId: MODE === "vacant" && p.project_id === "proto" ? null : (p.director_cutex_session_id ?? null), epoch: p.authority_epoch ?? 1 };
  return out;
}

/** A stand-in for the host's SHA-256 prefix (the preview only needs it stable per link). */
export const mockFingerprint = (url: string) => { let h = 0x811c9dc5; for (const c of url) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; return h.toString(16).padStart(8, "0"); };
export const EMPTY_SUB: PaCalendarSubscription = { configured: false, sourceName: null, host: null, fingerprint: null, syncPending: false, revision: 0, lastAttemptAt: null, lastSuccessAt: null, nextSyncAt: null, lastError: null, eventCount: 0, skippedCount: 0 };
/** Today's events as a synced Outlook feed (a weekly seminar expanded by the host among them). */
export function subscribedEvents(): Calendar["events"] {
  const day = (h: number, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString().replace(/\.\d{3}Z$/, "Z"); };
  return [
    { id: "sub-1", title: "COMP8800 组会", startsAt: day(10), endsAt: day(11) },
    { id: "sub-2", title: "Weekly seminar (repeats)", startsAt: day(14), endsAt: day(15) },
    { id: "sub-3", title: "Office hours", startsAt: day(16, 30), endsAt: day(17, 30) },
  ];
}
export function seedSubscriptions(state: HostState): Map<string, PaCalendarSubscription> {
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

export function localState(core: MockCore): HostState {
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
    coordinationProjectId: "pa-cc6ad18163d0468f92bd5ad861e34449-home", sessionId: "pa-cc6ad18163d0468f92bd5ad861e34449", enabled: !QUERY.has("paSuspended"),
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

export function remoteState(hostId: string): HostState {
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

export const PAGE = 50;
/** A newest-first page of rows keyed by a numeric sequence (cursor = the last sequence shown, exclusive). */
export function seqPage<T>(rows: readonly { seq: number; row: T }[], cursor: number | null | undefined, limit = PAGE): { items: T[]; nextCursor: number | null } {
  const from = rows.filter((r) => cursor == null || r.seq < cursor).sort((a, b) => b.seq - a.seq);
  const page = from.slice(0, limit);
  return { items: page.map((r) => structuredClone(r.row)), nextCursor: from.length > page.length ? page[page.length - 1]!.seq : null };
}

export interface PaContext {
  state: HostState;
  core: MockCore | null;
  delay(): Promise<void>;
  find(id: string): PaAssistant;
  changed(assistantId: string, area: string, requestId?: string): void;
  once<T>(actionId: string, input: unknown, run: () => T): T;
}
