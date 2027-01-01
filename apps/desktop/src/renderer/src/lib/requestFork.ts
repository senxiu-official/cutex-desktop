import { agentHost, useApp } from "../store";
import type { ItemId } from "../modules/types";
import { agentPageKey, FORK_SUB_PREFIX, setAgentPageSub, setAgentPageTab } from "./agentPageState";

/** A menu on a different agent must not fork the currently selected conversation. */
export async function requestFork(sessionId: string, afterTurnId: string | null, hostId: string): Promise<void> {
  const { services } = await import("../modules/app");
  const state = useApp.getState();
  const follow = agentHost(state) === hostId && state.selectedId === sessionId;
  const opened = services.side.open("conversation.agentView" as ItemId, {}, {
    binding: follow ? { kind: "follow", hostId } : { kind: "agent", hostId, sessionId }, target: "page", reveal: true, focus: true,
  });
  if (opened.status !== "opened") throw new Error(opened.status);
  const key = agentPageKey(hostId, sessionId);
  setAgentPageTab(key, "progress");
  setAgentPageSub(key, FORK_SUB_PREFIX + (afterTurnId ?? ""));
}
