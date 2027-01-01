import type { ReactNode } from "react";
import { Avatar } from "../../components/Avatar";
import { BubbleHead } from "../../components/BubbleHead";
import { DelegationTag } from "../../components/DelegationParts";
import { openDelegationDetail } from "../../lib/delegationOpen";
import { MESSAGE_BUBBLE_WIDTH } from "../../lib/bubbleStyle";
import { useConvHost } from "../../lib/conversationScope";
import type { ExternalMessage } from "../../lib/timeline";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { parseReplay } from "../../lib/incomingModel";

type Props = {
  host: string;
  name: string;
  senderId?: string;
  origin: string;
  title?: string;
  content: string;
  askId?: string;
  note?: { title: string; author: string; text: string } | null;
  time?: string;
  compact?: boolean;
  /** A label before the origin in the head line (the side panel's kind Tag). */
  tag?: ReactNode;
  /** The item's actions, right-aligned under the bubble's own right edge (docs/ui item-with-actions rules 1–3). */
  actions?: ReactNode;
};

/** Shared by the side panel and the received row. Keep untrusted content out of the sender and note labels. */
export function IncomingBubble({ host, name, senderId, origin, title, content, askId, note, time, compact, tag, actions }: Props) {
  const bubble = <div className={`selectable message-body ${compact ? "w-fit max-w-full" : MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-border bg-peer px-4 py-2 text-[length:var(--chat-font-size,14px)] font-chat-context [font-family:var(--font-chat,var(--font-sans))]`}>
    {(title || askId) && <div className="mb-1 flex flex-wrap items-center gap-1 font-medium">
      {askId && <DelegationTag askId={askId} onJump={() => openDelegationDetail(host, askId, { title })} />}
      {title && title !== content && <span className="break-words">{title}</span>}
    </div>}
    <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</div>
  </div>;
  return <div className={`flex min-w-0 flex-col items-start gap-1 ${compact ? "" : "mt-3"}`} data-incoming-bubble="">
    <BubbleHead avatar={<Avatar name={name} seed={senderId} size={16} />} name={<span title={name} className="truncate">{name}</span>}
      labels={[tag, <span>{origin}</span>, time && <span className="tabular-nums">{time}</span>]} />
    {actions ? <div className="grid max-w-full min-w-0 gap-1" data-incoming-bubble-group="">
      <div className="min-w-0 justify-self-start">{bubble}</div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 justify-self-end" data-incoming-actions="">{actions}</div>
    </div> : bubble}
    {note && <div data-incoming-note="" className={`selectable ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-border bg-bubble px-4 py-2`}>
      <div className="mb-1 text-xs font-medium text-muted">{note.title} · {note.author}</div>
      <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{note.text}</div>
    </div>}
  </div>;
}

export function IncomingReplayRow({ message }: { message: ExternalMessage }) {
  const host = useConvHost();
  const row = parseReplay(message);
  return row ? <IncomingBubble host={host} {...row} /> : <TimelineRowFallback />;
}
