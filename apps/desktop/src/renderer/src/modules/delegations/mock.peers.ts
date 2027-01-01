import type { AskSummary } from "../../../../shared/ipc";
import { RECEIPTS, iso, type Party, HELPER, MIKA, ask, ended } from "./mock.fixtures";

// ---------- cross-host (peers-v2): mirrors of Lead's delegations to workstation-lab, and incoming ones ----------

/** Paired hosts of the peers mock (modules/peers/mock.ts uses the same ids / labels). */
const WORKSTATION_LAB = { peerId: "ci-7a3f01c2b4d5e6f708192a3b4c5d6e7f", label: "workstation-lab" };
const ALPHA = { peerId: "ci-ae3e47b1c2d3e4f5a6b7c8d9e0f1a2b3", label: "alpha-home" };
const GPU_BOX = { peerId: "ci-6b0c1d2e3f405162738495a6b7c8d9e0", label: "gpu-box" };
export const LATE_ARTIFACT = "art-5c0ffee5c0ffee5c0ffee5c0ffee5c0ffee5c0ffee5c0ffee5c0ffee5c0ffee5";

export function peerAsks(): AskSummary[] {
  const worker: Party = ["cutex.4be81f2a9c", "proj-worker"];
  const mirror = (peer: typeof WORKSTATION_LAB, target: Party, syncState: string, extra: Partial<AskSummary["remote"] & object> = {}) => ({ remote: { peerId: peer.peerId, label: peer.label, targetName: target[1], syncState, lastError: null, interruptReason: null, remoteState: null, ...extra } });
  const fromPeer = (peer: typeof WORKSTATION_LAB, name: string, caps = { sandbox: "workspace-write", networkAccess: true, unrestrictedServices: false }) => ({ requester: { kind: "peer" as const, peerId: peer.peerId, cutexSessionId: "cutex.9b2e4f1d77", name, label: peer.label, claimedCaps: caps } });
  // peer-delivery-receipts-v1: the receipt as the issuing daemon (this host) records it.
  const rc = (peer: typeof WORKSTATION_LAB, direction: "inbound" | "outbound", state: string, reason: string | null = null, confirmedAgo: number | null = 60) =>
    RECEIPTS ? { crossHost: { direction, peer: { instanceId: peer.peerId, label: peer.label }, receipt: { state, reason, confirmedAt: confirmedAgo === null ? null : iso(confirmedAgo) } } } : {};
  const rows = [
    ask("ask-px-run", "在 Workstation 上跑 DEMO 回归", worker, "running", { ago: 600, ran: 540, hops: 1, projectId: "desktop", ...mirror(WORKSTATION_LAB, worker, "synced", { remoteState: { execution: "running" } }) }),
    ask("ask-px-held", "在 gpu-box 上重跑 proj-r12 的评估", ["cutex.77aa01bc3d", "trainer"], "queued", { ago: 1900, hops: 1, hold: { reason: "peerUnreachable" }, ...mirror(GPU_BOX, ["cutex.77aa01bc3d", "trainer"], "peer_unreachable", { lastError: "connect to http://100.64.0.97:24270 timed out after 5 s" }) }),
    ask("ask-px-unknown", "核对 Workstation 的 asks 存储", worker, "queued", { ago: 2600, hops: 1, hold: { reason: "peerUnknown", raw: "execution=pausedByDirector" }, ...mirror(WORKSTATION_LAB, worker, "remoteStateUnknown", { lastError: "对端状态：execution=pausedByDirector（本机版本不认识）" }) }),
    ask("ask-px-removed", "整理 Alpha 的照片索引", ["cutex.a1b2c3d4e5", "photo-indexer"], "interrupted", { ago: 9000, hops: 1, closed: "stopped", closedAt: iso(8000), ...mirror(ALPHA, ["cutex.a1b2c3d4e5", "photo-indexer"], "removedByPeer", { interruptReason: "removedByPeer" }) }),
    // Waits for workstation-lab's owner to review it (the destination's snapshot says pendingReview).
    ask("ask-px-review", "在 Workstation 上用完整权限重建 CUDA 镜像", worker, "pendingReview", { ago: 240, hops: 1, ...mirror(WORKSTATION_LAB, worker, "synced", { remoteState: { execution: "pendingReview" } }) }),
    ask("ask-px-late", "统计 Workstation 上一周的 GPU 占用", worker, "interrupted", { ago: 200000, hops: 1, closed: "stopped", closedAt: iso(110000), ...mirror(WORKSTATION_LAB, worker, "outcomeUnknown", { interruptReason: "outcomeUnknown", remoteState: { execution: "answered" } }), lateAnswer: { artifactId: LATE_ARTIFACT, preview: "一周 GPU 平均占用 63%，峰值在周三晚上（训练任务 proj-r12）。", execution: "answered" } }),
    // Incoming: agents on workstation-lab / alpha-home delegating to agents here.
    // An execution a newer cutex sends that this app does not know (owner 2026-12-06): 「状态无法识别（teleporting）」 on the row.
    ask("ask-unknown-exec", "试一下新的执行状态", HELPER, "teleporting" as AskSummary["execution"], { ago: 120 }),
    ask("ask-pin-review", "复现 host-a 上的 ws 断线", HELPER, "pendingReview", { ago: 90, hops: 1, ...fromPeer(WORKSTATION_LAB, "proj-research") }),
    ask("ask-pin-queued", "给 r225 的回滚脚本做一次 dry-run", HELPER, "queued", { ago: 400, hops: 2, queuePosition: 3, hold: { reason: "targetBusy", position: 3 }, ...fromPeer(WORKSTATION_LAB, "proj-director", { sandbox: "read-only", networkAccess: false, unrestrictedServices: false }) }),
    ask("ask-pin-done", "导出 Waveline 的测试截图", MIKA, "answered", { ago: 7000, hops: 1, attempt: ended(6900, 6500), answerId: "ans-pin", answerPreview: "截图在 docs/shots/waveline-20261011/。", closed: "completed", closedAt: iso(6400), resultUndeliverable: true, ...fromPeer(ALPHA, "phone-qa") }),
  ];
  const receipts: Record<string, Partial<AskSummary>> = {
    "ask-px-run": rc(WORKSTATION_LAB, "outbound", "accepted", null, 30),
    "ask-px-held": rc(GPU_BOX, "outbound", "queuedAtSource", "peerUnreachable", null),
    "ask-px-unknown": rc(WORKSTATION_LAB, "outbound", "deliveredToPeer", null, 2500),
    "ask-px-removed": rc(ALPHA, "outbound", "failed", "peerRemoved", 8000),
    "ask-px-review": rc(WORKSTATION_LAB, "outbound", "deliveredToPeer", null, 200),
    "ask-px-late": rc(WORKSTATION_LAB, "outbound", "outcomeUnknown", "outcomeUnknown", 110000),
    "ask-pin-review": rc(WORKSTATION_LAB, "inbound", "deliveredToPeer", null, 90),
    "ask-pin-queued": rc(WORKSTATION_LAB, "inbound", "deliveredToPeer", null, 400),
    "ask-pin-done": rc(ALPHA, "inbound", "accepted", null, 6400),
  };
  if (!RECEIPTS) return rows;
  const routed = [
    // The project here does not let this delegation leave the host (the peer itself is fine).
    ask("ask-px-srcref", "在 Workstation 上清理旧镜像", worker, "queued", { ago: 150, hops: 1, ...mirror(WORKSTATION_LAB, worker, "queued"), ...rc(WORKSTATION_LAB, "outbound", "queuedAtSource", "sourceRoutingRefused", 150) }),
    ask("ask-px-dstref", "在 Workstation 的 lab 项目里改调度", worker, "failed", { ago: 3000, hops: 1, closed: "stopped", closedAt: iso(2950), ...mirror(WORKSTATION_LAB, worker, "recipient_outside_boundary"), ...rc(WORKSTATION_LAB, "outbound", "failed", "destinationRoutingRefused", 2950) }),
    ask("ask-px-vague", "在 gpu-box 上打包数据集", ["cutex.77aa01bc3d", "trainer"], "failed", { ago: 5000, hops: 1, closed: "stopped", closedAt: iso(4990), ...mirror(GPU_BOX, ["cutex.77aa01bc3d", "trainer"], "peer_request_incompatible"), ...rc(GPU_BOX, "outbound", "failed", "peerRefusedUnspecified", 4990) }),
    ask("ask-px-cred", "在 Alpha 上整理相册", ["cutex.a1b2c3d4e5", "photo-indexer"], "queued", { ago: 700, hops: 1, ...mirror(ALPHA, ["cutex.a1b2c3d4e5", "photo-indexer"], "remote_credential_refused"), ...rc(ALPHA, "outbound", "queuedAtSource", "peerCredentialRefused", null) }),
  ];
  return [...rows.map((d) => ({ ...d, ...(receipts[d.askId] ?? {}) })), ...routed];
}
