// Revert stays reachable under Progress even when there are no pending messages.
import { Icon } from "@cutex-desktop/ui-icons";
import type { IncomingPage, IncomingSender } from "../../../../shared/incomingReview";
import { translate } from "../../i18n";
import { useAgentHost } from "../../lib/delegationsView";
import { useIncoming } from "../../lib/incomingReview";
import type { StatusLine } from "../slots";

/** How many of the newest waiting letters the section lists. */
export const INCOMING_AGENT_ROWS = 3;
const WAITING = new Set(["pending", "possiblyRead"]);

export interface IncomingAgentData { hostId: string; page: IncomingPage; senders?: IncomingSender[] }

export function useIncomingAgentStatus(sessionId: string): { data: IncomingAgentData; line: StatusLine } | null {
  const hostId = useAgentHost();
  const { enabled, page, senders } = useIncoming(hostId, sessionId);
  if (!enabled || !page) return null;
  const recent = page.items.filter((i) => WAITING.has(i.status)).slice(0, INCOMING_AGENT_ROWS);
  return {
    data: { hostId, page, senders },
    line: { icon: <Icon name="incomingReview" size="sm" className={page.pendingCount ? "shrink-0 text-warn-text" : "shrink-0"} />, text: translate("conversation.incoming.title") + (page.pendingCount ? " · " + translate("conversation.incoming.pending", { n: page.pendingCount }) : ""), title: recent.map((i) => i.summary).join("\n") },
  };
}
