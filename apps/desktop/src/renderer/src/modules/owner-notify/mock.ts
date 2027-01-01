// Mock owner-notify (agent → owner messages) for the browser preview: a few records on Eva / Mika
// (ntf-a0: a reply still pending from Eva's oldest turn),
// the settings block, and the session methods. `?ownerdemo` adds a new urgent message after 5 s.
// ntf-s1 / ntf-s2 are cutex system notices (origin system: no 回复); every record can be deleted.
import type { OwnerNotification, OwnerNotifySettings } from "@cutex-desktop/protocol";
import type { DesktopApi, OwnerNotifyResult } from "../../../../shared/ipc";
import { asRecord, isPending, isAlerting, sanitizeOwnerNotifyPatch } from "../../../../shared/ownerNotify";
import { OWNER_NOTIFY_AGENT_FEATURE, sanitizeOwnerNotifyAgentPatch, type OwnerNotifyAgentView } from "../../../../shared/ownerNotifyAgent";
import type { MockCore, ModuleMock } from "../../dev/mockTypes";

const s10PagesScene = typeof location !== "undefined" && new URLSearchParams(location.search).has("s10pages");

const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();

function record(over: Partial<OwnerNotification> & Pick<OwnerNotification, "notificationId" | "agentId" | "text">): OwnerNotification {
  return {
    agentName: null,
    origin: "agent",
    level: "info",
    requestedLevel: over.level ?? "info",
    downgraded: null,
    muted: false,
    channels: ["desktop"],
    needsReply: false,
    delegation: null,
    job: null,
    turnId: null,
    state: "open",
    createdAt: iso(60),
    acknowledgedAt: null,
    reply: null,
    closedAt: null,
    ...over,
  };
}

const mockOwnerNotes: OwnerNotification[] = [
  // Still waiting for a reply from the oldest turn, many turns up (owner report 2026-10-18): the
  // composer's 等你回复 row (components/PendingOwnerNotes) jumps to it / answers it in place.
  record({
    notificationId: "ntf-a0",
    agentId: "eva",
    agentName: "Eva",
    turnId: "turn-0",
    createdAt: iso(1450),
    level: "attention",
    channels: ["desktop", "phone"],
    needsReply: true,
    text: "手机掉线了：请用 USB 重新连上并打开 **adb 调试**，连好后回复我一声，我再继续装 APK。",
  }),
  record({ notificationId: "ntf-a1", agentId: "eva", agentName: "Eva", turnId: "turn-1", createdAt: iso(880), state: "acknowledged", acknowledgedAt: iso(800), text: "协议类型已经从 `codex app-server generate-ts` 重新生成，**没有手写改动**。" }),
  record({
    notificationId: "ntf-a2",
    agentId: "eva",
    agentName: "Eva",
    turnId: "turn-3",
    createdAt: iso(190),
    level: "info",
    requestedLevel: "attention",
    downgraded: { from: "attention", reason: "rateLimit" },
    channels: [],
    job: "job-7f3a",
    text: "构建任务排上队了，大约 10 分钟出结果。",
  }),
  // A level a newer cutex sends that this app does not know (owner 2026-12-06): shown at info with 「其他级别（critical）」.
  asRecord({ ...record({ notificationId: "ntf-a2x", agentId: "eva", agentName: "Eva", turnId: "turn-4", createdAt: iso(60), channels: ["desktop"], text: "夜间备份的校验和对不上，我先停了同步，等你看一眼。" }), level: "critical" })!,
  record({
    notificationId: "ntf-a3",
    agentId: "eva",
    agentName: "Eva",
    turnId: "turn-4",
    createdAt: iso(20),
    level: "urgent",
    channels: ["desktop", "phone", "bigAlert"],
    needsReply: true,
    delegation: "ask-42",
    text: "生产库迁移卡在第 3 步：`users` 表的外键约束和旧数据冲突。\n\n要我**回滚到迁移前的快照**，还是先手动清理那 12 行孤儿数据？",
  }),
  record({
    notificationId: "ntf-s1",
    agentId: "eva",
    origin: "system",
    createdAt: iso(120),
    level: "attention",
    channels: ["desktop", "phone"],
    text: "消息没能送达（tsa_7c1e9 → mika）：event_too_large: the message message (912340 bytes of text, 913002 bytes as a model item) is larger than the recipient accepts (786432)",
  }),
  // A 定期任务 run that could not be submitted (cutex assistantRecurringFailed + recurringHealth; the PA mock's own 9:00
  // inbox schedule on Kai's session), and an older record of the same kind with only its two-language text.
  record({
    notificationId: "ntf-s3", agentId: "kai", agentName: "小爱", origin: "system", systemKind: "assistantRecurringFailed", createdAt: iso(300), level: "attention", channels: ["desktop"],
    recurringHealth: { event: "failed", cause: "runtimeOnline:transient", sourceKey: "schedule:schedule-297f18e38a174b8cb5576e9e60d8fbe8", sourceRevision: 2, runId: "schedule-run-f257fcc1f715b382e053556145e700ec5be62e159de6e7fe49e42dedc2c01214", at: iso(300), session: "kai" },
    text: "周期任务提交失败 / Recurring submission failed: schedule:schedule-297f18e38a174b8cb5576e9e60d8fbe8 (revision 2).\n启动或连接暂不可用。 / Starting or connecting is temporarily unavailable.\nRun: schedule-run-f257fcc1f715b382e053556145e700ec5be62e159de6e7fe49e42dedc2c01214. This records submission, not task success or owner receipt.",
  }),
  record({ notificationId: "ntf-s4", agentId: "kai", agentName: "小爱", origin: "system", systemKind: "assistantRecurringFailed", createdAt: iso(86_400), state: "acknowledged", acknowledgedAt: iso(86_000), level: "attention", text: "周期任务提交失败 / Recurring submission failed: schedule:schedule-297f18e38a174b8cb5576e9e60d8fbe8 (revision 2).\n启动或连接暂不可用。 / Starting or connecting is temporarily unavailable.\nRun: schedule-run-f257fcc1f715b382e053556145e700ec5be62e159de6e7fe49e42dedc2c01214. This records submission, not task success or owner receipt." }),
  // The artifact store was full (cutex artifactsQuotaFull): its English text names an internal setting; the card says it
  // in the desktop's words with 调整成果库上限.
  record({ notificationId: "ntf-s5", agentId: "scratch", origin: "system", systemKind: "artifactsQuotaFull", createdAt: iso(600), level: "attention", channels: ["desktop"], text: 'The artifact store is full (9.87 of 10.00 GiB): "weekly-report.md" was not published. Delete or archive old artifacts, or raise artifacts.quotaBytes in Settings.' }),
  record({ notificationId: "ntf-s2", agentId: "mika", origin: "system", createdAt: iso(7200), state: "acknowledged", acknowledgedAt: iso(7000), level: "attention", delegation: "ask-17", text: "委托 ask-17（整理 composer 快捷键，交给 Mika）已经 14 天没有变化（状态 running）。需要的话接受、追问或关闭它；它在关闭 30 天后归档。" }),
  // Long text: a path without spaces, a wide code line and many lines (wraps, clamps, 「展开」).
  record({
    notificationId: "ntf-a4",
    agentId: "eva",
    agentName: "Eva",
    createdAt: iso(60),
    level: "attention",
    channels: ["desktop"],
    text: [
      "夜间构建失败，日志在 `/srv/builds/nightly/2026-10-15/artifacts/desktop/linux-x64/logs/electron-builder-packaging-step-04-verbose.log`。",
      "",
      "```text",
      "Error: ENOENT: no such file or directory, open '/srv/builds/nightly/2026-10-15/artifacts/desktop/linux-x64/resources/app.asar.unpacked/node_modules/some-native-module/build/Release/binding.node'",
      "```",
      "",
      "已经试过：",
      "1. 清掉缓存重跑一次，同样的错；",
      "2. 换成上一版的 lockfile，同样的错；",
      "3. 在本机复现，正常。",
      "",
      "怀疑是构建机上的 node-gyp 版本不对。要我去改构建机的环境，还是先把这个原生模块钉回旧版本？",
    ].join("\n"),
  }),
  // `?toolsplit`: the note of the owner_notify call in the middle of Eva's turn-ts2 (owner 2026-12-04 「owner_notify 位置不对？」):
  // its card sits right after the call, not at the end of the turn. The mock call's result has no notificationId (matched by text).
  ...(typeof location !== "undefined" && new URLSearchParams(location.search).has("toolsplit")
    ? [record({ notificationId: "ntf-ts", agentId: "eva", agentName: "Eva", turnId: "turn-ts2", createdAt: iso(660), level: "attention", state: "acknowledged", acknowledgedAt: iso(600), text: "r302 套件已构建，等 Alden 的 smoke test" })]
    : []),
  record({ notificationId: "ntf-m1", agentId: "mika", agentName: "Mika", createdAt: iso(400), level: "attention", channels: ["desktop", "phone"], text: "Composer 的队列面板接好了，你有空看一眼交互？" }),
  record({ notificationId: "ntf-m0", agentId: "mika", agentName: "Mika", createdAt: iso(5000), state: "answered", needsReply: true, closedAt: iso(4000), acknowledgedAt: iso(4500), reply: { text: "用 shadcn 的那个。", repliedAt: iso(4000), clientUserMessageId: "owner-notify-reply-ntf-m0" }, text: "按钮用 shadcn 的还是 ZCode 的样式？" }),
];

// `?notesslow` (owner 2026-11-24, Director with many notes): Eva also has 15 old, acknowledged notes, one a day from 20 days
// ago, older than every turn of her first history page (her bootstrap is slow in this scene, dev/mockBridge). With
// `&perf&perfturns=60` she has older history too: the notes belong there and stay out of the first page.
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("notesslow")) {
  for (let d = 20; d > 5; d--) mockOwnerNotes.push(record({ notificationId: `ntf-old-${d}`, agentId: "eva", agentName: "Eva", turnId: `turn-old-${d}`, createdAt: iso(d * 86_400), state: "acknowledged", acknowledgedAt: iso(d * 86_400 - 600), level: "attention", text: `${d} 天前的进展：第 ${21 - d} 批测试跑完，结果已写进 PROGRESS。` }));
}

const mockOwnerSettings: OwnerNotifySettings = {
  delivery: { info: ["desktop"], attention: ["desktop", "phone"], urgent: ["desktop", "phone", "bigAlert"] },
  deliveryDefault: { info: ["desktop"], attention: ["desktop", "phone"], urgent: ["desktop", "phone", "bigAlert"] },
  bigAlertSound: true,
  toolAudience: "ownerFacing",
  rateLimit: { perHour: 12, urgentPerHour: 3 },
  agentOverrides: { scratch: "mute" },
  phonePaired: typeof location !== "undefined" && new URLSearchParams(location.search).has("phone"),
  channels: ["desktop", "phone", "bigAlert"],
  toolAudienceOptions: ["ownerFacing", "everyone", "directors", "none"],
};

// ?notifyAllow (cutex owner-notify-agent-allowlist): Kai and Eva have the tool by audience (owner-created / Director);
// Mika is granted individually and forced; scratch keeps its old mute. ?notifyAllow=none: the global audience is 不开放.
const NOTIFY_ALLOW = typeof location !== "undefined" ? new URLSearchParams(location.search).get("notifyAllow") : null;
const BY_AUDIENCE = new Set(["kai", "eva", "director", "director-r2"]);
if (NOTIFY_ALLOW !== null) {
  mockOwnerSettings.allowedAgents = ["mika"];
  mockOwnerSettings.agentOverrides = { scratch: "mute", mika: "force" };
  mockOwnerSettings.agentSettingsRevision = 7;
  if (NOTIFY_ALLOW === "none") mockOwnerSettings.toolAudience = "none";
}
function mockAgentView(id: string): OwnerNotifyAgentView {
  const allowed = (mockOwnerSettings.allowedAgents ?? []).includes(id);
  const audience = mockOwnerSettings.toolAudience;
  const includedByAudience = audience === "everyone" || (audience !== "none" && BY_AUDIENCE.has(id));
  return { cutexSessionId: id, revision: mockOwnerSettings.agentSettingsRevision ?? 0, active: id !== "gone", allowed, deliveryOverride: mockOwnerSettings.agentOverrides[id] ?? null, toolAudience: audience,
    includedByAudience, toolAllowed: audience !== "none" && (allowed || includedByAudience), toolListRequiresRestart: true };
}

const ownerNotesOf = (agentId: string) => structuredClone(mockOwnerNotes.filter((r) => r.agentId === agentId));

type Emit = (agentId: string, method: string, params: Record<string, unknown>) => void;

function mockOwnerNotifyApi(emit: Emit, settingsView: () => unknown, pages: MockCore["ownerNotificationPages"]): Pick<DesktopApi, "ownerNotifications" | "ownerNotificationsPage" | "ownerNotifyAction" | "patchOwnerNotify" | "ownerNotifyAgent" | "patchOwnerNotifyAgent"> {
  if (typeof location !== "undefined" && new URLSearchParams(location.search).has("ownerdemo")) {
    setTimeout(() => {
      const r = record({ notificationId: `ntf-live-${Date.now()}`, agentId: "mika", agentName: "Mika", level: "urgent", channels: ["desktop", "phone", "bigAlert"], needsReply: true, createdAt: new Date().toISOString(), text: "测试服务器磁盘只剩 2%，要我清理旧的构建产物吗？" });
      mockOwnerNotes.push(r);
      emit(r.agentId, "cutex/ownerNotify/created", { notification: structuredClone(r) });
    }, 5000);
  }
  return {
    async ownerNotificationsPage(query) {
      return pages.page(pages.rows(), query, s10PagesScene);
    },
    async ownerNotifications({ filter = "all", agentId, limit = 100 }) {
      return structuredClone(
        (s10PagesScene ? pages.rows() : mockOwnerNotes)
          .filter((r) => (!agentId || r.agentId === agentId) && (filter === "all" || (filter === "pending" ? isPending(r) : isAlerting(r))))
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .slice(0, limit),
      );
    },
    async ownerNotifyAction(agentId, action, notificationId, text): Promise<OwnerNotifyResult> {
      const r = mockOwnerNotes.find((x) => x.notificationId === notificationId && x.agentId === agentId);
      if (!r) return { ok: false, error: { code: "notification_not_found", message: "no such notification" } };
      if (action === "delete") {
        mockOwnerNotes.splice(mockOwnerNotes.indexOf(r), 1);
        emit(r.agentId, "cutex/ownerNotify/deleted", { notificationId, agentId });
        console.info("[mock] cutex/ownerNotify/delete", notificationId);
        return { ok: true, notification: structuredClone(r) };
      }
      if (action === "reply" && (r.origin === "system" || !r.needsReply)) return { ok: false, error: { code: "notification_not_replyable", message: "this notice takes no reply" } };
      const final = r.state === "answered" || r.state === "dismissed";
      if (action === "reply" && final) return { ok: false, error: { code: "notification_closed", message: "already answered or dismissed" } };
      if (!final) {
        const now = new Date().toISOString();
        if (action === "ack" && r.state === "open") Object.assign(r, { state: "acknowledged", acknowledgedAt: now });
        if (action === "reply") Object.assign(r, { state: "answered", acknowledgedAt: r.acknowledgedAt ?? now, closedAt: now, reply: { text: text ?? "", repliedAt: now, clientUserMessageId: `owner-notify-reply-${r.notificationId}` } });
        if (action === "dismiss") Object.assign(r, { state: "dismissed", acknowledgedAt: r.acknowledgedAt ?? now, closedAt: now });
        emit(r.agentId, "cutex/ownerNotify/updated", { notification: structuredClone(r) });
      }
      console.info(`[mock] cutex/ownerNotify/${action}`, notificationId, text ?? "");
      return { ok: true, notification: structuredClone(r) };
    },
    async ownerNotifyAgent(id) {
      await new Promise((r) => setTimeout(r, 150));
      return mockAgentView(id);
    },
    async patchOwnerNotifyAgent(id, raw) {
      const patch = sanitizeOwnerNotifyAgentPatch(raw);
      await new Promise((r) => setTimeout(r, 250));
      if (patch.expectedRevision !== (mockOwnerSettings.agentSettingsRevision ?? 0)) throw new Error(`stale_revision: owner notification settings changed (current ${mockOwnerSettings.agentSettingsRevision})`);
      const list = new Set(mockOwnerSettings.allowedAgents ?? []);
      if (patch.allowed === true) list.add(id);
      if (patch.allowed === false) list.delete(id);
      mockOwnerSettings.allowedAgents = [...list];
      if (patch.deliveryOverride !== undefined) {
        const { [id]: _drop, ...rest } = mockOwnerSettings.agentOverrides;
        mockOwnerSettings.agentOverrides = patch.deliveryOverride ? { ...rest, [id]: patch.deliveryOverride } : rest;
      }
      mockOwnerSettings.agentSettingsRevision = (mockOwnerSettings.agentSettingsRevision ?? 0) + 1;
      console.info("[mock] PATCH /v2/settings/owner-notify/agents", id, patch);
      return mockAgentView(id);
    },
    async patchOwnerNotify(patch) {
      const p = sanitizeOwnerNotifyPatch(patch);
      if (p.delivery) Object.assign(mockOwnerSettings.delivery, p.delivery);
      if (p.bigAlertSound !== undefined) mockOwnerSettings.bigAlertSound = p.bigAlertSound;
      if (p.toolAudience) mockOwnerSettings.toolAudience = p.toolAudience;
      if (p.rateLimit) Object.assign(mockOwnerSettings.rateLimit, p.rateLimit);
      if (p.agentOverrides) {
        // owner-notify-agent-allowlist hosts merge by key; older ones replace the map.
        const next: Record<string, "mute" | "force"> = NOTIFY_ALLOW !== null ? { ...mockOwnerSettings.agentOverrides } : {};
        for (const [k, v] of Object.entries(p.agentOverrides)) { if (v) next[k] = v; else delete next[k]; }
        mockOwnerSettings.agentOverrides = next;
        if (NOTIFY_ALLOW !== null) mockOwnerSettings.agentSettingsRevision = (mockOwnerSettings.agentSettingsRevision ?? 0) + 1;
      }
      console.info("[mock] PATCH /v2/settings ownerNotify", p);
      return settingsView() as never;
    },
  };
}

export const mock: ModuleMock = {
  api: (core) => {
    core.ownerNotificationPages.register(mockOwnerNotes);
    return mockOwnerNotifyApi((agentId, method, params) => core.emitCutex(agentId, method, params), () => core.settingsView(), core.ownerNotificationPages);
  },
  cutexState: (sessionId, core) => (core.legacy ? {} : { ownerNotifications: s10PagesScene ? core.ownerNotificationPages.page(mockOwnerNotes, { agentId: sessionId }).notifications : ownerNotesOf(sessionId) }),
  settings: () => ({ ownerNotify: structuredClone(mockOwnerSettings) }),
  ...(NOTIFY_ALLOW !== null ? { features: { new: [OWNER_NOTIFY_AGENT_FEATURE] } } : {}),
};
