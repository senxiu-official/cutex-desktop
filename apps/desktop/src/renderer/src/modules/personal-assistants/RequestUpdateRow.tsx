// A Director's answer to a personal assistant's request, in the assistant's conversation (cutex r306
// `cutex.personal-assistant-request-update.v1`; owner 2026-11-30 preview v3): a compact status line like the 留言 rows
// — #request vN · what happened · state · note — the full note opening under it at the owner bubble's width.
import { useState } from "react";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import type { ExternalMessage } from "../../lib/timeline";
import { paRequestUpdate, type PaRequestUpdate } from "../../lib/paRequestNotice";
import { MESSAGE_BUBBLE_WIDTH } from "../../lib/bubbleStyle";
import { contextMenu } from "../../lib/contextMenu";
import { copyText } from "../../lib/menus";
import { taskTag } from "../../lib/tasks";
import { Tag } from "../../components/Tag";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { REQUEST_STATE_TAG, updateKindKey } from "./requestNoticeModel";
import { PaAgentMention } from "./PaMentions";
import { useConvHost } from "../../lib/conversationScope";
import { systemSender } from "../../lib/systemSenders";

export function RequestUpdateView({ update }: { update: PaRequestUpdate }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const [open, setOpen] = useState(false);
  const state = REQUEST_STATE_TAG[update.state];
  const note = update.detail.trim();
  const menu = contextMenu(() => [{ label: t("personal-assistants.notice.copyId"), onSelect: () => copyText(update.requestId) }]);
  return (
    <div className="my-2 min-w-0 max-w-full" data-pa-request-update={update.requestId} onContextMenu={menu}>
      <button
        type="button"
        disabled={!note}
        onClick={() => setOpen(!open)}
        className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md py-0.5 text-left text-xs text-muted enabled:hover:text-foreground"
      >
        {/* The request's own icon, not a direction arrow (Director 2026-12-05). */}
        <ICONS.request size={13} className="shrink-0 text-subtle" data-event-icon="request" />
        {/* The sender with its avatar (docs/ui/identity.md C2); a cutex system sender or a missing session stays its name. */}
        {update.senderName && <span className="min-w-0 max-w-[12em] shrink-0 truncate text-foreground" >{update.senderId && !systemSender(update.senderId) ? <PaAgentMention hostId={hostId} sessionId={update.senderId} name={update.senderName} /> : <span className="font-medium">{update.senderName}</span>}</span>}
        <span className="shrink-0" title={update.title ? `${update.title}\n${update.requestId}` : update.requestId}>
          {t("personal-assistants.notice.request")} <span className="font-medium text-accent tabular-nums">{taskTag(update.requestId).label}</span> v{update.revision}
        </span>
        <span className="shrink-0 text-foreground" data-update-kind={update.kind} title={update.directorAuthored ? undefined : t("personal-assistants.notice.update.system")}>
          {t(updateKindKey(update.kind, update.stopOutcome))}
        </span>
        {state && <Tag tone={state[1]} data-update-state={update.state}>{t(state[0])}</Tag>}
        {note && !open && <span className="min-w-0 flex-1 truncate text-subtle">{note.replace(/\s+/g, " ")}</span>}
        {note && (open ? <Icon name="expand" className="ml-auto shrink-0" /> : <Icon name="collapsed" className="ml-auto shrink-0" />)}
      </button>
      {open && note && (
        <div className={`selectable message-body font-chat-context mt-1 ml-6 ${MESSAGE_BUBBLE_WIDTH} rounded-2xl bg-peer px-4 py-2 text-sm whitespace-pre-wrap`}>
          {note}
          {update.detailTruncated && <div className="mt-1 text-caption text-subtle">{t("personal-assistants.notice.truncated")}</div>}
        </div>
      )}
    </div>
  );
}

/** timeline.received for `cutex.personal-assistant-request-update.v1`: anything unreadable stays the plain received row. */
export function RequestUpdateRow({ message }: { message: ExternalMessage; sessionId: string; readOnly: boolean }) {
  const update = paRequestUpdate(message);
  return update ? <RequestUpdateView update={update} /> : <TimelineRowFallback />;
}
