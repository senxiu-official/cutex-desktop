// A personal assistant's chat in time (owner 2026-12-09, delegation dbaf44): no per-turn 「已工作 23s …… 04:59」 header;
// a centred time label where more than five minutes passed (@cutex-desktop/cutex-client/chatTime, shared with
// Waveline), the time and working time of a turn on hover (components/ChatTime TurnMeta), each message's exact time in a
// tooltip. This file: the turns' times for the rows inside the chat, which turn the pointer / keyboard focus is on, and
// the wording helpers.
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { chatDurationParts, chatTimeExact, chatTimeLabel, type ChatTimeOptions } from "@cutex-desktop/cutex-client/chatTime";
import { MarkdownTurn } from "./markdownTurn";
import { useI18n, type MessageKey } from "../i18n";
import type { TurnView } from "./timeline";

/** The chat's turns by id (TimelineBody provides it in a personal assistant's chat only; null elsewhere). */
export const ChatTurns = createContext<ReadonlyMap<string, TurnView> | null>(null);

/** The turn of the row this is rendered in, when inside a personal assistant's chat. */
export function useChatTurn(): TurnView | null {
  const turns = useContext(ChatTurns);
  const turnId = useContext(MarkdownTurn);
  return turns && turnId ? turns.get(turnId) ?? null : null;
}

/** The owner's locale and the runtime's time zone, with the words the labels need. */
export function useChatTimeOptions(): ChatTimeOptions {
  const { t, locale } = useI18n();
  const yesterday = t("chatTime.yesterday");
  return useMemo(() => ({ locale, yesterday }), [locale, yesterday]);
}

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** 「23 秒」 / 「1 分 30 秒」 / 「2 小时 5 分」. */
export function chatDuration(seconds: number, t: T): string {
  const { h, m, s } = chatDurationParts(seconds);
  return h ? t("chatTime.duration.hm", { h, m }) : m ? t("chatTime.duration.ms", { m, s }) : t("chatTime.duration.s", { s });
}

/** A unix-seconds time as the chat labels it, relative to now. */
export const chatLabelAt = (unixSeconds: number, options: ChatTimeOptions, now = Date.now()): string => chatTimeLabel(unixSeconds * 1000, now, options);
/** A unix-seconds time for a tooltip. */
export const chatExactAt = (unixSeconds: number, options: ChatTimeOptions): string => chatTimeExact(unixSeconds * 1000, options);

// Which turn the pointer or keyboard focus is on. One value for the window: only one chat row is under the pointer.
// Leaving a row clears it a moment later, so moving between two rows of the same turn (across the gap between them)
// does not flash the meta line off and on.
let hovered: string | null = null;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function setChatHover(turnId: string | null): void {
  if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
  if (turnId === null) {
    clearTimer = setTimeout(() => { clearTimer = null; if (hovered !== null) { hovered = null; emit(); } }, 150);
    return;
  }
  if (hovered !== turnId) { hovered = turnId; emit(); }
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Whether the pointer / focus is on a row of this turn. */
export function useChatHovered(turnId: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () => !!turnId && hovered === turnId, () => false);
}

/** The handlers a chat row of `turnId` carries. */
export function chatHoverProps(turnId: string | null | undefined) {
  if (!turnId) return {};
  return {
    onPointerEnter: () => setChatHover(turnId),
    onPointerLeave: () => setChatHover(null),
    onFocus: () => setChatHover(turnId),
    onBlur: () => setChatHover(null),
  };
}
