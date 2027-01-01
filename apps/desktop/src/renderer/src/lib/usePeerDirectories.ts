import { useMemo } from "react";
import { usePeerCatalogue } from "./peerDirectory";
import type { PeerDirectory } from "./peerMentions";

/** The composer's search uses the same receiving scope as queue and history faces. */
export function usePeerDirectories(hostId: string, on: boolean, connectedHere: (instanceId: string) => boolean): readonly PeerDirectory[] {
  const catalogue = usePeerCatalogue(hostId, on);
  return useMemo(() => catalogue.map(directory => ({ ...directory, connectedHere: connectedHere(directory.peerId) })), [catalogue, connectedHere]);
}
