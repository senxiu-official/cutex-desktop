import { PEER_ID, type PeerOpenLimit, type PeerRateLimit } from "../../../shared/peers";
import { asCrossHost } from "../../../shared/crossHost";
import { toolResult } from "@cutex-desktop/cutex-client/toolRows";
import type { AskSummary } from "../../../shared/ipcDelegations";
import type { RawItem } from "./timeline";

export interface PeerLimitNotice {
  wake: boolean;
  receiver: string | null;
  host: string | null;
  usage: PeerRateLimit | PeerOpenLimit;
}

const object = (x: unknown) => x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : null;
const id = (x: unknown) => typeof x === "string" && PEER_ID.test(x) ? x : null;
const validCount = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;

export function validUsage(x: unknown, kind: PeerRateLimit["kind"], peer: string, sender: string): x is PeerRateLimit {
  const row = object(x);
  return !!row && row.kind === kind && row.scope === "peerSender" && row.peerId === peer
    && typeof sender === "string" && !!sender.trim() && sender.length <= 128 && row.senderSessionId === sender
    && validCount(row.count) && validCount(row.limit) && row.limit > 0;
}

function readUsage(raw: unknown, wake: boolean, delegation: boolean) {
  const usage = object(raw);
  if (!usage || !id(usage.peerId)) return null;
  if (delegation && usage.kind === "maxOpenAsks" && usage.scope === "peer"
    && validCount(usage.limit) && usage.limit > 0 && validCount(usage.count) && usage.count >= usage.limit) {
    return { kind: "maxOpenAsks", scope: "peer", peerId: String(usage.peerId), limit: usage.limit, count: usage.count } satisfies PeerOpenLimit;
  }
  if (typeof usage.senderSessionId !== "string"
    || !validUsage(usage, wake ? "tellWakesPerHour" : "asksPerHour", String(usage.peerId), usage.senderSessionId)) return null;
  // A downgraded wake can be confirmed without knowing when its allowance resets.
  if (wake && usage.resetAt == null) return usage;
  if (typeof usage.resetAt !== "string" || !Number.isFinite(Date.parse(usage.resetAt))) return null;
  return usage;
}

export function peerBacklogKey(code: unknown) {
  if (code === "peer_sender_capacity") return "peers.limits.senderCapacity" as const;
  if (code === "local_outbound_backlog") return "peers.limits.outbound" as const;
  if (code === "peer_cancellation_backlog") return "peers.limits.cancellations" as const;
  return null;
}

/** A queued delegation can be refused after the tool has already returned successfully. */
export function delegationLimitNotice(d: Pick<AskSummary, "remote" | "crossHost">): PeerLimitNotice | null {
  if (d.remote?.lastError !== "peer_rate_limited") return null;
  const usage = readUsage(d.remote.rateLimit, false, true);
  const receipt = asCrossHost(d.crossHost);
  if (!usage || receipt?.direction !== "outbound") return null;
  const receiver = id(receipt.peer.instanceId);
  return { wake: false, host: receipt.peer.label, receiver: receiver === d.remote.peerId ? receiver : null, usage };
}

/** The outer peer identifies the destination. Only the quota's peer identifies the sender there. */
export function peerLimitNotice(item: RawItem, text?: string | null): PeerLimitNotice | null {
  if (item.server !== "cutex" || (item.tool !== "agent_tell" && item.tool !== "agent_delegate")) return null;
  let result = toolResult(item);
  if (!result && text && text.length <= 64_000 && text.includes("{")) {
    try { result = object(JSON.parse(text.slice(text.indexOf("{")))); } catch { return null; }
  }
  if (!result) return null;
  const error = object(result.error) ?? result;
  const details = object(error.details) ?? error;
  const wake = item.tool === "agent_tell" && result.deliveryKind === "note" && result.wakeDowngraded === true
    && (result.wakeDowngradedReason ?? result.reason) === "rate_limited";
  if (!wake && (error.code ?? result.code) !== "peer_rate_limited") return null;
  const usage = readUsage(wake ? result.wakeRateLimit : details.rateLimit ?? result.rateLimit, wake, item.tool === "agent_delegate");
  if (!usage) return null;
  const receipt = asCrossHost(result.crossHost ?? details.crossHost);
  const instance = receipt?.direction === "outbound" ? receipt.peer.instanceId : null;
  const peer = id(result.peerId ?? error.peerId);
  const host = result.host ?? error.host;
  return { wake, usage, host: typeof host === "string" && host.trim() ? host : null,
    receiver: peer && instance && peer !== instance ? null : peer ?? instance };
}
