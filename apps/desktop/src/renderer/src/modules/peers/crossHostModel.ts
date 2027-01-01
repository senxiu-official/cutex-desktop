// 协作 › 跨主机 (owner 2026-12-16, multi-host study v2 + Astra review): the target host's cross-host links in two lists.
// - 我的主机: the other hosts this desktop is connected to with full control, each with the target's record of it
//   (null: not paired yet). The same-owner pairing action sits in their row (components/OwnerPairAction, c38bd0).
// - 其他主机: the target's other peer records (a host this desktop does not manage, or not connected now).
// Matched by instance id (a peer id is the other host's Management instance id), never by name. Pure.
import type { PeerView } from "../../../../shared/peers";

export interface ConnectedHost {
  hostId: string;
  label: string;
  /** Its Management instance id (null: not known yet). */
  instanceId: string | null;
  /** This desktop has full control there (owner access). */
  owner: boolean;
}

export interface MyHostRow {
  hostId: string;
  label: string;
  instanceId: string | null;
  /** The target host's record of it (null: not paired). */
  peer: PeerView | null;
}

export interface CrossHostGroups {
  mine: MyHostRow[];
  others: PeerView[];
}

/** How many rows a list shows on the page; the rest are on the 跨主机 sub-page (「全部 N」). */
export const CROSS_HOST_FIRST = 5;

/**
 * Split the target's peers. `hosts` are this desktop's connected hosts (the target among them is skipped); a host
 * without owner access is not 「我的」: its record, if any, is listed under 其他主机.
 */
export function crossHostGroups(targetHostId: string, targetInstanceId: string | null, hosts: readonly ConnectedHost[], peers: readonly PeerView[]): CrossHostGroups {
  const byId = new Map(peers.map((p) => [p.id, p] as const));
  const mine: MyHostRow[] = [];
  const claimed = new Set<string>();
  for (const h of hosts) {
    if (h.hostId === targetHostId || !h.owner) continue;
    // The same cutex reached through two connections (or the target itself under another entry) is not another host.
    if (h.instanceId && (h.instanceId === targetInstanceId || claimed.has(h.instanceId))) continue;
    const peer = h.instanceId ? byId.get(h.instanceId) ?? null : null;
    if (h.instanceId) claimed.add(h.instanceId);
    mine.push({ hostId: h.hostId, label: h.label, instanceId: h.instanceId, peer });
  }
  const others = peers.filter((p) => !claimed.has(p.id));
  return { mine, others };
}
