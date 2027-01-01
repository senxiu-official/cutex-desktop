// `timeline.codeBlockAction` items for one conversation (docs/desktop-modules.md §22): shown, not lacking
// the agent's features, and offered by the conversation's host (module ∪ item capabilities, like the
// gutter items, lib/gutterItems.ts). `match` (lib/codeBlockScope.ts) then picks the blocks.
import { useMemo } from "react";
import type { HostPlatform } from "../../../shared/hosts";
import { useSlot } from "../modules/react";
import { useApp } from "../store";
import { lacks, type AgentFeatures } from "./agentFeatures";
import { useHostEntryGate } from "./hostGatingView";

import type { CodeBlockScopeValue } from "./codeBlockScope";

/** A host's OS as the host list knows it (null: unknown / never connected). */
export function useHostPlatform(hostId: string): HostPlatform | null {
  return useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.platform ?? null);
}

/** One subscription set per conversation. Only the language match varies between fences. */
export function useCodeBlockScope(sessionId: string, hostId: string, agent: AgentFeatures): CodeBlockScopeValue {
  const entries = useSlot("timeline.codeBlockAction");
  const platform = useHostPlatform(hostId);
  const onHost = useHostEntryGate(hostId);
  const items = useMemo(() => entries.filter((e) => e.mode === "show" && !(e.item.agentFeature && lacks(agent, e.item.agentFeature)) && onHost(e)), [entries, agent, onHost]);
  return useMemo(() => ({ sessionId, hostId, platform, items }), [sessionId, hostId, platform, items]);
}
