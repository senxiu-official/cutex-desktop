import { useMemo } from "react";
import { OWNER_PIN_ANSWERS_FEATURE, OWNER_PINS_FEATURE } from "../../../../../shared/ownerPins";
import { LOCAL_HOST_ID } from "../../../../../shared/hosts";
import { agentHost, featuresOf, useApp, type AgentAddress } from "../../../store";
import type { SideTabProps } from "../../slots";
import type { ListState } from "../model";
import { openCounts, pinRows } from "./model";
import { usePins } from "./store";

/** All connected hosts by default. A session ID is unique only within one host. */
export function useCounts(agent?: AgentAddress | null) {
  const byHost = usePins((s) => s.byHost);
  return useMemo(() => openCounts(pinRows(byHost, agent)), [byHost, agent]);
}

/** The Shelf tab and the list must follow the same selection, including a popover opened for another agent. */
export function useMemoPins({ hostId, instance: { state } }: SideTabProps<ListState>) {
  const selected = useApp((s) => agentHost(s) === hostId ? s.selectedId : null);
  const other = state.agentOnly && state.agentId && state.agentId !== selected ? state.agentId : null;
  const sessionId = state.agentOnly ? (other ?? selected) : null;
  // A saved agent with an unresolved host matches nothing, never the global board.
  const agent = useMemo(() => sessionId ? { hostId: hostId ?? "", sessionId } : null, [hostId, sessionId]);
  const { action } = useCounts(agent);
  return { selected, other, agent, action };
}

/** Some host in the list runs a cutex with `owner-pins` (the 备忘 card then shows its 要处理 tab). */
export function usePinsAvailable(): boolean {
  return useApp((s) => (s.hosts?.hosts ?? [{ id: LOCAL_HOST_ID }]).some((h) => featuresOf(s, h.id).has(OWNER_PINS_FEATURE)));
}

/** The pin's host answers decision pins (r336 owner-pin-answers); without it 完成 / 不用了 stay as they are. */
export function useAnswersSupported(hostId: string): boolean {
  return useApp((s) => featuresOf(s, hostId).has(OWNER_PIN_ANSWERS_FEATURE));
}
