// cutex `agent-wake-chain-limit-v1` (r332, owner 2026-12-11): two local agents waking each other with no owner
// action in between; once the chain reaches `/v2/settings` agentBus.wakeChainLimit the next wake is delivered as a
// note (留言). An owner action on either agent starts the chain over. 1-20, null = no limit (agents may wake each
// other indefinitely), default 5; only the owner can change it. Pure, so it is unit-tested.
import type { GlobalSettings } from "../../../shared/ipc";

export const WAKE_CHAIN_LIMIT_FEATURE = "agent-wake-chain-limit-v1";
export const DEFAULT_WAKE_CHAIN_LIMIT = 5;
export const WAKE_CHAIN_LIMIT_RANGE: readonly [number, number] = [1, 20];

/** The limit; null = no limit; undefined = unknown (older cutex / not loaded). */
export function readWakeChainLimit(settings: Pick<GlobalSettings, "agentBus"> | null | undefined): number | null | undefined {
  const agentBus = settings?.agentBus;
  if (!agentBus || !("wakeChainLimit" in agentBus)) return undefined;
  const v = agentBus.wakeChainLimit;
  if (v === null) return null;
  return typeof v === "number" && Number.isInteger(v) ? v : undefined;
}

/** The default cutex reports (agentBusDefault), else 5. */
export function wakeChainLimitDefault(settings: Pick<GlobalSettings, "agentBusDefault"> | null | undefined): number | null {
  const d = settings?.agentBusDefault;
  return d && "wakeChainLimit" in d && (d.wakeChainLimit === null || typeof d.wakeChainLimit === "number") ? d.wakeChainLimit! : DEFAULT_WAKE_CHAIN_LIMIT;
}
