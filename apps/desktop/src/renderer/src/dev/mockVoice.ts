// The voice call in the canned-data preview (main/voice stands behind the real bridge). No microphone and no media:
// a call (语音对话 clicked) walks through the phases on timers and plays a few captions. `?voice=` picks a scenario:
// connecting (stays there), proxy (the 经代理 badge), denied (mic refused),
// proxyFail, unavailable (the host says the agent cannot talk), elsewhere (another agent is on a call).
import { IDLE_VOICE_VIEW, type VoiceBridge, type VoiceCaption, type VoiceEndCode, type VoiceView } from "../../../shared/voice";

const SCENARIO = typeof location !== "undefined" ? new URLSearchParams(location.search).get("voice") : null;

const DEVICES = [{ id: "default", label: "" }, { id: "mic-usb", label: "USB Microphone (Yeti)" }, { id: "mic-array", label: "Microphone Array (Realtek)" }];

const SCRIPT: Array<Omit<VoiceCaption, "id">> = [
  { role: "user", text: "帮我看一下刚才那个测试为什么失败？", final: true },
  { role: "assistant", text: "好的。失败的是 controller 的超时用例：轮询在接通前就被清掉了，我先把计时器改到挂断之后再清。", final: true },
  { role: "user", text: "改完跑一下完整测试", final: false },
];

export function mockVoice(): VoiceBridge {
  const route = SCENARIO === "proxy" || SCENARIO === "proxyFail" ? "proxy" : "direct";
  let view: VoiceView = { ...IDLE_VOICE_VIEW, devices: DEVICES };
  const timers: ReturnType<typeof setTimeout>[] = [];
  const listeners = new Set<(view: VoiceView) => void>();
  const set = (next: VoiceView) => {
    view = next;
    for (const l of listeners) l(view);
  };
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  const clear = () => { while (timers.length) clearTimeout(timers.pop()); };
  const fail = (code: VoiceEndCode) => { clear(); set({ ...IDLE_VOICE_VIEW, hostId: view.hostId, sessionId: view.sessionId, devices: view.devices, deviceId: view.deviceId, error: code }); };
  const connected = () => {
    set({ ...view, phase: "connected", connectedAt: Date.now() });
    SCRIPT.forEach((line, i) => later(600 + i * 900, () => set({ ...view, captions: [...view.captions, { ...line, id: i + 1 }] })));
  };
  const start = async (hostId: string, sessionId: string, agentName: string | null) => {
    clear();
    set({ ...IDLE_VOICE_VIEW, phase: "preparing", hostId, sessionId, agentName, devices: view.devices, deviceId: view.deviceId, route });
    if (SCENARIO === "denied") return later(500, () => fail("mic_denied"));
    later(400, () => set({ ...view, phase: "requesting" }));
    later(900, () => set({ ...view, phase: "connecting" }));
    if (SCENARIO === "connecting") return;
    if (SCENARIO === "proxyFail") return later(1800, () => fail("proxy_failed"));
    later(1600, connected);
  };
  // elsewhere: a call on another agent.
  if (SCENARIO === "elsewhere") view = { ...view, phase: "connected", hostId: "local", sessionId: "mock-elsewhere", agentName: "Wave-Director", route, connectedAt: Date.now() };
  return {
    state: async () => view,
    status: async () => (SCENARIO === "unavailable" ? { available: false, reason: "offline" } : { available: true, reason: null }),
    start: async (hostId, sessionId, agentName) => {
      if (view.phase !== "idle") throw new Error("voice_busy");
      await start(hostId, sessionId, agentName ?? null);
    },
    stop: async () => {
      if (view.phase === "idle") return;
      clear();
      set({ ...view, phase: "ending" });
      later(500, () => set({ ...IDLE_VOICE_VIEW, devices: view.devices, deviceId: view.deviceId }));
    },
    setMuted: async (muted) => set({ ...view, muted }),
    setDevice: async (deviceId) => set({ ...view, deviceId }),
    dismiss: async () => { if (view.phase === "idle") set({ ...IDLE_VOICE_VIEW, devices: view.devices, deviceId: view.deviceId }); },
    onState: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

