import type { DesktopApi } from "../../../../shared/ipc";
import {
  type PaRole, readPaRemoteExpiredDecisionReply, readPaRemoteOverview, readPaRemoteRequestDecisionReply,
  readPaRemoteSource, type PaRemoteExpiredDecision, type PaRemoteOverviewQuery, type PaRemoteProjectsQuery,
  type PaRemoteRequestDecision,
} from "../../../../shared/personalAssistantsPhase1";
import { QUERY } from "./mock.config";

// ---- r308 cross-host scope (`?pa=xh`) ----
/** The workstation's instance as this mock's PA list reports it (remoteState; dev/mockBridge connects it in `?pa=xh`, so
 *  the desktop's host list names it); a paired Mac nobody here has a name for (short id); the nas, named by the
 *  assistant host's peer list (modules/peers/mock.ts). */
export const XH_WORK = "ci-mock-pa-ssh-7a3f01c2";
export const XH_MAC = "ci-6d61632d6d696e69000000000000000f";
export const XH_NEW = "ci-1d3c4a5b6c7d8e9f00112233445566ff";
const XH_STARTED = Date.now();
const xhDelay = () => new Promise((r) => setTimeout(r, 120));
export function mockCrossHost(assistants: () => readonly { id: string }[], refuse: (code: string) => never): Partial<DesktopApi> {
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
export function crossHostThread() {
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
