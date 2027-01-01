// A personal assistant's chat in time (owner 2026-12-09; lib/chatTimes): the centred time label after a pause, the
// turn's time and working time on hover, and the 「正在处理…」 line by the assistant's avatar while it works.
import { useI18n } from "../i18n";
import { chatDuration, chatExactAt, chatLabelAt, useChatHovered, useChatTimeOptions } from "../lib/chatTimes";
import type { TurnView } from "../lib/timeline";
import { BusyDots } from "./BusyDots";
import { SenderAvatar } from "./SystemAvatar";

/** A centred small grey time where more than five minutes passed since the previous message. */
export function ChatTimeLabel({ at }: { at: number }) {
  const options = useChatTimeOptions();
  return (
    <div className="my-3 flex justify-center" data-chat-time="">
      <span className="rounded-full px-2 py-0.5 text-caption tabular-nums text-subtle" title={chatExactAt(at, options)}>{chatLabelAt(at, options)}</span>
    </div>
  );
}

/**
 * The turn's end time and working time (「05:23 · 用时 23 秒」), shown while the pointer or keyboard focus is on any row
 * of the turn. It sits in the reply's action row, which is always laid out: showing it moves nothing.
 */
export function TurnMeta({ turn }: { turn: TurnView }) {
  const { t } = useI18n();
  const options = useChatTimeOptions();
  const shown = useChatHovered(turn.id);
  if (turn.startedAt === null) return null;
  const end = turn.completedAt ?? turn.startedAt;
  const text = t("chatTime.meta", { time: chatLabelAt(end, options), duration: chatDuration(end - turn.startedAt, t) });
  const title = turn.completedAt ? `${chatExactAt(turn.startedAt, options)} → ${chatExactAt(turn.completedAt, options)}` : chatExactAt(turn.startedAt, options);
  return (
    <span data-turn-meta="" data-shown={shown ? "" : undefined} title={title}
      className={`shrink-0 text-caption tabular-nums text-subtle transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-100 group-focus-within:opacity-100 ${shown ? "opacity-100" : "opacity-0"}`}>
      {text}
    </span>
  );
}

/** While the assistant works: its avatar, the typing dots and 「正在处理…」 (or what it waits for), like a chat app. */
export function ChatTyping({ sessionId, name, text, warn = false }: { sessionId: string; name: string; text?: string | null; warn?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="mt-2 flex h-5 min-w-0 items-center gap-1.5 text-caption text-subtle" data-testid="turn-working" data-chat-typing="">
      <SenderAvatar id={sessionId} name={name} size={16} agent />
      <span className="flex h-5 items-center rounded-full border border-border bg-surface px-2"><BusyDots /></span>
      <span className={`min-w-0 truncate ${warn ? "text-warn" : ""}`}>{text ?? t("chatTime.typing")}</span>
    </div>
  );
}
