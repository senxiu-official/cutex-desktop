import type { MockCore, ModuleMock } from "../../dev/mockTypes";
import { SESSION_FILES_REVERT_FEATURE, type FilesRevertFile, type FilesRevertPlan, type FilesRevertRequest, type FilesRevertResult } from "../../../../shared/filesRevert";

// Browser-preview data for the turn summary (轮尾摘要, lib/turnSummary; dev/mockTypes.ts): Mika's
// history. Turn 1 only reads (no summary), turn 2 has only a failed and a declined edit (no summary),
// turn 3 adds / updates / deletes / moves files and its final reply links an html report marked
// "open", a localhost URL, a code reference (not a chip), a Markdown file, a missing file (dropped by
// the existence check) and a web page.
// ?revertInbox, A. The normal renderer preview and its legacy mode keep the existing history.
import { INCOMING_CHANGED, type IncomingItem, type IncomingReviewApi, type IncomingPage, type RevertPreview } from "../../../../shared/incomingReview";
import type { MockMemoryRevert } from "../../dev/mockTypes";
import { QUOTA_GUARD_FEATURE } from "../../../../shared/quotaGuard";
import { quotaGuardMock, quotaGuardStart } from "./mock.quotaGuard";

// memory-revert-v1: A (review-a, project desktop) wrote project memory in turns 59–61; the projects mock keeps those
// versions and answers the preview and the restoration (`?noMemoryRevert`: a host without it).
const memoryRevert = () => (globalThis as { __cutexMockMemoryRevert?: MockMemoryRevert }).__cutexMockMemoryRevert;

// ?revertInbox=committing simulates a lost receipt after Confirm, before Close.
const scenario = typeof location !== "undefined" ? new URLSearchParams(location.search).get("revertInbox") : null;
export const incomingScene = scenario !== null;
const senders = ["B", "C", "D"];
const contents = [
  "已核对接口。旧版返回值缺少状态字段，建议补充默认值。",
  "测试清单已整理，涵盖空输入、重复提交和超时重试。尚未运行测试。",
  "接口版本已固定，请按第二版说明核对字段。",
];
const titles = ["校对接口", "测试清单", "版本已固定"];
const time = Math.floor(Date.now() / 1000) - 1800;
const user = (n: number, text: string) => ({ type: "userMessage", id: "owner-" + n, content: [{ type: "text", text }] });
const reply = (n: number, text: string) => ({ type: "agentMessage", id: "reply-" + n, text });
const turn = (n: number, items: unknown[]) => ({
  id: "turn-" + n, status: "completed", items, startedAt: time + n * 10, completedAt: time + n * 10 + 3,
});
const initial = [
  turn(58, [user(58, "先整理接口说明，再分别安排校对和测试。"), reply(58, "第 58 轮 · 接口说明已整理好，可以分开校对字段和准备测试清单。")]),
  turn(59, [user(59, "请 B 校对接口，重点看返回字段。"), reply(59, "第 59 轮 · 已委托 B 校对接口。")]),
  turn(60, [user(60, "请 C 整理测试清单，先不要执行测试。"), reply(60, "第 60 轮 · 已委托 C 准备测试清单。")]),
  turn(61, [{ type: "functionCallOutput", id: "d-note", name: "external_event", output: JSON.stringify({ source: { kind: "agent", id: "D" }, type: "MESSAGE", text: contents[2] }) }, reply(61, "第 61 轮 · 已收到 D 的版本说明，正在等 B 和 C 的回复。")]),
];
let turns = [...initial];
export const incomingThread = () => ({ thread: { id: "thread-review-a", turns } });
function item(n: number, read = false): IncomingItem {
  const name = senders[n]!;
  const allowed = !read;
  const action = allowed ? { allowed } : { allowed, reason: "possiblyRead" };
  return {
    inputId: "review-" + n, revision: "one", status: read ? "possiblyRead" : "pending",
    kind: read ? "notification" : n === 2 ? "message" : "delegationResult",
    origin: n === 2 ? "revertedHistory" : "revertPause",
    sender: read ? null : { displayName: name, hostId: "local", subjectId: name },
    receivedAt: new Date((time + (n === 2 ? 610 : 642)) * 1000).toISOString(),
    summary: read ? "第 58 轮的系统通知已进入上下文。" : contents[n]!,
    contentAvailable: true, readEvidence: read || n === 2 ? "enteredContext" : "unclaimed",
    source: { title: titles[n], turnId: n === 2 ? "turn-61" : undefined },
    actions: { release: action, abandon: action, retain: action },
  };
}

function empty(): IncomingPage {
  return { items: [], pendingCount: 0, localSenderHostId: "local", permissions: { manage: true }, hold: { mode: "off", revision: "0" } };
}
export function incomingMock(core: MockCore): IncomingReviewApi {
  const pages = new Map<string, IncomingPage>();
  const page = (id: string) => {
    if (!pages.has(id)) pages.set(id, empty());
    return pages.get(id)!;
  };
  const queue: unknown[] = [];
  const changed = (session: string) => core.emitCutex(session, INCOMING_CHANGED, { change: "item" });
  const deliver = (id: string) => {
    if (!queue.length) return;
    const next = { ...turn(58 + turns.length, queue.splice(0)), id: "replay-" + crypto.randomUUID() };
    turns.push(next);
    core.nativeEvent(id, "turn/started", { turn: { ...next, items: [], status: "inProgress" } });
    for (const input of next.items) core.nativeEvent(id, "item/completed", { turnId: next.id, item: input });
    core.nativeEvent(id, "turn/completed", { turn: next });
  };
  return {
    async incomingReview(id, query) {
      const p = page(id);
      // The memory block is read fresh each time (another write changes the plan and its digest).
      const preview = p.review?.phase === "ready" ? p.review.preview : null;
      const bridge = memoryRevert();
      if (preview && bridge) preview.memory = bridge.preview("desktop", id, preview.removedTurnIds);
      const items = p.items.filter(i => query?.status === "all" || i.status === "pending" || i.status === "possiblyRead");
      return structuredClone({ ...p, items, pendingCount: p.items.filter(i => i.status === "pending").length });
    },
    async prepareRevert(id, req) {
      if (id !== "review-a") throw new Error("revert_review_not_ready");
      const at = turns.findIndex(t => t.id === req.beforeTurnId);
      if (at < 0) throw new Error("incoming_review_revision_conflict");
      const { agentPause, changed: ownsPause } = core.setRevertPause(id, true);
      const removedTurnIds = turns.slice(at).map(row => row.id);
      const review = page(id).review = {
        revertReviewId: req.actionId, revision: "ready-1", phase: "ready", ownsPause, agentPause, beforeTurnId: req.beforeTurnId,
        preview: {
          removedTurnIds, historicalInputs: removedTurnIds.includes("turn-61") ? [item(2)] : [],
          outboundHistory: ["B", "C"].map((targetLabel, i) => ({ turnId: "turn-" + (59 + i), kind: "delegation", targetLabel, summary: titles[i]! })).filter(row => removedTurnIds.includes(row.turnId)),
        },
      };
      const bridge = memoryRevert();
      if (bridge) (review.preview as RevertPreview).memory = bridge.preview("desktop", id, removedTurnIds);
      changed(id);
      return review;
    },
    async confirmRevert(id, req) {
      const p = page(id);
      const r = p.review!;
      if (req.expectedRevision !== r.revision || r.phase !== "ready") throw new Error("incoming_review_revision_conflict");
      // cutex rechecks the ticked memories before deleting history.
      const bridge = memoryRevert();
      const removed = r.preview?.removedTurnIds ?? [];
      if (req.restoreMemoryIds?.length && bridge?.preview("desktop", id, removed).planDigest !== req.memoryPlanDigest) throw new Error("memory_plan_changed: the memory plan changed");
      if (scenario === "committing") {
        r.phase = "committing";
        r.revision = "committing-1";
        r.preview = null;
        changed(id);
        throw new Error("revert_review_outcome_unknown");
      }
      turns = turns.filter(row => !r.preview?.removedTurnIds.includes(row.id));
      const memory = req.restoreMemoryIds?.length && bridge ? bridge.restore("desktop", id, removed, req.restoreMemoryIds, req.memoryPlanDigest!) : null;
      r.receipt = memory ? { memory } : null;
      r.phase = "committed";
      r.revision = "committed-1";
      p.items = [item(0), item(1), ...r.preview!.historicalInputs.filter(row => req.retainInputIds.includes(row.inputId)), item(3, true)];
      changed(id);
      // Contract v4 (Claude): files rewound under a memory snapshot; `?rewindPending` leaves one topic to check.
      const pendingRewind = new URLSearchParams(location.search).has("rewindPending");
      const native = req.rewindFiles ? { result: { filesRewound: true, memoryProtection: { actionId: req.actionId, status: pendingRewind ? "pending" : "protected", ...(pendingRewind ? { uncertain: ["feedback-test-slot.md"] } : {}), externalWritesGuaranteed: false } } } : undefined;
      return { revertReviewId: r.revertReviewId, retainedInputIds: req.retainInputIds, ...(memory ? { memory } : {}), ...(native ? { native, warnings: [pendingRewind ? "memory_rewind_pending" : "memory_rewind_external_writes"] } : {}) };
    },
    async closeRevertReview(id, req) {
      const p = page(id);
      const review = p.review;
      if (!review || review.revertReviewId !== req.revertReviewId || review.revision !== req.expectedRevision) throw new Error("incoming_review_revision_conflict");
      p.review = null;
      const result = review.ownsPause ? core.setRevertPause(id, false) : { agentPause: review.agentPause };
      if (!result.agentPause) deliver(id);
      if (review.phase === "committed" && p.hold.mode !== "off") {
        setTimeout(() => {
          if (p.hold.mode !== "all" && (p.hold.sender?.subjectId !== "B" || p.hold.sender.hostId !== "local")) return;
          p.items.unshift({ ...item(0), inputId: "follow-up-" + req.actionId, origin: "incomingHold", kind: "message",
            receivedAt: new Date().toISOString(), source: null, summary: "补充说明已整理好，等你确认后再继续。" });
          changed(id);
        }, 2200);
      }
      changed(id);
      return { agentPause: result.agentPause, resumed: review.ownsPause, outcomeUnknown: review.phase === "committing" };
    },
    async reviewIncoming(id, req) {
      const p = page(id);
      const row = p.items.find(i => i.inputId === req.inputId)!;
      if (row.revision !== req.expectedRevision || row.status !== "pending") throw new Error("incoming_review_revision_conflict");
      row.status = req.decision === "abandon" ? "abandoned" : "released";
      row.revision = "two";
      if (row.status === "released") {
        const data = { originalInputId: row.inputId, provenance: row.origin, originalSender: row.sender, originalSource: row.source,
          originalContent: row.summary, note: req.ownerNote ? { label: "Owner note", author: "Owner", text: req.ownerNote } : null };
        queue.push({ id: req.actionId, type: "functionCallOutput", name: "external_event",
          externalInputView: { schema: "cutex.incoming-review-replay.v1", data },
          output: JSON.stringify({ source: { kind: "service", id: "Cutex incoming review" }, type: "incoming_review_replay", text: "Message Type: INCOMING_REVIEW_REPLAY\n" + JSON.stringify(data) }) });
        if (!p.review) deliver(id);
      }
      changed(id);
      return { item: structuredClone(row) };
    },
    async setIncomingHold(id, req) {
      const hold = page(id).hold = { mode: req.mode, revision: req.actionId, sender: req.mode === "sender" ? req.sender : null };
      changed(id);
      return { hold };
    },
  };
}

const ROOT = "D:\\Apps\\cutex-desktop";
const at = (rel: string) => `${ROOT}\\${rel.replace(/\//g, "\\")}`;

const REPORT = [
  "<!doctype html>",
  "<html lang=\"zh\">",
  "<head><meta charset=\"utf-8\"><title>Kutex 字体调查</title></head>",
  "<body>",
  "<h1>Kutex 字体调查</h1>",
  "<p>结论：中文用 Noto Sans SC，代码用 JetBrains Mono。</p>",
  "</body>",
  "</html>",
  "",
].join("\n");

const NOTES = ["# 字体调查笔记", "", "- Windows 默认回退到微软雅黑", "- macOS 回退到苹方", ""].join("\n");

function mikaThread() {
  const now = Math.floor(Date.now() / 1000);
  return {
    thread: {
      id: "thread-mika",
      turns: [
        {
          id: "mika-t1",
          status: "completed",
          startedAt: now - 2400,
          completedAt: now - 2340,
          items: [
            { type: "userMessage", id: "mika-u1", content: [{ type: "text", text: "看一下现在 Markdown 里用的是什么字体。" }] },
            { type: "commandExecution", id: "mika-c1", command: "rg -n \"font-family\" apps/desktop/src/renderer/src/styles.css", status: "completed", exitCode: 0, durationMs: 300, aggregatedOutput: "12:  font-family: var(--font-sans);" },
            { type: "agentMessage", id: "mika-a1", text: "正文走 `--font-sans`，代码块走 `--font-mono`，定义在 [styles.css](apps/desktop/src/renderer/src/styles.css:12)。" },
          ],
        },
        {
          id: "mika-t2",
          status: "completed",
          startedAt: now - 1800,
          completedAt: now - 1750,
          items: [
            { type: "userMessage", id: "mika-u2", content: [{ type: "text", text: "顺手把 README 的字体说明改一下。" }] },
            { type: "fileChange", id: "mika-f2a", status: "failed", changes: [{ path: at("README.md"), kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-old\n+new" }] },
            { type: "fileChange", id: "mika-f2b", status: "declined", changes: [{ path: at("README.md"), kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-old\n+new" }] },
            { type: "agentMessage", id: "mika-a2", text: "补丁没有应用上（被拒绝了），README 保持原样。" },
          ],
        },
        {
          id: "mika-t3",
          status: "completed",
          startedAt: now - 900,
          completedAt: now - 780,
          items: [
            { type: "userMessage", id: "mika-u3", content: [{ type: "text", text: "把字体调查写成报告，顺便把 preview 脚本改名，旧的草稿删掉。" }] },
            { type: "fileChange", id: "mika-f3a", status: "completed", changes: [{ path: at("docs/research/kutex-fonts.html"), kind: { type: "add" }, diff: REPORT }] },
            { type: "fileChange", id: "mika-f3b", status: "completed", changes: [{ path: at("docs/research/fonts-notes.md"), kind: { type: "add" }, diff: NOTES }] },
            {
              type: "fileChange",
              id: "mika-f3c",
              status: "completed",
              changes: [
                { path: at("apps/desktop/src/renderer/src/styles.css"), kind: { type: "update", move_path: null }, diff: "@@ -10,3 +10,4 @@\n :root {\n-  --font-sans: system-ui;\n+  --font-sans: \"Noto Sans SC\", system-ui;\n+  --font-mono: \"JetBrains Mono\", monospace;\n }" },
                { path: at("docs/research/fonts-draft.md"), kind: { type: "delete" }, diff: "# 草稿\n\n待整理\n" },
              ],
            },
            { type: "fileChange", id: "mika-f3d", status: "completed", changes: [{ path: at("scripts/preview-old.ps1"), kind: { type: "update", move_path: at("scripts/preview.ps1") }, diff: "@@ -1,2 +1,2 @@\n-$port = 5199\n+$port = 5306\n pnpm vite --port $port" }] },
            // A second edit of the same file: merged into one row.
            { type: "fileChange", id: "mika-f3e", status: "completed", changes: [{ path: at("apps/desktop/src/renderer/src/styles.css"), kind: { type: "update", move_path: null }, diff: "@@ -20 +20 @@\n-  line-height: 1.5;\n+  line-height: 1.6;" }] },
            { type: "commandExecution", id: "mika-c3", command: "pnpm vite --port 5306", status: "completed", exitCode: 0, durationMs: 1200 },
            {
              type: "agentMessage",
              id: "mika-a3",
              text: [
                "报告写好了：[Kutex 字体调查](docs/research/kutex-fonts.html \"open\")，笔记在 [fonts-notes.md](docs/research/fonts-notes.md)。",
                "",
                "预览服务跑在 `http://localhost:5306/`，样式改动在 [styles.css:12](apps/desktop/src/renderer/src/styles.css:12)。",
                "背景材料：[设计说明](docs/DESIGN.md)、[旧笔记](docs/missing-notes.md)、[Noto 字体](https://fonts.google.com/noto)。",
              ].join("\n"),
            },
          ],
        },
      ],
    },
  };
}

export const mock: ModuleMock = {
  thread: (sessionId) => (sessionId === "mika" ? mikaThread() : incomingScene && sessionId === "review-a" ? incomingThread() : null),
  // cutex `session-files-revert` (撤销这些改动 in the expanded turn summary; components/TurnFilesRevert).
  // cutex `quota-guard` (规则 › 额度守卫; `?quotaguard`: the five states, mock.quotaGuard.ts).
  features: { new: [SESSION_FILES_REVERT_FEATURE, QUOTA_GUARD_FEATURE, ...(incomingScene ? ["incoming-review-v1"] : [])] },
  api: (core) => ({ ...incomingMock(core), ...quotaGuardMock(core), filesRevert: async (sessionId, turnId, request) => filesRevertMock(core, sessionId, turnId, request) }),
  start: quotaGuardStart,
};

/**
 * The plan of a turn, built from its completed fileChange items in the session's mock history: every file can be
 * undone once (then it is already as before); a file a later turn also changed conflicts. `?revertConflict`
 * makes every file conflict (the blocked plan).
 */
const reverted = new Set<string>();

type MockTurn = { id: string; items?: { type: string; status?: string; changes?: { path: string; kind?: { type?: string; move_path?: string | null }; diff?: string }[] }[] };

function filesRevertMock(core: MockCore, sessionId: string, turnId: string, request: FilesRevertRequest): FilesRevertResult {
  const turns = ((core.threadRead(sessionId) as { thread?: { turns?: MockTurn[] } } | null)?.thread?.turns ?? []);
  const index = turns.findIndex((t) => t.id === turnId);
  if (index < 0) return { ok: false, code: "turn_not_found", message: "the turn does not exist in the bound thread", plan: null, journalPath: null };
  const changes = (t: MockTurn) => (t.items ?? []).filter((i) => i.type === "fileChange" && i.status === "completed").flatMap((i) => i.changes ?? []);
  const later = turns.slice(index + 1).filter((t) => changes(t).length);
  const laterPaths = new Set(later.flatMap((t) => changes(t).map((c) => c.path)));
  const conflictAll = typeof location !== "undefined" && new URLSearchParams(location.search).has("revertConflict");
  const key = `${sessionId}|${turnId}`;
  const done = reverted.has(key);
  const lines = (diff: string | undefined, sign: "+" | "-") => (diff ?? "").split("\n").filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).length;
  const byPath = new Map<string, FilesRevertFile>();
  for (const c of changes(turns[index]!)) {
    const kind = c.kind?.type ?? "update";
    const conflict = conflictAll || laterPaths.has(c.path);
    byPath.set(c.path, {
      path: c.path,
      relativePath: c.path.startsWith(`${ROOT}\\`) ? c.path.slice(ROOT.length + 1).replace(/\\/g, "/") : c.path,
      movePath: c.kind?.move_path ?? null,
      action: c.kind?.move_path ? "moveBack" : kind === "add" ? "delete" : kind === "delete" ? "recreate" : "restore",
      status: conflict ? "conflict" : done ? "alreadyReverted" : "ok",
      reason: conflict ? "the file changed after this turn: the reverse patch no longer applies" : null,
      // Undo removes what the turn added and puts back what it removed.
      added: kind === "add" ? 0 : kind === "delete" ? (c.diff ?? "").split("\n").filter(Boolean).length : lines(c.diff, "-"),
      deleted: kind === "add" ? (c.diff ?? "").split("\n").filter(Boolean).length : kind === "delete" ? 0 : lines(c.diff, "+"),
    });
  }
  const files = [...byPath.values()];
  const touched = files.filter((f) => laterPaths.has(f.path)).map((f) => f.relativePath ?? f.path);
  const plan: FilesRevertPlan = {
    turnId,
    planDigest: `sha256:mock-${key}-${done ? "done" : "open"}`,
    applicable: files.some((f) => f.status === "ok") && files.every((f) => f.status === "ok" || f.status === "alreadyReverted"),
    files,
    warnings: touched.length ? [{ kind: "laterTurnsTouchedFiles", turnIds: later.map((t) => t.id), paths: touched }] : [],
    applied: false,
    actionId: null,
    journalPath: null,
    recovered: [],
  };
  if (request.dryRun) return { ok: true, plan };
  if (request.expectedPlanDigest !== plan.planDigest) return { ok: false, code: "plan_changed", message: "plan changed since preview", plan, journalPath: null };
  if (!plan.applicable) return { ok: false, code: files.some((f) => f.status === "conflict") ? "revert_conflict" : "nothing_to_revert", message: "", plan, journalPath: null };
  reverted.add(key);
  return { ok: true, plan: { ...plan, applied: true, actionId: "frv-mock" } };
}
