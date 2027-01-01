// The voice call as the app window sees it (main/voice sends the whole view on every change; no SDP or ICE in it),
// and whether the composer's 语音对话 button may start one.
import { useEffect } from "react";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import type { VoiceBridge, VoiceHostFeature, VoiceStatusView, VoiceView } from "../../../shared/voice";
import { bridge } from "../bridge";
import type { AgentRuntime } from "./agentFeatures";
import { onVoiceSubscribe, setVoiceView } from "./voiceState";

export { useVoiceView } from "./voiceState";

export const voiceBridge = (): VoiceBridge | undefined => bridge?.voice;

let attached = false;

/** Listens to main once (lib/voiceState runs it on the first subscriber). */
onVoiceSubscribe(() => {
  const voice = voiceBridge();
  if (attached || !voice) return;
  attached = true;
  const set = (view: VoiceView) => setVoiceView(view);
  voice.onState(set);
  void voice.state().then(set, () => undefined);
});

/** Why the button is off (each has a `voice.blocked.*` tooltip), or null when a call may start. */
export type VoiceBlock = "runtime" | "remote" | "host" | "outdated" | "pin" | "offline" | "other" | "checking" | "elsewhere";

export function voiceBlock(input: { runtime: AgentRuntime | null; hostId: string; feature: VoiceHostFeature; sessionId: string; view: VoiceView; status: VoiceStatusView | null }): VoiceBlock | null {
  if (input.runtime !== "codex") return "runtime";
  // First version: the media leaves through this computer's network, so only this computer's host.
  if (input.hostId !== LOCAL_HOST_ID) return "remote";
  if (input.feature !== "yes") return input.feature === "outdated" ? "outdated" : "host";
  if (input.view.phase !== "idle" && input.view.sessionId !== input.sessionId) return "elsewhere";
  if (!input.status) return "checking";
  if (input.status.available) return null;
  switch (input.status.reason) {
    case "unsupported_runtime": return "runtime";
    case "unsupported_pin": return "pin";
    case "offline": return "offline";
    default: return "other";
  }
}

/** The host's answer for this agent; asked again when `refresh` changes (online / runtime generation). */
export function useVoiceStatus(hostId: string, sessionId: string, ask: boolean, refresh: string, set: (status: VoiceStatusView | null) => void): void {
  useEffect(() => {
    set(null);
    const voice = voiceBridge();
    if (!ask || !voice) return;
    let live = true;
    void voice.status(hostId, sessionId).then((status) => { if (live) set(status); }, () => { if (live) set({ available: false, reason: "other" }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `set` is a state setter
  }, [hostId, sessionId, ask, refresh]);
}
