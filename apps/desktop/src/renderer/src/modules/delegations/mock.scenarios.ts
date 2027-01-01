import type { AskDetail, AskSummary } from "../../../../shared/ipc";
import type { AskDisposeOutcome, AskDisposeResult } from "../../../../shared/ownerDispositions";
import {
  CONT_STALL, ROUTING_SCENE, iso, type Party, HELPER, MIKA, ALDEN, REI, SORA, EVA, ask, ended, held,
} from "./mock.fixtures";
import { routingRows } from "./mock.routing";
import { peerAsks } from "./mock.peers";

/** Every row of the status table, plus an owner-made one awaiting the owner's acceptance. */
export const asks: AskSummary[] = [
  ask("ask-run", "重构 queue flush 的 CAS 校验", HELPER, "running", { ago: 70, ran: 45, attempts: 2, attempt: { n: 2, state: "running", turnId: "helper-t2", startedAt: iso(45), model: "deepseek-v4-flash", activity: { toolCalls: 7, line: "跑 user_input 的测试" }, progress: [{ text: "读完 dispatch_queue_flush，开始改", at: iso(30) }] } }),
  ask("ask-queue2", "补 flush 并发测试", HELPER, "queued", { ago: 300, queuePosition: 2, ...held({ reason: "targetBusy", position: 2 }) }),
  ask("ask-wait", "更新 queue 面板文案", MIKA, "queued", { ago: 420, queuePosition: 1, ...held({ reason: "targetBusy", position: 1 }) }),
  ask("ask-review", "构建 r208 release", ALDEN, "pendingReview", { ago: 1500 }),
  ask("ask-paused", "迁移脚本 dry-run", REI, "queued", { ago: 2000, ...held({ reason: "paused", by: "owner" }) }),
  ask("ask-plan", "评估 Claude adapter 的 thread/read 投影", SORA, "admitted", { ago: 640, ...held({ reason: "paused", by: "planMode" }) }),
  ask("ask-offline", "清理 Rei 的旧日志", REI, "queued", { ago: 5000, ...held({ reason: "blocked", by: "runtimeDown" }) }),
  ask("ask-blocked", "把 r207 的 manifest 对一遍", ALDEN, "queued", { ago: 3600, ...held({ reason: "profileSwitchPending" }) }),
  ask("ask-question", "确认队列面板要不要拖拽", MIKA, "running", { ago: 800, ran: 600, ownerQuestions: 1, openQuestions: 1, ...held({ reason: "waitingForInput" }) }),
  // Running while the target is offline (Rei): cutex settles the attempt once Rei is back.
  ask("ask-lost", "补 Rei 的迁移日志", REI, "running", { ago: 7300, ran: 7200 }),
  // Abandoned by Lead while running, target archived since (old4, offline): cutex keeps it open with
  // review abandoned until the turn's end is seen (Workstation 2026-10-11, proj-ceo-r1 → proj-glm-research-r1).
  ask("ask-abandoning", "独立复核 ws 重连方案", ["old4", "AUTO_spike-ws"], "running", { ago: 93700, ran: 93600, review: "abandoned", updatedAt: iso(92800) }),
  ask("ask-done", "找出所有 queue flush 调用点", HELPER, "answered", { ago: 2400, attempt: ended(2300, 2100), answerId: "ans-done", answerPreview: "共 **3** 处调用 flush，统一加 `expectedRevision` 即可。\n\n| 位置 | 状态 | 说明 |\n| --- | --- | --- |\n| `server.rs:3830` | 未校验 | 直接写入 revision |\n| `user_input.rs:212` | 已校验 | 走 CAS |\n| queue 面板「立即发送」 | 未校验 | 绕过 `dispatch_queue_flush`，需要改成同一入口并补并发测试，覆盖两个设备同时点「立即发送」的情况以及队列已被另一端清空的情况；另外 `queue_take_for_edit` 也要一起看，它在取回编…" /* cutex cuts at 300 characters (asks truncate_chars) */, closed: "completed", closedAt: iso(2090) }),
  ask("ask-accept", "写 r208 发布说明", ALDEN, "answered", { ago: 1800, attempt: ended(1700, 1200), answerId: "ans-accept", answerPreview: "发布说明草稿在 docs/release/r208.md，列了 9 项改动。", review: "awaitingAcceptance" }),
  ask("ask-owner", "审一遍 delegation-views 的契约文档", EVA, "answered", { owner: true, ago: 3000, attempt: ended(2900, 2500), answerId: "ans-owner", answerPreview: "契约没问题，只有 results 批量的 16 KiB 上限需要在文档里写清楚。", review: "awaitingAcceptance" }),
  // Sidebar v2: needs-you in other projects (mockBridge ifm-ema / demo).
  ask("ask-figures", "重画 EMA 的 3 张图", ["ifm-figures", "ifm-ema-figures"], "answered", { owner: true, projectId: "ifm-ema", ago: 2200, attempt: ended(2100, 1300), answerId: "ans-fig", answerPreview: "三张图重画完了，在 figures/ema_v2/。", review: "awaitingAcceptance" }),
  ask("ask-demo", "demo 第二轮的样本量", ["demo-dir", "demo-director-r2"], "running", { owner: true, projectId: "demo", ago: 900, ran: 700, ownerQuestions: 1, openQuestions: 1, ...held({ reason: "waitingForInput" }) }),
  // The project page 委托 tab (2026-12-03): the tree snapshot seed()'s family as records (same ids), so the preview nests them.
  ask("root", "重做委托树面板的外观", ALDEN, "running", { ago: 4000, ran: 3900 }),
  ask("child", "审计间距、字号和圆角", ALDEN, "running", { ago: 3500, ran: 3400 }),
  ask("grandchild", "补齐深浅色截图", MIKA, "running", { ago: 3000, ran: 2900 }),
  ask("deep", "深色主题下重拍确认对话框", MIKA, "answered", { ago: 2800, attempt: ended(2700, 2500), answerId: "ans-deep", answerPreview: "重拍了 4 张。", closed: "completed", closedAt: iso(2400) }),
  ask("failed", "对比旧版 Shelf 的页头", HELPER, "failed", { ago: 2600, attempt: ended(2500, 2400) }),
  ask("ask-accepted", "核对 r207 的回滚脚本", ALDEN, "answered", { ago: 9000, attempt: ended(8900, 8000), answerId: "ans-a", answerPreview: "回滚脚本可用，已在 dev home 演练。", review: "accepted", closed: "accepted", closedAt: iso(7900) }),
  ask("ask-changes", "整理 i18n 缺的 key", MIKA, "answered", { ago: 8000, attempt: ended(7900, 7600), answerId: "ans-c", answerPreview: "缺 14 个 en key，已补。", review: "changesRequested", closed: "completed", closedAt: iso(7500) }),
  ask("ask-abandoned", "试试把 tray 图标换成 SVG", SORA, "interrupted", { ago: 12000, attempt: ended(11900, 11800, { interruptReason: "stopped" }), closed: "abandoned", closedAt: iso(11700) }),
  ask("ask-failed", "跑一遍 Linux 打包", ALDEN, "failed", { ago: 4000, attempt: ended(3900, 3700, { state: "failed", lastError: "runtime exited: electron-builder: ENOSPC (no space left on device)" }), closed: "completed", closedAt: iso(3690) }),
  ask("ask-rejected", "删除 7 天前的 rollout", REI, "rejected", { ago: 6000, closed: "cancelled", closedAt: iso(5900) }),
  ask("ask-cancelled", "预热 vite 缓存", MIKA, "cancelled", { ago: 7000, closed: "cancelled", closedAt: iso(6900) }),
  ask("ask-stopped", "测一下 SSH 隧道重连", ALDEN, "interrupted", { ago: 1300, attempt: ended(1200, 1000, { state: "interrupted", interruptReason: "stopped" }) }),
  ask("ask-ownerstop", "全量 cargo test", HELPER, "interrupted", { ago: 5000, attempt: ended(4900, 4500, { state: "interrupted", interruptReason: "ownerStopped" }) }),
  ask("ask-restart", "生成协议类型", ALDEN, "interrupted", { ago: 2600, attempt: ended(2500, 2400, { state: "interrupted", interruptReason: "runtimeRestart" }) }),
  ask("ask-unknown", "把 Workstation 的 r206 升到 r207", SORA, "interrupted", { ago: 3300, attempt: ended(3200, 3000, { state: "interrupted", interruptReason: "outcomeUnknown", lastError: "native exited while the turn was running; whether it finished is unknown" }) }),
  // State surfaces (owner-approved wording 2026-11-17, r289 ask-stop-settlement-v1): a stop not confirmed yet and one past
  // its deadline (both offer 结束跟进), a closed 结束跟进, a hold that needs the owner, a turn that ended and waits, an
  // accepted delegation that has not started.
  ask("ask-stopping", "重建 node_modules 缓存", HELPER, "running", { ago: 900, ran: 600, attempts: 1, attempt: { n: 1, state: "running", turnId: "helper-t9", startedAt: iso(600), model: "deepseek-v4-flash", activity: { toolCalls: 4 }, stopRequested: true, stopDeadline: new Date(Date.now() + 7 * 60_000).toISOString() } as never }),
  ask("ask-stopunconf", "跑一遍 Windows 打包", ALDEN, "running", { ago: 5200, ran: 4000, attempts: 3, attempt: { n: 3, state: "running", turnId: "alden-t3", startedAt: iso(4000), model: null, activity: { toolCalls: 22 }, stopRequested: true, stopDeadline: iso(1200), stopUnconfirmed: true } as never }),
  ask("ask-followup", "核对 Rei 的 cron 日志", REI, "interrupted", { ago: 8600, attempt: ended(8500, 8000, { state: "interrupted", interruptReason: "stopped" }), closed: "stopped", closedAt: iso(7900), followUpEnded: true }),
  ask("ask-needsaction", "用浏览器截 Waveline 的登录页", SORA, "queued", { ago: 2700, ...held({ reason: "runtimeUnsupported", missing: "browser" }) }),
  ask("ask-yielded", "等 CI 跑完再合并 feat/board-window", MIKA, "running", { ago: 3100, attempts: 2, attempt: { n: 2, state: "yielded", turnId: "mika-t2", startedAt: iso(1900), endedAt: iso(1700), model: null, activity: { toolCalls: 6 }, stageNote: "CI 的 Windows 任务跑完后再看结果" } as never }),
  ask("ask-admitted", "把 r289 的发布说明翻成英文", EVA, "admitted", { ago: 260 }),
  // A real-shaped id (cutex ask-<32 hex>): the sidebar search finds it by #47c47e, 47c47e or a suffix (lib/delegationIdSearch).
  ask("ask-47c47e1b9d204f3e8a65c0d2f7b1e9a4", "复核 r295 会话搜索的边界", ALDEN, "running", { ago: 1500, ran: 1400, attempt: { n: 1, state: "running", turnId: "alden-t47", startedAt: iso(1400), model: null, activity: { toolCalls: 18, line: "读 session_search.rs" } } }),
  // r295 Z3: a capability approval the delegation waits for while queued (its card is on the 审批 page, not inline).
  // r295 terminal notices (the terminal-notices block above): attempt 2 refused by the provider, then stopped by you; a failed attempt
  // whose retry has not started.
  ask("ask-hf-stop", "跑一遍 provider 回归测试", HELPER, "interrupted", { ago: 1700, attempts: 2, attempt: { n: 2, state: "interrupted", turnId: "helper-t7", startedAt: iso(1600), endedAt: iso(1500), model: "deepseek-v4-flash", activity: { toolCalls: 5 } }, closed: "stopped", closedAt: iso(1380), revision: 9 }),
  ask("ask-hf-retry", "重新生成 API 文档", MIKA, "queued", { ago: 800, attempts: 2, queuePosition: 1, ...held({ reason: "targetBusy", position: 1 }), attempt: { n: 2, state: "queued", turnId: null, startedAt: null, endedAt: null, model: null, activity: { toolCalls: 0 } } as never }),
  ask("ask-capwait", "用完整权限跑 Linux 打包", HELPER, "queued", { ago: 520, ...held({ reason: "waitingForApproval" }), reviewRefs: [{ kind: "capability", approvalId: "apr-7c2e9d10", projectId: "desktop" }] }),
  ...peerAsks(),
];
/** The detail's 每次运行 table (`GET /v2/asks/{id}` attempts) where a row had more than one run. */
export const ATTEMPT_HISTORY: Record<string, NonNullable<AskDetail["attempts"]>> = {
  "ask-hf-stop": [
    { n: 1, state: "failed", startedAt: iso(1690), endedAt: iso(1650) },
    { n: 2, state: "interrupted", startedAt: iso(1600), endedAt: iso(1500) },
  ] as never,
  "ask-hf-retry": [
    { n: 1, state: "failed", startedAt: iso(760), endedAt: iso(700) },
    { n: 2, state: "queued" },
  ] as never,
  "ask-stopunconf": [
    { n: 1, state: "refused", startedAt: iso(5100), endedAt: iso(5100) },
    { n: 2, state: "yielded", startedAt: iso(5000), endedAt: iso(4500), stageNote: "等签名证书" },
    { n: 3, state: "running", startedAt: iso(4000), stopRequested: true, stopDeadline: iso(1200), stopUnconfirmed: true },
  ] as never,
};
// `?projectview` (modules/project-view/mock.ts): the cutex-dev project's delegations (its Director and workers).
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("projectview")) {
  const agent = (id: string, name: string) => ({ requester: { kind: "agent" as const, cutexSessionId: id, cutex_session_id: id, name } });
  const DIR = agent("pv-dir", "cutex-director");
  const pv = { projectId: "cutex-dev" };
  asks.push(
    ask("ask-pv-1", "Shelf 收起后接入 Shelf Rail", ["pv-shm", "shelf-model"], "running", { ...pv, ...DIR, ago: 2280, ran: 2200, attempt: { n: 1, state: "running", turnId: "pv-shm-t1", startedAt: iso(2200), model: null, activity: { toolCalls: 31 }, progress: [{ text: "Rail 收起状态写进布局 v2", at: iso(1200) }, { text: "在改迁移：旧的 toolsCollapsed → shelf.collapsed", at: iso(140) }] } }),
    ask("ask-pv-3", "审查设备令牌吊销", ["pv-sec", "security-review"], "running", { ...pv, ...DIR, ago: 1200, ran: 1150, attempt: { n: 1, state: "running", turnId: "pv-sec-t1", startedAt: iso(1150), model: null, activity: { toolCalls: 9 }, progress: [{ text: "读完 token.rs，开始找 revokeToken 的调用点", at: iso(420) }] } }),
    ask("ask-pv-4", "r251 发布说明", ["pv-rel", "release-bot"], "pendingReview", { ...pv, ...DIR, ago: 720 }),
    ask("ask-pv-2", "主人设备的全局提示", ["pv-set", "settings-ui"], "answered", { ...pv, owner: true, ago: 3600, attempt: ended(3500, 130), answerId: "ans-pv-2", answerPreview: "ownerDeviceAdded 提示做完了，测试通过。", review: "awaitingAcceptance" }),
    ask("ask-pv-5", "8 种语言 remote.token.* 改译", ["pv-tr", "翻译校对"], "running", { ...pv, ...agent("pv-set", "settings-ui"), ago: 1500, ran: 1400, ownerQuestions: 1, openQuestions: 1, holdSince: iso(360), ...held({ reason: "waitingForInput" }) }),
    ask("ask-pv-6", "顶栏拆分截图验收", ["pv-qa", "ui-tester"], "running", { ...pv, ...agent("pv-shl", "shell-layout"), ago: 720, ran: 700 }),
    ask("ask-pv-7", "/summary 加 needsYouCount", ["pv-rh", "remote-hosts"], "running", { ...pv, ...agent("pv-mob", "mobile-work"), ago: 1800, ran: 1700 }),
    ask("ask-pv-8", "整理 desktop-modules.md §24", ["pv-doc", "文档整理"], "answered", { ...pv, ...DIR, ago: 14000, attempt: ended(13900, 10900), answerId: "ans-pv-8", answerPreview: "§24 按 Shelf 改写完了。", closed: "completed", closedAt: iso(10800) }),
    ask("ask-pv-9", "检查更新通道", ["pv-upd", "updater"], "answered", { ...pv, ...DIR, ago: 5400, attempt: ended(5300, 3700), answerId: "ans-pv-9", answerPreview: "beta / stable 两个通道都正常。", review: "accepted", closed: "accepted", closedAt: iso(3600) }),
    // The Director's result waiting for its own acceptance (owner 2026-10-28: 放弃 from the detail must drop it from the card).
    // r295 Z3: stuck without needing the owner (quota, sign-in), and a result nobody can confirm.
    ask("ask-pv-11", "重跑 shelf 的视觉对比", ["pv-shm", "shelf-model"], "queued", { ...pv, ...DIR, ago: 980, holdSince: iso(300), ...held({ reason: "blocked", by: "quota" }) }),
    ask("ask-pv-12", "导出 Waveline 的崩溃日志", ["pv-mob", "mobile-work"], "queued", { ...pv, ...DIR, ago: 1600, holdSince: iso(500), ...held({ reason: "blocked", by: "login" }) }),
    ask("ask-pv-13", "把 r250 升到 r251", ["pv-upd", "updater"], "interrupted", { ...pv, ...DIR, ago: 2500, attempt: ended(2400, 400, { state: "interrupted", interruptReason: "outcomeUnknown", lastError: "native exited while the turn was running" }) }),
    ask("ask-pv-10", "复核 sidebar 的虚拟列表", ["pv-perf", "sidebar-perf"], "answered", { ...pv, ...DIR, ago: 4200, attempt: ended(4100, 2900), answerId: "ans-pv-10", answerPreview: "虚拟列表在 2000 行下保持 60 fps。", review: "awaitingAcceptance" }),
  );
}
if (ROUTING_SCENE) {
  const capability = asks.find(row => row.askId === "ask-review")!;
  capability.target = "kai"; capability.targetName = "Kai";
  capability.reviewRef = { kind: "capability", approvalId: "apr-5e1f0a7c", projectId: "desktop" };
  capability.reviewRefs = [capability.reviewRef];
  asks.push(...routingRows(capability));
}
// `?askawait`: Remote #37 (2026-11-06) — the handler ended attempt 7 with delegation_await on one job (12 h timeout):
// execution running, hold waitingForEvent, no lease, no turn; the attempt's start / end are the finished turn's.
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("askawait")) {
  const job = "job_ce374c4941e4484dadb99b57ab9bbbcb", since = iso(5 * 3600), timeoutAt = new Date(Date.now() + 7 * 3600_000).toISOString();
  asks.unshift(ask("ask-await", "Phase 2 on real phase-1 data (scVelo + BAMs ready)", ["scratch", "scratch"], "running", {
    ago: 9 * 3600, requester: { kind: "agent", cutexSessionId: "widgets", cutex_session_id: "widgets", name: "ui-widgets" }, attempts: 7, revision: 357, holdSince: since,
    attempt: { n: 7, state: "yielded", turnId: "scratch-t7", startedAt: iso(5 * 3600 + 86), endedAt: since, model: null, activity: { toolCalls: 14 } },
    hold: { reason: "waitingForEvent", jobs: [job], until: "all", since, timeout_at: timeoutAt },
    await: { attempt: 7, jobs: [job], until: "all", resume: "all", since, timeoutAt, note: "Run deliberately paused. Await explicit ui-widgets release." },
    jobs: [{ jobId: job, source: "terminal", status: "running", exitCode: null, ok: null }],
  }));
}
// `?askcont`: r290 P14 yielded waits (continuationWait): the handler ended its turn and continues later. Execution stays
// running; the ended attempt's time is not a run time. One per state / kind; Akari (idle, offline) shows the handler composer line.
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("askcont")) {
  const at = (secondsAhead: number) => new Date(Date.now() + secondsAhead * 1000).toISOString();
  const yielded = (n: number, endedAgo: number) => ({ n, state: "yielded", turnId: `t${n}`, startedAt: iso(endedAgo + 300), endedAt: iso(endedAgo), model: "deepseek-v4-flash", activity: { toolCalls: 9 } });
  const cw = (state: string, kind: string, sinceAgo: number, wakeIn: number | null) => ({ state, kind, since: iso(sinceAgo), nextWakeAt: wakeIn === null ? null : at(wakeIn) });
  // ?askcont&askquota: two provider errors and an older host's pause without retry metadata.
  if (new URLSearchParams(location.search).has("askquota")) {
    asks.unshift(
      ask("ask-quota-known", "复核发布说明", REI, "running", { ago: 40, attempt: yielded(1, 15), continuationWait: { ...cw("paused", "after", 15, 1800), pauseReason: "quota", canResume: true } }),
      ask("ask-quota-unknown", "检查桌面构建", MIKA, "running", { ago: 35, attempt: yielded(1, 15), continuationWait: { ...cw("paused", "after", 15, null), pauseReason: "quota", canResume: true } }),
      ask("ask-quota-legacy", "核对旧版兼容性", SORA, "running", { ago: 30, attempt: yielded(1, 15), continuationWait: cw("paused", "after", 15, null) }),
    );
  }
  asks.unshift(
    ask("ask-cont-soon", "跑完 nightly 再复核结果", ["d-akari", "Akari"], "running", { ago: 3000, attempts: 3, attempt: yielded(3, 600), continuationWait: cw("waiting", "after", 600, 25 * 60) }),
    ask("ask-cont-later", "等 Remote 的 GPU 空出来再训练", MIKA, "running", { ago: 9000, attempts: 2, attempt: yielded(2, 1800), continuationWait: cw("waiting", "after", 1800, 3 * 3600 + 900) }),
    ask("ask-cont-children", "汇总三个子委托的评测", SORA, "running", { ago: 5000, attempts: 1, attempt: yielded(1, 1200), continuationWait: cw("waiting", "children", 1200, null) }),
    ask("ask-cont-jobs", "等编译作业结束再打包", ALDEN, "running", { ago: 4000, attempts: 2, attempt: yielded(2, 900), continuationWait: cw("waiting", "jobs", 900, null) }),
    ask("ask-cont-ready", "继续整理迁移日志", REI, "running", { ago: 6000, attempts: 4, attempt: yielded(4, 60), continuationWait: cw("ready", "after", 1500, null) }),
    // A stall host (default) pauses instead (owner 2026-11-28): 8 wakes without progress / usage low; `?contstall=0`: the old cap.
    ask("ask-cont-limited", "轮询上游 CI 直到变绿", ["kai", "Kai"], "running", { ago: 86000, attempts: 12, attempt: yielded(12, 3000), continuationWait: CONT_STALL ? { ...cw("paused", "after", 3000, null), pauseReason: "stall" } : cw("limited", "after", 3000, null) }),
    // Owner 2026-11-25 (Remote #47c47e): auto-continue expired and the handler is offline: 先让 Akari 上线.
    ask("ask-cont-limited-off", "每小时复查一次发布队列", ["d-akari", "Akari"], "running", { ago: 90000, attempts: 24, attempt: yielded(24, 4000), continuationWait: CONT_STALL ? { ...cw("paused", "after", 4000, null), pauseReason: "quota" } : cw("limited", "after", 4000, null) }),
    // r296: a project-less delegation (the approvals page reads the host's project-less list).
    ask("ask-cont-noproj", "整理本周的会议纪要", ["kai", "Kai"], "running", { projectId: null, owner: true, ago: 87000, attempts: 32, attempt: yielded(32, 3500), continuationWait: CONT_STALL ? { ...cw("paused", "after", 3500, null), pauseReason: "stall" } : cw("limited", "after", 3500, null) }),
    // Owner 2026-11-25: past its time and not continued (with / without the host's reason), and a wait beyond 24 h.
    ask("ask-cont-overdue", "额度恢复后继续整理评测", SORA, "running", { ago: 7000, attempts: 2, attempt: yielded(2, 2400), continuationWait: { ...cw("waiting", "after", 2400, -6 * 60), blockedReason: "quota" } }),
    ask("ask-cont-overdue-bare", "定时复查部署状态", ALDEN, "running", { ago: 8000, attempts: 3, attempt: yielded(3, 3600), continuationWait: cw("waiting", "after", 3600, -2 * 60) }),
    ask("ask-cont-tomorrow", "明早再看夜间构建", MIKA, "running", { ago: 9500, attempts: 1, attempt: yielded(1, 600), continuationWait: cw("waiting", "after", 600, 30 * 3600) }),
  );
  // `?askcont&r357` (owner 2026-12-28, r357 contract v1): stalls in plain words — how long without progress, who was
  // told (已通知 only once delivered; a hidden recipient is never named), 继续 when canResume (else why not) — and
  // condition waits with a deadline. Eva handles them, so her 接下来 and composer line show them.
  if (new URLSearchParams(location.search).has("r357")) {
    // As r357 hosts send them (rush 2026-12-28): the /v2/asks row keeps the light wait (state, kind, since, nextWakeAt,
    // pauseReason); the r357 fields are the tree node's only (`__tree` here: mock.routing serves it as the node's read).
    const stall = (progressAgo: number | null, pausedAgo: number, notification: unknown, extra: Record<string, unknown> = {}) => ({
      ...cw("paused", "after", pausedAgo, null), pauseReason: "stall", __tree: { pauseReason: "stall", waitKind: "after", deadlineAt: null,
      lastProgressAt: progressAgo === null ? null : iso(progressAgo), pausedAt: iso(pausedAgo), notification, canResume: true, resumeBlockedReason: null,
      emptyWakes: 8, stallThreshold: 8, ...extra } });
    const cond = (waitKind: string, deadlineIn: number | null, kind = waitKind) => ({ ...cw("waiting", kind, 300, null), __tree: { waitKind, deadlineAt: deadlineIn === null ? null : at(deadlineIn),
      lastProgressAt: iso(300), pausedAt: null, pauseReason: null, notification: null, canResume: false, resumeBlockedReason: null } });
    asks.unshift(
      ask("ask-r357-delivered", "轮询上游 CI 直到变绿", ["d-akari", "Akari"], "running", { ago: 700, attempts: 9, attempt: yielded(9, 720), continuationWait: stall(75 * 60, 12 * 60, { recipientLabel: "Alice", state: "delivered", at: iso(11 * 60) }) }),
      ask("ask-r357-hidden", "核对夜间备份", MIKA, "running", { ago: 9100, attempts: 8, attempt: yielded(8, 900), continuationWait: stall(3 * 3600, 15 * 60, { recipientLabel: null, state: "delivered", at: iso(14 * 60) }) }),
      ask("ask-r357-queued", "整理评测日志", SORA, "running", { ago: 9200, attempts: 8, attempt: yielded(8, 600), continuationWait: stall(50 * 60, 5 * 60, { recipientLabel: "Alice", state: "queued", at: iso(4 * 60) }) }),
      ask("ask-r357-peer", "复查 Remote 训练队列", ALDEN, "running", { ago: 9300, attempts: 8, attempt: yielded(8, 600), continuationWait: stall(95 * 60, 8 * 60, { recipientLabel: "chief-rush", state: "peerAccepted", at: iso(7 * 60) }) }),
      ask("ask-r357-failed", "盯发布流水线", REI, "running", { ago: 9400, attempts: 8, attempt: yielded(8, 600), continuationWait: stall(2 * 86400, 20 * 60, { recipientLabel: "Alice", state: "failed", at: iso(19 * 60) }, { canResume: false, resumeBlockedReason: "handlerBusy" }) }),
      ask("ask-r357-wakes", "等上游镜像同步", EVA, "running", { ago: 9500, attempts: 8, attempt: yielded(8, 600), continuationWait: stall(null, 3 * 60, null) }),
      ask("ask-r357-command", "等编译结束再跑测试", ["kai", "Kai"], "running", { ago: 200, attempts: 2, attempt: yielded(2, 300), continuationWait: cond("command", 45 * 60) }),
      ask("ask-r357-process", "等导出进程退出", SORA, "running", { ago: 2100, attempts: 2, attempt: yielded(2, 300), continuationWait: cond("processExit", 2 * 3600) }),
      ask("ask-r357-file", "等报告文件生成", MIKA, "running", { ago: 2200, attempts: 2, attempt: yielded(2, 300), continuationWait: cond("file", null) }),
      ask("ask-r357-http", "等本机服务起来", ALDEN, "running", { ago: 2300, attempts: 2, attempt: yielded(2, 300), continuationWait: cond("http", 10 * 60) }),
      // r357 A r3: a wait whose condition was lost (wakes once, interrupted, at its deadline) and a kind this app does not know.
      ask("ask-r357-interrupted", "等外部签名服务回调", REI, "running", { ago: 2400, attempts: 3, attempt: yielded(3, 300), continuationWait: cond("interrupted", 30 * 60) }),
      ask("ask-r357-other", "等上游队列空出来", EVA, "running", { ago: 2500, attempts: 2, attempt: yielded(2, 300), continuationWait: cond("queueDrain", 20 * 60) }),
    );
  }
}
// `?askwait` (orca study, owner-approved 2026-12-11): yielded waits bound to child delegations, as the full record carries
// them (`boundedContinuation.current.declaration.wake`, lib/childWait). Each child's state is its own record's: waiting on
// all (mixed), on any, children that failed / were stopped / were accepted (still 已交回), children this host cannot read
// (another host's id, a native child, a state this app does not know) and nine children (「+N」).
export const CHILD_WAITS: Record<string, { kind: "children"; children: { kind: string; id: string }[]; until: string }> = {};
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("askwait")) {
  const hex = (prefix: string) => `ask-${prefix}${"0".repeat(32 - prefix.length)}`;
  const by = (party: Party) => ({ requester: { kind: "agent" as const, cutexSessionId: party[0], cutex_session_id: party[0], name: party[1] } });
  const yielded = { n: 1, state: "yielded", turnId: "t1", startedAt: iso(2400), endedAt: iso(1500), model: null, activity: { toolCalls: 12 } };
  const waiting = { state: "waiting", kind: "children", since: iso(1500), nextWakeAt: null };
  const done = (ago: number, preview: string, over: Partial<AskSummary> = {}) => ({ ago, attempt: ended(ago - 60, ago - 600), answerId: `ans-${ago}`, answerPreview: preview, ...over });
  const parent = (askId: string, title: string, target: Party, until: string, children: { kind?: string; id: string }[]) => {
    CHILD_WAITS[askId] = { kind: "children", until, children: children.map((c) => ({ kind: c.kind ?? "delegation", id: c.id })) };
    return ask(askId, title, target, "running", { ago: 3000, attempts: 1, attempt: yielded, continuationWait: waiting });
  };
  const win = hex("7b2e41"), linux = hex("a90c3d"), mac = hex("4f18e6");
  const mirrorA = hex("c3d5a0"), mirrorB = hex("e81f27"), mirrorC = hex("59b0d4");
  const reviewA = hex("2d7c90"), reviewB = hex("b4e613"), reviewC = hex("6a0f5e");
  const peer = hex("f0e1d2"), weird = hex("1c9b3a");
  const batch = ["8e3a11", "3b7d22", "d1c033", "47fa44", "9c2e55", "e5b766", "0a4d77", "6f1388", "bb9299"].map(hex);
  asks.unshift(
    parent("ask-wait-all", "汇总 Windows / Linux / macOS 三平台验证", SORA, "all", [{ id: win }, { id: linux }, { id: mac }]),
    ask(win, "Windows 安装包验证", ALDEN, "answered", { ...by(SORA), ...done(2200, "Windows 11 安装、升级、卸载都通过。"), review: "awaitingAcceptance" }),
    ask(linux, "Linux 安装包验证", MIKA, "running", { ...by(SORA), ago: 2300, ran: 2100 }),
    ask(mac, "macOS 安装包验证", REI, "queued", { ...by(SORA), ago: 2300, queuePosition: 2 }),

    parent("ask-wait-any", "任一镜像源可用就开始同步", MIKA, "any", [{ id: mirrorA }, { id: mirrorB }, { id: mirrorC }]),
    ask(mirrorA, "探测清华镜像", HELPER, "running", { ...by(MIKA), ago: 1400, ran: 1300 }),
    ask(mirrorB, "探测阿里云镜像", ALDEN, "running", { ...by(MIKA), ago: 1400, ran: 1250 }),
    ask(mirrorC, "探测官方源", EVA, "pendingReview", { ...by(MIKA), ago: 1400 }),

    parent("ask-wait-failed", "两份复审都结束后再合并", ALDEN, "all", [{ id: reviewA }, { id: reviewB }, { id: reviewC }]),
    ask(reviewA, "复审：存储迁移", REI, "failed", { ...by(ALDEN), ago: 2600, attempt: ended(2500, 2000, { state: "failed", lastError: "runtime exited: model quota exhausted (429)" }), closed: "completed", closedAt: iso(1990) }),
    ask(reviewB, "复审：界面文案", SORA, "interrupted", { ...by(ALDEN), ago: 2600, attempt: ended(2500, 1800, { state: "interrupted" }), closed: "stopped", closedAt: iso(1790) }),
    ask(reviewC, "复审：测试覆盖", MIKA, "answered", { ...by(ALDEN), ...done(2600, "覆盖足够，没有阻塞问题。"), review: "accepted", closed: "accepted", closedAt: iso(1700) }),

    parent("ask-wait-odd", "等对端主机和原生子任务的结果", REI, "all", [{ id: peer }, { kind: "native", id: "thread-7f3a9c" }, { id: weird }]),
    ask(weird, "整理旧版记录", HELPER, "telepathy" as AskSummary["execution"], { ...by(REI), ago: 1900 }),

    parent("ask-wait-many", "批量重跑 9 组基准再出报告", HELPER, "all", batch.map((id) => ({ id }))),
    ...batch.map((id, i) => i < 3
      ? ask(id, `基准第 ${i + 1} 组`, [ALDEN, MIKA, REI][i % 3]!, "answered", { ...by(HELPER), ...done(3000 - i * 100, `第 ${i + 1} 组完成。`) })
      : i < 7 ? ask(id, `基准第 ${i + 1} 组`, [ALDEN, MIKA, REI, SORA][i % 4]!, "running", { ...by(HELPER), ago: 2000, ran: 1800 - i * 60 })
      : ask(id, `基准第 ${i + 1} 组`, EVA, "queued", { ...by(HELPER), ago: 2000, queuePosition: i - 6 })),
  );
}
export const byId = new Map(asks.map((a) => [a.askId, a]));
/** r289 owner close receipts by actionId (askDispose replays). */
export const disposals = new Map<string, { askId: string; outcome: AskDisposeOutcome; result: AskDisposeResult }>();

export const ANSWERS: Record<string, string> = {
  "ask-done": "共 **3** 处调用 flush，统一加 `expectedRevision` 即可。\n\n| 位置 | 状态 | 说明 |\n| --- | --- | --- |\n| `server.rs:3830` | 未校验 | 直接写入 revision |\n| `user_input.rs:212` | 已校验 | 走 CAS |\n| queue 面板「立即发送」 | 未校验 | 绕过 `dispatch_queue_flush`，需要改成同一入口并补并发测试，覆盖两个设备同时点「立即发送」的情况以及队列已被另一端清空的情况；另外 `queue_take_for_edit` 也要一起看，它在取回编辑时同样不带修订号，可能把另一端刚加的条目覆盖掉 |\n\n建议在 `dispatch_queue_flush` 统一加 `expectedRevision`。",
  "ask-run": "改好了：`dispatch_queue_flush` 现在做 CAS，并发 flush 返回 `revision_conflict`。\n\n- `cargo test --lib management::v2::user_input`：41 passed\n- 新增测试 `flush_rejects_stale_revision`",
};

/** Answers whose turn the owner steered into (「加入此委托」): the 主人插话过 badge. */
export const OWNER_STEERED = new Set(["ask-done", "ask-run"]);

export const BRIEFS: Record<string, string> = {
  "ask-done": "找出所有调用 queue flush 的地方，列出每处是否校验了 revision。只读，不要改代码。",
  "ask-run": "给 `dispatch_queue_flush` 加 CAS：带上 `expectedRevision`，不一致时拒绝并返回 `revision_conflict`。改完跑 `cargo test --lib management::v2::user_input`。",
  "ask-queue2": "为并发 flush 补一个测试：两个 flush 同时带同一个 revision，只能有一个成功。",
};
