// Pure selection shared by rows, grouping and the live activity line. Never consult a second registry.
import { CODEX_FEATURES, lacks, type AgentFeatures } from "./agentFeatures";
import type { RawItem } from "./timeline";
import type { AppSlotEntry } from "../modules/slots";

export function toolRendererFor(item: RawItem, entries: readonly AppSlotEntry<"timeline.tool">[], agent: AgentFeatures = CODEX_FEATURES): AppSlotEntry<"timeline.tool"> | undefined {
  // The host already sorted entries; the first available matching renderer wins for all three uses.
  return entries.find((entry) => entry.mode === "show" && (!entry.item.agentFeature || !lacks(agent, entry.item.agentFeature)) && entry.item.match(item));
}

/**
 * Every available renderer that matches, in order. A row that passes on an item (a safety line without a block
 * record, an approval line without an approval) leaves it to the next one, and the plain row only after the last:
 * a failed claude.Read with no safety block is still the 读取 row, marked failed (gallery review 2026-12-05).
 */
export function toolRenderersFor(item: RawItem, entries: readonly AppSlotEntry<"timeline.tool">[], agent: AgentFeatures = CODEX_FEATURES): AppSlotEntry<"timeline.tool">[] {
  return entries.filter((entry) => entry.mode === "show" && (!entry.item.agentFeature || !lacks(agent, entry.item.agentFeature)) && entry.item.match(item));
}
