// New usage on a host (an agent's turn ended): the store says so here, lib/spend refreshes its shared reports. Kept
// apart so the store does not import lib/spend (which reads the store). Non-component file, no dependencies.
const listeners = new Set<(hostId: string) => void>();

/** Called once per finished turn of an agent of `hostId`. */
export function agentUsageChanged(hostId: string): void {
  listeners.forEach((l) => l(hostId));
}

export function onAgentUsageChanged(listener: (hostId: string) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
