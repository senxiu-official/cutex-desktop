import { agentPageKey, setAgentPageSub, setAgentPageTab } from "../../lib/agentPageState";

// The former inbox status keeps its ID so saved placements still resolve.
export const REVERT_SUB = "conversation.incomingStatus";

export function showRevert(host: string, session: string) {
  const key = agentPageKey(host, session);
  setAgentPageTab(key, "progress");
  setAgentPageSub(key, REVERT_SUB);
}
