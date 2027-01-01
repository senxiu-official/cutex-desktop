// The voice call's view in the app window (main/voice sends it whole on every change), with no dependency beyond React:
// the title bar's entries read it (components/SidebarNav) without pulling the bridge or the store. lib/voice feeds it.
import { useSyncExternalStore } from "react";
import { IDLE_VOICE_VIEW, type VoiceView } from "../../../shared/voice";

let current: VoiceView = IDLE_VOICE_VIEW;
const listeners = new Set<() => void>();
let connect: (() => void) | null = null;

/** lib/voice: how to start listening to main (run on the first subscriber). */
export function onVoiceSubscribe(start: () => void): void {
  connect = start;
}

export function setVoiceView(view: VoiceView): void {
  current = view;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  connect?.();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVoiceView(): VoiceView {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

/** Room the title bar keeps for the call chip at its smallest (dot and 结束通话; components/VoiceCall): entries fold for it. */
export const VOICE_CHIP_MIN_PX = 64;

/** The room the title bar's entries leave for the call chip: none without a call. */
export function useVoiceChipRoom(): number {
  return useVoiceView().phase === "idle" ? 0 : VOICE_CHIP_MIN_PX;
}
