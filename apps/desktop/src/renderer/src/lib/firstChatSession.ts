import { create } from "zustand";
import { onHostReset } from "./hostSwitch";

// A confirmed session, never a sidebar name. No account data is persisted.
export interface FirstChatSession {
  id: string;
  profile: string;
  model: string;
  scratch: boolean;
  claude: boolean;
  permissionFallback: boolean;
}

export const useFirstChatSessions = create<Record<string, FirstChatSession>>(() => ({}));
onHostReset(host => useFirstChatSessions.setState(({ [host]: _, ...rest }) => rest, true));
