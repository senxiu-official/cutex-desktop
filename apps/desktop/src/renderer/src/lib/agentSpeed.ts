// The speed tier an agent runs at (owner 2026-12-02): Fast / Ultrafast marks on sidebar rows and the conversation
// header. The tier is the live thread setting when this window has the chat open, else what cutex keeps for the
// session (`runtime.threadSettings.serviceTier`, then `runtimeDefaults.serviceTier`; cutex session-fast-mode). Its name, description and usage multiplier come
// from the model catalog when this window has read it (shared/fastMode speedTiersOf); nothing is assumed here.
import type { SessionResource } from "@cutex-desktop/protocol";
import { currentSpeedTier, speedKindOf, type SpeedKind, type SpeedTier } from "../../../shared/fastMode";
import { agentState, useApp, viewOf } from "../store";

export interface AgentSpeed {
  kind: SpeedKind;
  /** The catalog's entry for it (name, description, multiplier); null until this window has read the catalog. */
  tier: SpeedTier | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** The agent's speed above standard, or null (standard, not set, or a tier the desktop does not know). */
export function agentSpeedOf(serviceTier: unknown, catalogTiers: readonly SpeedTier[] | null | undefined): AgentSpeed | null {
  const tier = currentSpeedTier(serviceTier, catalogTiers);
  const kind = tier?.kind ?? speedKindOf(serviceTier);
  return kind ? { kind, tier } : null;
}

type SpeedSession = Pick<SessionResource, "cutexSessionId" | "runtimeDefaults" | "runtime">;

/** The service tier and model the agent runs with: live settings first, then what cutex reports and keeps. The composer's
 *  speed menu uses this too, so its checked tier always matches the row and header marks. */
export function useAgentServiceTier(hostId: string | null | undefined, session: SpeedSession | null | undefined): { serviceTier: unknown; model: string | null } {
  const id = session?.cutexSessionId;
  const live = useApp((s) => (hostId && id ? viewOf(s, hostId, id)?.timeline.settings : undefined));
  const defaults = session?.runtimeDefaults as { serviceTier?: unknown; model?: unknown } | null | undefined;
  const reported = (session?.runtime?.threadSettings as { serviceTier?: unknown } | null | undefined)?.serviceTier;
  const serviceTier = live?.serviceTier !== undefined ? live.serviceTier : reported !== undefined && reported !== null ? reported : defaults?.serviceTier;
  return { serviceTier, model: text(live?.model) ?? text(defaults?.model) };
}

export function useAgentSpeed(hostId: string | null | undefined, session: SpeedSession | null | undefined): AgentSpeed | null {
  const id = session?.cutexSessionId;
  const { serviceTier, model } = useAgentServiceTier(hostId, session);
  const tiers = useApp((s) => (hostId && id && model ? agentState(s.models, hostId, id)?.find((m) => m.model === model || m.id === model)?.speedTiers : undefined));
  return agentSpeedOf(serviceTier, tiers);
}
