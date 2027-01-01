import { useSyncExternalStore } from "react";
import { ATTENTION_TURN_ORIGIN_FEATURE } from "../../../shared/attention";
import { featuresOf, useApp } from "../store";
import { ownerRunningOn, subscribeHostAttention } from "./hostAttention";
import { useUiPrefs } from "./prefs";

/** Whether the host reports who started a turn (attention-turn-origin-v1). Without it every unread turn is "someone else's". */
export function useTurnOriginOn(host: string): boolean {
  return useApp((s) => featuresOf(s, host).has(ATTENTION_TURN_ORIGIN_FEATURE));
}

/** 方案一 (owner 2026-12-21): the avatar ring spins only for a running turn the owner started, while the sidebar setting is on. */
export function useOwnerRunRing(host: string, agentId: string): boolean {
  const { ownerRunRing } = useUiPrefs();
  const originOn = useTurnOriginOn(host);
  return useSyncExternalStore(subscribeHostAttention, () => originOn && ownerRunRing && ownerRunningOn(host, agentId));
}
