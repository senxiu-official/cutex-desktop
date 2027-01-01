import type { OwnerPin, OwnerPinAnswer, OwnerPinAnswerRequest, OwnerPinChange, OwnerPinList, OwnerPinUpdateResult } from "../../../../shared/ownerPins";
import type { MockCore, ModuleMock } from "../../dev/mockTypes";

/** Preview only. No daemon endpoint: bookmarks are device preferences. Existing preview data wins. */
export const previewBookmarks = () => {
  const at = "2026-10-11T01:00:00Z";
  const turn = (sessionId: string, turnId: string, name: string, snippet: string, ordinal?: number) => ({ hostId: "local", kind: "turn", key: `${sessionId}:${turnId}`, title: ordinal ? `${name} · #${ordinal}` : name, params: { sessionId, turnId, ...(ordinal ? { ordinal: String(ordinal) } : {}) }, snapshot: { at, agentName: name, snippet } });
  const agent = (hostId: string, sessionId: string, title: string) => ({ hostId, kind: "agent", key: sessionId, title, params: { sessionId }, snapshot: { at, agentName: title } });
  const refs = [
    turn("eva", "turn-1", "Eva", "最初的设计讨论", 1),
    turn("wave", "wave-t36", "Wave-Director", "看看先前的这一轮，不离开当前阅读位置。", 36),
    turn("eva", "reverted-preview-turn", "Eva", "已撤销的来源轮：短片段仍可查找。"),
    agent("local", "mika", "Mika"),
    { hostId: "local", kind: "notes.note", key: "note-preview-1", title: "批注：旁注与聊天分开", params: { noteId: "note-preview-1" } },
    { hostId: "local", kind: "workspace.preview", key: "docs/DESIGN.md", title: "DESIGN.md", params: { path: "docs/DESIGN.md", sessionId: "eva" } },
    agent("preview-offline", "helper", "Offline helper"),
  ];
  return { version: 2 as const, records: refs.map((ref, index) => ({ id: `bookmark-preview-${index}`, createdAt: at, ref })) };
};
// 备忘 · 要处理 (cutex owner-pins): pins from Eva, Mika, Alden and Sora — two to decide, two to do, two notes, and three
// resolved (one withdrawn by its agent) — plus Wave-Director's on a remote host. `?pins` scripts Alden's conversation
// with the owner_pin calls behind two of them (the timeline card), and 8 s after start Alden adds one more (live event).

const scene = typeof location !== "undefined" && new URLSearchParams(location.search).has("pins");
const paAnswers = typeof location !== "undefined" && new URLSearchParams(location.search).has("paAnswers");
const NAMES: Record<string, string> = { eva: "Eva", mika: "Mika", alden: "Alden", sora: "Sora", wave: "Wave-Director", "review-a": "A" };
const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
let n = 0;

function pin(agentId: string, kind: OwnerPin["kind"], title: string, ago: number, extra: Partial<OwnerPin> = {}): OwnerPin {
  n += 1;
  return {
    pinId: `pin-${String(n).padStart(4, "0")}-6f2a`,
    key: null,
    author: "agent",
    agentId,
    agentName: NAMES[agentId] ?? null,
    kind,
    title,
    detail: null,
    links: [],
    turnId: null,
    state: "open",
    resolvedBy: null,
    resolution: null,
    createdAt: iso(ago),
    updatedAt: iso(ago),
    resolvedAt: null,
    revision: 1,
    ...extra,
  };
}

// ?revertInbox: the incoming-review scene's agent A ("review-a") has a 要处理 too, for 智能体动态 (owner 2026-12-14).
// `?pinBatch` (发送 N 条回答, owner 2026-12-18): two more decisions with options; `?pinBatchFail`: the host refuses the
// answer to the Remote one (owner_pins_unavailable), so the batch reports one not sent.
const batchScene = typeof location !== "undefined" && /[?&]pinBatch/.test(location.search);
const batchFail = typeof location !== "undefined" && new URLSearchParams(location.search).has("pinBatchFail");
const reviewScene = typeof location !== "undefined" && new URLSearchParams(location.search).has("revertInbox");
const local: OwnerPin[] = [
  pin("alden", "decide", "the next release 要不要带上 heavy-read 默认值 4？", 3 * 3600, {
    key: "the next release-heavy-read",
    // owner-pin-answers: two options (the recommended one first) and a custom answer.
    options: [{ label: "选 4", description: "两台机器都不卡，Remote 慢一点" }, { label: "按机器自动", description: "多一条探测，第一次启动慢约 3 s" }],
    allowCustom: true,
    answer: null,
    detail: "实测 2/4/6/8：4 在 EVA 上最稳（p95 −38%），6 在 Remote 更快但偶发卡顿。选 4 还是按机器自动？\n\n| 并发 | p95 | 卡顿 |\n| --- | --- | --- |\n| 2 | 1830 ms | 0 |\n| 4 | 1135 ms | 0 |\n| 6 | 990 ms | 2 |\n| 8 | 1410 ms | 7 |\n\n- **选 4**：两台机器都不卡，Remote 慢一点\n- **按机器自动**：多一条探测，第一次启动慢约 3 s\n\n原始数据在 `D:/Work/builds/demo-release/bench/heavy-read.csv`。",
    links: [{ target: "cutex:artifact/af-3f9a1c2e7b8d4e05a1c2d3e4f5a6b7c8@2", label: "heavy-read 实测 v3" }],
    turnId: "alden-t2",
  }),
  ...(reviewScene ? [pin("review-a", "decide", "回退前确认：B 的接口校对要不要先放行？", 20 * 60, { detail: "回退会移除第 59 轮之后的回复；B 的校对结果还在待审来信里。", links: [{ target: "https://example.com/revert-plan", label: "回退方案" }] })] : []),
  // A long title, a multi-line preview and several links (the popover's crowded case, owner 2026-12-14).
  pin("alden", "decide", "过目：待审来信面板改版效果（已合入 main），看完定要不要把同样的条目规则推广到请求卡和审批项", 14 * 60, {
    detail: "按新 UI 规范改了待审来信面板：动作贴气泡、暂停行不动、回退预览用时间代替轮次 id。\n\n- 亮色、暗色、窄窗格三组前后对照\n- 规则页 docs/ui/item-with-actions.md 已更新\n\n要推广的话，下一步是请求卡（约 2 h）。",
    links: [
      { target: "cutex:artifact/af-3f9a1c2e7b8d4e05a1c2d3e4f5a6b7c9@1", label: "前后对照截图" },
      { target: "D:/Work/app/docs/ui/item-with-actions.md", label: "UI 规范 docs/ui" },
      { target: "https://example.com/incoming-panel-review", label: "视觉审查记录" },
    ],
    turnId: "alden-t2",
  }),
  // owner-pin-answers: a question without options (free text) and one already answered with an option and a note.
  ...(batchScene ? [
    pin("eva", "decide", "r337 先发 Windows 还是两平台一起？", 50 * 60, { detail: "Linux 包的签名还差一步，约 1 h。", options: [{ label: "先发 Windows", description: "今晚可发，Linux 明早补" }, { label: "两平台一起", description: "晚约 1 h" }], allowCustom: true, answer: null }),
    pin("eva", "decide", "Remote 上的旧构建缓存要清吗？", 70 * 60, { detail: "占 86 GB，最近 30 天没用过。", options: [{ label: "清掉", description: "释放 86 GB" }, { label: "保留", description: null }, { label: "只清 30 天前的", description: null }], allowCustom: false, answer: null }),
  ] : []),
  pin("sora", "decide", "r336 的发布说明用什么标题？", 2 * 3600, { detail: "一句话即可，会放在更新提示的第一行。", options: [], allowCustom: true, answer: null }),
  pin("mika", "decide", "Shelf 公共区的分隔用细线还是卡片？", 30 * 3600, {
    state: "done", resolvedBy: "owner", resolvedAt: iso(26 * 3600),
    options: [{ label: "细线加「公共」字样", description: "占位少，和私有区对比清楚" }, { label: "卡片", description: "层次更明显，但多一层边框" }],
    allowCustom: true,
    answer: { kind: "option", optionIndex: 0, label: "细线加「公共」字样", note: "空间紧时退成细线", answeredAt: iso(26 * 3600) },
  }),
  ...(paAnswers ? [
    pin("mika", "decide", "周五的桌面评审改到几点？", 10 * 3600, {
      state: "done", resolvedBy: "personalAssistant", resolvedAt: iso(2 * 3600),
      answeredBy: "personalAssistant", answeredBySessionId: "kai",
      answer: { kind: "custom", text: "周五上午十点。", note: "已预留一小时。", answeredAt: iso(2 * 3600) },
    }),
    pin("eva", "decide", "归档后的周报放在哪？", 12 * 3600, {
      state: "done", resolvedBy: "owner", resolvedAt: iso(3 * 3600), answeredBySessionId: "kai",
      answer: { kind: "option", optionIndex: 0, label: "放进项目档案", note: null, answeredAt: iso(3 * 3600) },
    }),
  ] : []),
  pin("eva", "todo", "用 USB 连上手机并打开 adb 调试", 26 * 3600, { detail: "装 APK 要用；连好后在对话里说一声。", turnId: "turn-0" }),
  pin("mika", "decide", "侧栏自动整理：按项目还是按最近活跃？", 2 * 86400, { links: [{ target: "https://example.com/sidebar-preview", label: "两种排法预览" }] }),
  pin("alden", "todo", "Win+R 里运行 the next release 激活命令（三个变量先去掉）", 40 * 60, {
    key: "the next release-activate",
    detail: "pwsh -NoProfile -File D:/Work/builds/demo-release/tracks/host-02/activate.ps1",
    turnId: "alden-t3",
  }),
  pin("sora", "note", "DESKTOP_PARITY.md 第 3 节是 timeline 改动的检查单", 5 * 86400, { links: [{ target: "D:/Work/app/docs/DESKTOP_PARITY.md", label: "DESKTOP_PARITY.md" }] }),
  pin("eva", "note", "夜间测试的失败用例都在 e2e/nightly-1109.md", 9 * 3600),
  pin("mika", "todo", "看一眼新的输入框草稿迁移", 4 * 86400, { state: "done", resolvedBy: "owner", resolvedAt: iso(3 * 86400) }),
  pin("eva", "decide", "要不要把旧的测试升级包 删掉？", 6 * 86400, { state: "dropped", resolvedBy: "agent", resolution: "你在对话里说了删，已删除，释放 41 GB。", resolvedAt: iso(5 * 86400) }),
  pin("sora", "todo", "给 Waveline 重新 pin cutex-mobile", 7 * 86400, { state: "done", resolvedBy: "agent", resolution: "已 pin 到 0.2.4。", resolvedAt: iso(6 * 86400) }),
];

const remote = new Map<string, OwnerPin[]>();
function remoteOf(hostId: string): OwnerPin[] {
  let list = remote.get(hostId);
  if (!list) {
    list = [pin("wave", "decide", "夜间 e2e 的 3 个失败用例要不要先跳过？", 7 * 3600)];
    // ?mh&pinSameId: the remote agent shares a session ID with HOST-A's Helper.
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("pinSameId")) {
      list.push(pin("helper", "todo", "检查远端工作站的构建结果", 60, { agentName: "Helper" }));
    }
    remote.set(hostId, list);
  }
  return list;
}

function api(list: OwnerPin[], hostId: string, emitHost: (method: string, params: Record<string, unknown>) => void) {
  const created = new Map<string, OwnerPin>();
  return {
    async ownerPins(query: { state?: "open" | "all"; agentId?: string; limit?: number }): Promise<OwnerPinList> {
      // cutex r289+: limit defaults to and is capped at 200; more is refused with 400.
      if (query.limit !== undefined && (query.limit < 1 || query.limit > 200)) throw new Error("invalid_request: limit must be 1..200");
      const pins = list.filter((p) => (!query.agentId || p.agentId === query.agentId) && (query.state === "all" || p.state === "open"));
      return { hostId, pins: structuredClone(pins), openCount: list.filter((p) => p.state === "open").length };
    },
    /** `owner-pins-create-v1` (POST /v2/owner-pins): an owner-written note under an agent (个人助理 今日's 记一下). */
    async ownerPinCreate(body: { actionId: string; kind: "note"; title: string; detail: string | null; agentId: string | null }): Promise<OwnerPin> {
      const prior = created.get(body.actionId);
      if (prior) return structuredClone(prior);
      const p = pin(body.agentId ?? "owner", body.kind, body.title, 0, { author: "owner", detail: body.detail });
      list.unshift(p);
      created.set(body.actionId, p);
      emitHost("cutex/ownerPin/changed", { pin: structuredClone(p) });
      return structuredClone(p);
    },
    /** owner-pin-answers (POST /v2/owner-pins/{id}/answer): an option or own text; the pin becomes done. Same answer again = replay. */
    async ownerPinAnswer(pinId: string, req: OwnerPinAnswerRequest): Promise<OwnerPinUpdateResult> {
      const p = list.find((x) => x.pinId === pinId);
      if (!p) return { ok: false, error: { code: "pin_not_found", message: "no pin with this id" } };
      if (p.kind !== "decide") return { ok: false, error: { code: "pin_not_decision", message: "only decision pins take answers" } };
      if (batchFail && p.title.startsWith("Remote")) return { ok: false, error: { code: "owner_pins_unavailable", message: "the pins store is busy" } };
      const options = p.options ?? [];
      const at = new Date().toISOString();
      const note = req.note?.trim() || null;
      let answer: OwnerPinAnswer;
      if ("optionIndex" in req) {
        const o = options[req.optionIndex];
        if (!o) return { ok: false, error: { code: "invalid_request", message: "optionIndex out of range" } };
        answer = { kind: "option", optionIndex: req.optionIndex, label: o.label, note, answeredAt: at };
      } else {
        if (options.length && p.allowCustom === false) return { ok: false, error: { code: "pin_custom_answer_disabled", message: "answer with one of the options" } };
        answer = { kind: "custom", text: req.text.trim(), note, answeredAt: at };
      }
      const same = (a: OwnerPinAnswer | null | undefined) => !!a && a.kind === answer.kind && JSON.stringify({ ...a, answeredAt: "" }) === JSON.stringify({ ...answer, answeredAt: "" });
      if (p.answer) return same(p.answer) ? { ok: true, pin: structuredClone(p) } : { ok: false, error: { code: "pin_answer_conflict", message: "the pin already has a different answer" } };
      if (p.state !== "open") return { ok: false, error: { code: "pin_not_open", message: "the pin is resolved" } };
      if (req.expectedRevision !== p.revision) return { ok: false, error: { code: "revision_conflict", message: `the pin changed (revision ${p.revision})` } };
      Object.assign(p, { answer, answeredBy: "owner", state: "done", resolvedBy: "owner", resolvedAt: at, updatedAt: at, revision: p.revision + 1 });
      emitHost("cutex/ownerPin/changed", { pin: structuredClone(p) });
      return { ok: true, pin: structuredClone(p) };
    },
    async ownerPinUpdate(pinId: string, change: OwnerPinChange): Promise<OwnerPinUpdateResult> {
      const i = list.findIndex((p) => p.pinId === pinId);
      if (i < 0) return { ok: false, error: { code: "pin_not_found", message: "no pin with this id" } };
      if ("delete" in change) {
        list.splice(i, 1);
        emitHost("cutex/ownerPin/changed", { pinId, deleted: true });
        return { ok: true, pin: null };
      }
      const p = list[i]!;
      if (change.expectedRevision !== undefined && change.expectedRevision !== p.revision)
        return { ok: false, error: { code: "pin_revision_conflict", message: `the pin changed (revision ${p.revision}); reload first` } };
      const at = new Date().toISOString();
      Object.assign(p, { state: change.state, updatedAt: at, revision: p.revision + 1, ...(change.state === "open" ? { resolvedBy: null, resolvedAt: null, resolution: null, ...(p.kind === "decide" ? { answer: null } : {}) } : { resolvedBy: "owner", resolvedAt: at }) });
      if (change.state === "open") {
        delete p.answeredBy;
        delete p.answeredBySessionId;
      }
      // Reopening a decision clears its answer so the owner can answer again (contract owner-pin-answers, 2026-12-14).
      emitHost("cutex/ownerPin/changed", { pin: structuredClone(p) });
      return { ok: true, pin: structuredClone(p) };
    },
  };
}

const call = (id: string, args: Record<string, unknown>, result: Record<string, unknown>) =>
  ({ type: "mcpToolCall", id, server: "cutex", tool: "owner_pin", status: "completed", durationMs: 40, arguments: args, result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } });

function aldenThread() {
  const now = Math.floor(Date.now() / 1000);
  const [decide, activate] = [local.find((p) => p.key === "the next release-heavy-read")!, local.find((p) => p.key === "the next release-activate")!];
  return {
    thread: {
      id: "thread-alden-pins",
      turns: [
        {
          id: "alden-t2", status: "completed", startedAt: now - 3 * 3600 - 300, completedAt: now - 3 * 3600,
          items: [
            { type: "userMessage", id: "ap-u2", content: [{ type: "text", text: "heavy-read 的并发测一下 2/4/6/8，给个建议。" }] },
            { type: "commandExecution", id: "ap-c2", command: "pwsh scripts/bench-heavy-read.ps1 -Levels 2,4,6,8", status: "completed", exitCode: 0, durationMs: 412000, aggregatedOutput: "level 2  p95 1830 ms\nlevel 4  p95 1135 ms\nlevel 6  p95  990 ms (2 stalls)\nlevel 8  p95 1410 ms (7 stalls)" },
            call("ap-p2", { kind: "decide", title: decide.title, detail: decide.detail, links: decide.links, key: decide.key }, { ok: true, pinId: decide.pinId, created: true, state: "open" }),
            { type: "agentMessage", id: "ap-a2", text: "测完了：**4 在 EVA 上最稳**（p95 比 2 低 38%），6 在 Remote 更快但偶尔卡住。要不要在 the next release 里把默认值定成 4，还是按机器自动选，等你定。" },
          ],
        },
        {
          id: "alden-t3", status: "completed", startedAt: now - 2700, completedAt: now - 2400,
          items: [
            { type: "userMessage", id: "ap-u3", content: [{ type: "text", text: "the next release 的 EVA kit 准备好了吗？" }] },
            { type: "commandExecution", id: "ap-c3", command: "pwsh D:/Work/builds/demo-release/tracks/host-02/check-only.ps1", status: "completed", exitCode: 0, durationMs: 95000, aggregatedOutput: "capture ok\ndry-run ok: 14 checks passed" },
            call("ap-p3", { kind: "todo", title: activate.title, detail: activate.detail, key: activate.key }, { ok: true, pinId: activate.pinId, created: true, state: "open" }),
            { type: "agentMessage", id: "ap-a3", text: "准备好了，capture 和 dry-run 都过了。激活命令我放进备忘了，你方便时从 Win+R 的 pwsh 里跑就行。" },
          ],
        },
      ],
    },
  };
}

export const mock: ModuleMock = {
  // owner-pins-create-v1: an owner note (个人助理 今日's 记一下; shared/personalAssistantsPhase1.ts).
  features: { new: ["owner-pins", "owner-pins-create-v1", "owner-pin-answers"] },
  api: (core: MockCore) => api(local, "local", (m, params) => core.emitHost(m, params)),
  remote: (hostId, emitHost) => api(remoteOf(hostId), hostId, emitHost),
  thread: (sessionId) => (scene && sessionId === "alden" ? aldenThread() : null),
  start(core) {
    try { if (localStorage.getItem("cutex-desktop.module.bookmarks") === null) localStorage.setItem("cutex-desktop.module.bookmarks", JSON.stringify({ saved: previewBookmarks() })); } catch { /* preview storage can be disabled */ }
    if (core.legacy || !scene) return;
    setTimeout(() => {
      const p = pin("alden", "note", "the next release kit 的 SHA：6be946de（cutex）/ 31cba5cc5（desktop）", 0, { key: "the next release-shas", turnId: "alden-t3" });
      local.unshift(p);
      core.emitHost("cutex/ownerPin/changed", { pin: structuredClone(p) });
    }, 8000);
  },
};
