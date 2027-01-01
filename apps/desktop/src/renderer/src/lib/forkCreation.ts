import { create } from "zustand";
import { RequestIdentity } from "@cutex-desktop/cutex-client/worktrees";
import { agentPageKey } from "./agentPageState";
import { onHostReset } from "./hostSwitch";

interface Creation {
  hostId: string;
  pending: boolean;
  since: number;
  identity: RequestIdentity;
}

// The progress tab unmounts on navigation. A source still has one creation in flight on this connection.
const useCreations = create<ReadonlyMap<string, Creation>>(() => new Map());

onHostReset(hostId => {
  const next = new Map(useCreations.getState());
  for (const [key, value] of next) if (value.hostId === hostId) next.delete(key);
  useCreations.setState(next, true);
});

export function useForkStartedAt(hostId: string, sessionId: string) {
  const attempt = useCreations(s => s.get(agentPageKey(hostId, sessionId)));
  return attempt?.pending ? attempt.since : undefined;
}

/** Acquire synchronously, including two submits before React re-renders. Only this attempt can release its slot. */
export function beginForkCreation(hostId: string, sessionId: string) {
  const key = agentPageKey(hostId, sessionId);
  const previous = useCreations.getState().get(key);
  if (previous?.pending) return null;
  const identity = previous?.identity ?? new RequestIdentity(() => crypto.randomUUID());
  const attempt = { hostId, identity, pending: true, since: Date.now() };
  useCreations.setState(new Map(useCreations.getState()).set(key, attempt), true);
  const current = () => useCreations.getState().get(key) === attempt;
  return {
    identity,
    current,
    finish(retryable: boolean) {
      if (!current()) return;
      const next = new Map(useCreations.getState());
      // RequestIdentity reuses the ID only for an identical worktree payload after an uncertain outcome.
      if (retryable && identity.peek()) next.set(key, { ...attempt, pending: false });
      else next.delete(key);
      useCreations.setState(next, true);
    },
  };
}
