// Preload of the hidden voice media window (main/voice/service.ts): main's commands in, results and media events out.
// Nothing of the app window's bridge is exposed here.
import { contextBridge, ipcRenderer } from "electron";
import type { VoiceMediaBridge, VoiceMediaCommand, VoiceMediaMessage } from "../shared/voice";
import { VOICE_MEDIA_CHANNEL, VOICE_MEDIA_COMMAND } from "./voiceMediaChannels";

const post = (message: VoiceMediaMessage) => ipcRenderer.send(VOICE_MEDIA_CHANNEL, message);

const bridge: VoiceMediaBridge = {
  onCommand(listener) {
    ipcRenderer.on(VOICE_MEDIA_COMMAND, (_event, id: number, command: VoiceMediaCommand) => listener(id, command));
  },
  reply: (id, result) => post({ reply: id, result }),
  event: (event) => post({ event }),
};

contextBridge.exposeInMainWorld("voiceMedia", bridge);
