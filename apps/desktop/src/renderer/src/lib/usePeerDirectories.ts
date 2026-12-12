// The focus host's peer directories for the @ list (lib/peerMentions: what they offer).
import { useEffect, useState } from "react";
import { hostApi } from "./hostLists";
import type { PeerDirectory } from "./peerMentions";

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; dirs: PeerDirectory[] }>();

/** The usable peers of `hostId` (enabled, not removed) with their directories; read at most once a minute per host. */
async function readDirectories(hostId: string, connectedHere: (instanceId: string) => boolean): Promise<PeerDirectory[]> {
  const api = hostApi(hostId);
  const list = await api.peers();
  const peers = (list?.peers ?? []).filter(p => typeof p.id === "string" && typeof p.label === "string" && p.label.trim() && p.enabled !== false && p.state !== "disabled" && p.state !== "removedByPeer");
  const dirs = await Promise.all(peers.map(async (peer): Promise<PeerDirectory | null> => {
    try {
      const directory = await api.peerAgents(peer.id);
      return { peerId: peer.id, label: peer.label, connectedHere: connectedHere(peer.id), agents: Array.isArray(directory?.agents) ? directory.agents : [] };
    } catch {
      return null;
    }
  }));
  return dirs.filter((d): d is PeerDirectory => d !== null);
}

/**
 * The focus host's peer directories while the @ list is open (`on`). `connectedHere(instanceId)`: this desktop is
 * connected to that host. Empty until read, on a host without peers, and when the read fails.
 */
export function usePeerDirectories(hostId: string, on: boolean, connectedHere: (instanceId: string) => boolean): readonly PeerDirectory[] {
  const [dirs, setDirs] = useState<readonly PeerDirectory[]>(() => cache.get(hostId)?.dirs ?? []);
  useEffect(() => {
    if (!on) return;
    const hit = cache.get(hostId);
    if (hit) setDirs(hit.dirs.map(d => ({ ...d, connectedHere: connectedHere(d.peerId) })));
    if (hit && Date.now() - hit.at < TTL_MS) return;
    let live = true;
    // A bridge without peers (older hosts, tests) leaves the list empty.
    Promise.resolve().then(() => readDirectories(hostId, connectedHere)).then(
      (next) => {
        cache.set(hostId, { at: Date.now(), dirs: next });
        if (live) setDirs(next);
      },
      () => {},
    );
    return () => { live = false; };
    // connectedHere is read at the time of the read; a reconnect shows on the next open of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId, on]);
  return dirs;
}
