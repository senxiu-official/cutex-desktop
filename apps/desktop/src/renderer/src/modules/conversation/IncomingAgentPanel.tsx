// Progress offers one link. Decisions and the individual messages stay on the Revert sub-page.
import { Icon } from "@cutex-desktop/ui-icons";
import { CountBadge, Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { openIncoming } from "../../lib/incomingReview";
import { holdText } from "../../lib/incomingModel";
import { sidebarOf, useApp } from "../../store";
import type { IncomingAgentData } from "./incomingStatus";
import { showRevert } from "./revertNavigation";

export function IncomingAgentMeta({ data }: { sessionId: string; data: IncomingAgentData }) {
  const { t } = useI18n();
  const n = data.page.pendingCount;
  return n > 0 ? <CountBadge count={n} aria-label={t("conversation.incoming.pending", { n })} /> : null;
}

export function IncomingAgentBody({ sessionId, data }: { sessionId: string; data: IncomingAgentData }) {
  const { t } = useI18n();
  const { hostId, page, senders } = data;
  const people = useApp(s => page.hold.mode === "sender" ? sidebarOf(s, hostId)?.active : undefined);
  return (
    <button type="button" className="press flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-2 text-left text-ui hover:bg-hover"
      onClick={e => {
        if (e.currentTarget.closest("[data-agent-view]")) showRevert(hostId, sessionId);
        else void openIncoming(hostId, sessionId).catch(err => useApp.getState().notify(String(err), "error", { hostId, sessionId }));
      }} data-agent-incoming-open="">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {page.review ? t("conversation.incoming.open") : t("conversation.incoming.menuInfo")}
        {page.hold.mode !== "off" && <Tag fit>{t("conversation.incoming.hold")} · {holdText(page, people ?? [], senders)}</Tag>}
      </span>
      <Icon name="collapsed" className="text-subtle" />
    </button>
  );
}
