// The hidden voice media window (voice-media.html; main/voice/service.ts): the real browser APIs for ./media, driven
// over `window.voiceMedia` (preload/voiceMedia.ts). Nothing here reaches the app window, a module or a log.
import type { VoiceMediaBridge } from "../../../shared/voice";
import { VoiceMedia } from "./media";

declare global {
  interface Window { voiceMedia?: VoiceMediaBridge }
}

const bridge = window.voiceMedia;
if (bridge) {
  const media = new VoiceMedia({
    getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
    enumerateDevices: () => navigator.mediaDevices.enumerateDevices(),
    createConnection: () => new RTCPeerConnection(),
    audio: () => {
      const audio = document.createElement("audio");
      audio.autoplay = true;
      document.body.append(audio);
      return audio;
    },
    stream: (tracks) => new MediaStream(tracks),
    emit: (event) => bridge.event(event),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  navigator.mediaDevices.addEventListener("devicechange", () => {
    void media.devices().then((devices) => bridge.event({ kind: "devices", devices }));
  });
  bridge.onCommand((id, command) => {
    void media.handle(command).then((result) => bridge.reply(id, result), () => bridge.reply(id, { ok: false, code: "media_failed" }));
  });
  window.addEventListener("pagehide", () => media.stop());
}
