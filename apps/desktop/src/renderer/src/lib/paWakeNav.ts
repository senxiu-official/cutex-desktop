// 消息唤醒 from elsewhere (owner 2026-12-16): e.g. the rules popover's 个人助理 row opens the assistant's 联络 tab and
// brings its 消息唤醒 section into view (modules/personal-assistants/ContactsCard takes the request once it is shown).
import { create } from "zustand";
import { openPaSurface, type PaOpeners } from "./paOpen";

const reveal = create<{ key: string | null }>(() => ({ key: null }));
const keyOf = (hostId: string, assistantId: string) => `${hostId}\n${assistantId}`;

export function openPaWake(hostId: string, assistantId: string, where: keyof PaOpeners = "shelf"): void {
  reveal.setState({ key: keyOf(hostId, assistantId) });
  openPaSurface(where, { host: hostId, id: assistantId, tab: "contacts" });
}

/** Whether a reveal for this assistant is waiting (subscribe: the card re-renders when one arrives). */
export const usePaWakeReveal = (hostId: string, assistantId: string): boolean => reveal((s) => s.key === keyOf(hostId, assistantId));

/** The card brought it into view. */
export function takePaWakeReveal(): void {
  reveal.setState({ key: null });
}
