// ?inputLedger&serviceNotices: owner 2026-12-28 (delegation-b7cbb4) — five edits to a service's settings left five raw
// `{"actor":…,"type":"SERVICE_CHANGED"}` rows in Kai's 「接下来 · 待读留言」 and in their hover. SYNTHETIC rows in cutex's
// shapes (services/change_notice.rs: sender `cutex-services`, JSON with sorted keys, schemaVersion 1 per service, 2 for
// one actor's edits to several services merged), not a capture: five pending notes (whole bodies on the Agent Bus, the
// ledger keeping cutex's 80-character preview), and a read-in turn with a service notice, a merged one and a typed
// cutex body this desktop does not know.
import type { InputRecord } from "@cutex-desktop/protocol";

export const SERVICE_NOTICES_SCENE = typeof location !== "undefined" && new URLSearchParams(location.search).has("serviceNotices");
const FIXTURE = "SYNTHETIC preview row (dev/mockServiceNotices): cutex SERVICE_CHANGED shapes, not a capture";
const SOURCE = "cutex-services";
const OWNER = { kind: "owner", name: "Owner (UI)" };
const GIFT = { name: "工具·礼包上架选择", projectId: "griffin-local", slug: "griffin-gift-selector" };
const SHOP = { name: "店铺预览", projectId: "griffin-local", slug: "griffin-shop-preview" };

const at = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
/** serde_json's Map: keys sorted, as cutex sends them. */
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : value;
const update = (secondsAgo: number, before: Record<string, unknown>, after: Record<string, unknown>) => ({ action: "update", after, at: at(secondsAgo), authorization: "owner", before });
const v1 = (service: unknown, changes: unknown[]) => JSON.stringify(sorted({ actor: OWNER, changes, schemaVersion: 1, service, type: "SERVICE_CHANGED" }));

/** The five pending notes: the owner's edits, oldest first (seconds ago). */
const PENDING: { id: string; ago: number; body: string }[] = [
  { id: "svc-n1", ago: 200, body: v1(GIFT, [update(200, { idleStopPreset: "forever" }, { idleStopPreset: "24h" })]) },
  { id: "svc-n2", ago: 190, body: v1(GIFT, [update(190, { idleStopPreset: "24h" }, { idleStopPreset: "7d" })]) },
  { id: "svc-n3", ago: 170, body: v1(GIFT, [update(170, { lifetime: "ephemeral", ownerScope: "session" }, { lifetime: "persistent", ownerScope: "project" })]) },
  { id: "svc-n4", ago: 120, body: v1(GIFT, [{ action: "restart", after: {}, at: at(120), authorization: "owner", before: {}, reason: "换了端口后重启" }]) },
  { id: "svc-n5", ago: 60, body: v1(SHOP, [update(60, { state: "enabled" }, { state: "stopped" })]) },
];

/** cutex's ledger preview: whitespace collapsed, the first 80 characters, nothing added. */
const preview = (text: string) => [...text.replace(/\s+/g, " ").trim()].slice(0, 80).join("");

/** Kai's waiting pending notes in the input ledger (sender as cutex records `cutex-services`). */
export function serviceNoticeRecords(id: string, revision: number): InputRecord[] {
  return PENDING.map((row) => ({
    inputId: row.id, cutexSessionId: id, kind: "agentMessage", sender: { kind: "cutex", id: SOURCE, name: SOURCE, host: null, cutexSessionId: null },
    intent: { strategy: null, deliveryMode: "passive", timing: null }, preview: preview(row.body), createdAt: at(row.ago), state: "waiting", reason: "passive",
    since: at(row.ago), deadline: null, stage: null, surface: "pendingNotes", order: null, turnId: null, timelineItemId: null, runtimeGeneration: 1, attempt: 1,
    supersededBy: null, batchId: null, askId: null, remote: null, stalled: null, actions: ["dismiss"], error: null, evidence: null,
    details: { fixture: FIXTURE }, rev: 1, stateRevision: revision, updatedAt: at(row.ago),
  }) as unknown as InputRecord);
}

/** Their whole bodies on the Agent Bus (bootstrap agentBusMessages), as cutex queues them. */
export function serviceNoticeBusSnapshot(id: string): unknown[] {
  if (!SERVICE_NOTICES_SCENE || id !== "kai") return [];
  return PENDING.map((row) => ({
    messageId: row.id, fromCutexSessionId: SOURCE, toCutexSessionId: id, deliveryMode: "passive", deliveryKind: "note", content: row.body, body: row.body, state: "pending",
    sender: { id: SOURCE, name: null, runtime: null }, senderKind: "service", queuedAt: at(row.ago),
  }));
}

/** A read-in turn: one owner edit, one actor's edits to two services merged (schemaVersion 2), and an unknown typed body. */
export function serviceNoticeTurn(startedAt: number) {
  const merged = JSON.stringify(sorted({
    actor: { id: "eva", kind: "agent", name: "cutex.eva" }, noticeIds: ["svc-m1", "svc-m2"], schemaVersion: 2, type: "SERVICE_CHANGED",
    services: [
      { changes: [update(900, { port: 18177 }, { port: 18178 })], service: GIFT },
      { changes: [{ action: "start", after: { state: "enabled" }, at: at(895), before: { state: "stopped" } }], service: SHOP },
    ],
  }));
  const typed = JSON.stringify({ type: "PEER_LINK_CHANGED", host: "alpha", state: "linked", at: at(880) });
  const event = (n: number, sourceId: string, type: string, payload: string) => ({
    type: "functionCallOutput", id: `svc-turn:external:${n}`, name: "external_event", namespace: "external",
    output: JSON.stringify({ source: { kind: "service", id: sourceId }, type, text: `Message Type: ${type}\nSender: ${sourceId}\nPayload:\n${payload}` }),
  });
  return {
    id: "svc-turn", status: "completed", startedAt, completedAt: startedAt + 30,
    items: [
      event(0, SOURCE, "SERVICE_CHANGED", v1(GIFT, [update(910, { idleStopPreset: "forever" }, { idleStopPreset: "24h" })])),
      event(1, SOURCE, "SERVICE_CHANGED", merged),
      event(2, "cutex-peers", "PEER_LINK_CHANGED", typed),
      { type: "agentMessage", id: "svc-turn:agent", text: "收到，礼包服务的自动休眠改成 24 小时了，我这边不用动。" },
    ],
  };
}
