// @vitest-environment jsdom
// 语音对话 in the composer: when the button may start a call (and why not, on hover), and the call bar.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_VOICE_VIEW, voiceHostFeature, type VoiceView } from "../src/shared/voice";

const fx = vi.hoisted(() => ({
  listener: null as ((view: unknown) => void) | null,
  view: null as unknown,
  status: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  setMuted: vi.fn(),
  openAgent: vi.fn(),
}));
vi.mock("../src/renderer/src/store", () => ({
  useApp: (select: (s: unknown) => unknown) => select({ openAgent: fx.openAgent, sidebars: { local: { active: [{ cutexSessionId: "cutex.s1", displayName: "Anna" }, { cutexSessionId: "cutex.s2", displayName: "Kai" }], retired: [] } } }),
  sidebarOf: (s: { sidebars: Record<string, unknown> }, hostId: string) => s.sidebars[hostId] ?? null,
}));
vi.mock("../src/renderer/src/bridge", () => ({
  bridge: {
    voice: {
      state: async () => fx.view,
      status: (...a: unknown[]) => fx.status(...a),
      start: (...a: unknown[]) => fx.start(...a),
      stop: () => fx.stop(),
      setMuted: (m: boolean) => fx.setMuted(m),
      setDevice: async () => undefined,
      dismiss: async () => undefined,
      onState: (l: (view: unknown) => void) => { fx.listener = l; return () => undefined; },
    },
  },
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key) }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Toggle: ({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label: string }) => h("button", { role: "switch", "aria-checked": checked, "aria-label": label, onClick: () => onChange(!checked) }),
  Select: ({ value, label }: { value: string; label: string }) => h("select", { "aria-label": label, value, onChange: () => undefined }),
}));
import { VoiceBar, VoiceButton, VoiceCallChip } from "../src/renderer/src/components/VoiceCall";
import { voiceBlock } from "../src/renderer/src/lib/voice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const push = async (view: VoiceView) => act(async () => { fx.view = view; fx.listener?.(view); });
const button = () => div.querySelector<HTMLButtonElement>("[data-voice-button]")!;
const renderButton = async (props: Partial<Parameters<typeof VoiceButton>[0]> = {}) => act(async () => {
  root.render(h(VoiceButton, { hostId: "local", sessionId: "cutex.s1", agentName: "Anna", runtime: "codex", feature: "yes" as const, online: true, runtimeGeneration: 1, ...props }));
});

beforeEach(async () => {
  fx.view = IDLE_VOICE_VIEW;
  fx.status.mockReset().mockResolvedValue({ available: true, reason: null });
  fx.start.mockReset().mockResolvedValue(undefined);
  fx.stop.mockReset().mockResolvedValue(undefined);
  fx.setMuted.mockReset().mockResolvedValue(undefined);
  fx.openAgent.mockReset().mockResolvedValue(undefined);
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  await push(IDLE_VOICE_VIEW);
});
afterEach(() => {
  act(() => root.unmount());
  div.remove();
});

describe("voice gating", () => {
  const base = { runtime: "codex" as const, hostId: "local", feature: "yes" as const, sessionId: "s1", view: IDLE_VOICE_VIEW, status: { available: true, reason: null } };
  it("needs a Codex/Native agent, the local host, the host feature, no other call and the host's yes", () => {
    expect(voiceBlock(base)).toBeNull();
    expect(voiceBlock({ ...base, runtime: "claude" })).toBe("runtime");
    expect(voiceBlock({ ...base, hostId: "workstation" })).toBe("remote");
    expect(voiceBlock({ ...base, feature: "no" as const })).toBe("host");
    expect(voiceBlock({ ...base, feature: "outdated" as const })).toBe("outdated");
    expect(voiceBlock({ ...base, view: { ...IDLE_VOICE_VIEW, phase: "connected", sessionId: "s2" } })).toBe("elsewhere");
    expect(voiceBlock({ ...base, status: null })).toBe("checking");
    expect(voiceBlock({ ...base, status: { available: false, reason: "unsupported_pin" } })).toBe("pin");
    expect(voiceBlock({ ...base, status: { available: false, reason: "offline" } })).toBe("offline");
  });
});

describe("voiceHostFeature", () => {
  it("only v2 offers a call (it does not write the call to the history); v1 alone asks for a host upgrade", () => {
    expect(voiceHostFeature(new Set(["codex-voice-webrtc-v2"]))).toBe("yes");
    expect(voiceHostFeature(new Set(["codex-voice-webrtc-v1", "codex-voice-webrtc-v2"]))).toBe("yes");
    expect(voiceHostFeature(new Set(["codex-voice-webrtc-v1"]))).toBe("outdated");
    expect(voiceHostFeature(new Set())).toBe("no");
  });
});

describe("VoiceButton", () => {
  it("a host with the old voice version: off, asks for an upgrade, never asks the host", async () => {
    await renderButton({ feature: "outdated" });
    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(button().getAttribute("data-tip")).toBe("voice.blocked.outdated");
    expect(fx.status).not.toHaveBeenCalled();
  });

  it("off with the reason on hover for a Claude agent, without asking the host", async () => {
    await renderButton({ runtime: "claude" });
    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(button().getAttribute("data-tip")).toBe("voice.blocked.runtime");
    await act(async () => button().click());
    expect(fx.start).not.toHaveBeenCalled();
    expect(fx.status).not.toHaveBeenCalled();
  });

  it("off on a remote host (the audio would use this computer's network)", async () => {
    await renderButton({ hostId: "workstation" });
    expect(button().dataset.voiceButton).toBe("remote");
    expect(fx.status).not.toHaveBeenCalled();
  });

  it("asks the host, then starts a call; in the call it ends it", async () => {
    await renderButton();
    expect(fx.status).toHaveBeenCalledWith("local", "cutex.s1");
    expect(button().dataset.voiceButton).toBe("ready");
    expect(button().hasAttribute("aria-disabled")).toBe(false);
    await act(async () => button().click());
    expect(fx.start).toHaveBeenCalledWith("local", "cutex.s1", "Anna");
    await push({ ...IDLE_VOICE_VIEW, phase: "connected", hostId: "local", sessionId: "cutex.s1", route: "direct" });
    expect(button().dataset.voiceButton).toBe("call");
    await act(async () => button().click());
    expect(fx.stop).toHaveBeenCalled();
  });

  it("another agent's call: the tip names it", async () => {
    await renderButton();
    await push({ ...IDLE_VOICE_VIEW, phase: "connected", hostId: "local", sessionId: "cutex.s2", route: "direct" });
    expect(button().dataset.voiceButton).toBe("elsewhere");
    expect(button().getAttribute("data-tip")).toBe('voice.blocked.elsewhere:{"name":"Kai"}');
  });

  it("says why the host refuses", async () => {
    fx.status.mockResolvedValue({ available: false, reason: "offline" });
    await renderButton();
    expect(button().getAttribute("data-tip")).toBe("voice.blocked.offline");
  });

  it("a refusal the host names says so on hover", async () => {
    fx.status.mockResolvedValue({ available: false, reason: "agent_paused" });
    await renderButton();
    expect(button().getAttribute("data-tip")).toBe("voice.error.agent_paused");
  });
});

describe("VoiceBar", () => {
  it("shows the phase, the route badge, mute and captions of this agent's call only", async () => {
    await act(async () => root.render(h(VoiceBar, { sessionId: "cutex.s1" })));
    expect(div.querySelector("[data-voice-bar]")).toBeNull();
    await push({ ...IDLE_VOICE_VIEW, phase: "connecting", hostId: "local", sessionId: "cutex.s1", route: "proxy" });
    expect(div.querySelector("[data-voice-bar]")!.getAttribute("data-voice-bar")).toBe("connecting");
    expect(div.textContent).toContain("voice.phase.connecting");
    expect(div.querySelector("[data-voice-route]")!.textContent).toBe("voice.route.proxy");
    await push({ ...IDLE_VOICE_VIEW, phase: "connected", hostId: "local", sessionId: "cutex.s1", route: "direct", connectedAt: Date.now(), captions: [{ id: 1, role: "user", text: "你好", final: true }, { id: 2, role: "assistant", text: "在", final: false }] });
    expect(div.querySelector("[data-voice-route]")!.textContent).toBe("voice.route.direct");
    expect([...div.querySelectorAll("[data-voice-captions] li")].map((li) => li.getAttribute("data-role"))).toEqual(["user", "assistant"]);
    await act(async () => div.querySelector<HTMLButtonElement>("[role=switch]")!.click());
    expect(fx.setMuted).toHaveBeenCalledWith(true);
    await act(async () => div.querySelector<HTMLButtonElement>("[data-voice-end]")!.click());
    expect(fx.stop).toHaveBeenCalled();
    await push({ ...IDLE_VOICE_VIEW, phase: "connected", hostId: "local", sessionId: "cutex.other", route: "direct" });
    expect(div.querySelector("[data-voice-bar]")).toBeNull();
  });

  it("after an error: why the call ended, until dismissed", async () => {
    await act(async () => root.render(h(VoiceBar, { sessionId: "cutex.s1" })));
    await push({ ...IDLE_VOICE_VIEW, hostId: "local", sessionId: "cutex.s1", error: "mic_denied" });
    expect(div.querySelector("[data-voice-bar]")!.getAttribute("data-voice-bar")).toBe("error");
    expect(div.textContent).toContain("voice.error.mic_denied");
  });

  it("each refusal and local reason has its own words; a code without words shows the code", async () => {
    await act(async () => root.render(h(VoiceBar, { sessionId: "cutex.s1" })));
    for (const code of ["agent_paused", "workspace_migration_in_progress", "window_hidden", "screen_locked", "app_recovery"]) {
      await push({ ...IDLE_VOICE_VIEW, hostId: "local", sessionId: "cutex.s1", error: code });
      expect(div.textContent).toContain(`voice.error.${code}`);
    }
    await push({ ...IDLE_VOICE_VIEW, hostId: "local", sessionId: "cutex.s1", error: "brand_new_refusal" });
    expect(div.textContent).toContain("brand_new_refusal");
    expect(div.textContent).not.toContain("voice.error.voice_native_failed");
  });
});

describe("VoiceCallChip (title bar)", () => {
  it("shows the call wherever the owner is: the agent's name opens it, the button ends it", async () => {
    await act(async () => root.render(h(VoiceCallChip)));
    expect(div.querySelector("[data-voice-chip]")).toBeNull();
    await push({ ...IDLE_VOICE_VIEW, phase: "connecting", hostId: "local", sessionId: "cutex.s2", route: "direct" });
    expect(div.querySelector("[data-voice-chip]")!.textContent).toContain("voice.chip.connecting");
    await push({ ...IDLE_VOICE_VIEW, phase: "connected", hostId: "local", sessionId: "cutex.s2", route: "direct", connectedAt: Date.now() });
    expect(div.querySelector("[data-voice-chip]")!.textContent).toContain("Kai");
    expect(div.querySelector("[data-voice-chip-open]")!.getAttribute("data-tip")).toBe('voice.chip.open:{"state":"voice.chip.connected","name":"Kai"}');
    await act(async () => div.querySelector<HTMLButtonElement>("[data-voice-chip-open]")!.click());
    expect(fx.openAgent).toHaveBeenCalledWith("cutex.s2", "local");
    await act(async () => div.querySelector<HTMLButtonElement>("[data-voice-chip-end]")!.click());
    expect(fx.stop).toHaveBeenCalled();
    await push(IDLE_VOICE_VIEW);
    expect(div.querySelector("[data-voice-chip]")).toBeNull();
  });
});

describe("VoiceCallChip names and hanging up", () => {
  it("never shows a session id: the sidebar's name, else the name the call started with, else the generic word", async () => {
    await act(async () => root.render(h(VoiceCallChip)));
    await push({ ...IDLE_VOICE_VIEW, phase: "connected", hostId: "local", sessionId: "cutex.elsewhere", agentName: "Mika", route: "direct" });
    expect(div.querySelector("[data-voice-chip]")!.textContent).toContain("Mika");
    await push({ ...IDLE_VOICE_VIEW, phase: "connected", hostId: "local", sessionId: "cutex.elsewhere", agentName: null, route: "direct" });
    expect(div.querySelector("[data-voice-chip]")!.textContent).toContain("voice.agent");
    expect(div.querySelector("[data-voice-chip]")!.textContent).not.toContain("cutex.elsewhere");
  });

  it("while hanging up the end buttons say so and do nothing", async () => {
    await act(async () => root.render(h("div", null, h(VoiceCallChip), h(VoiceBar, { sessionId: "cutex.s1" }))));
    await push({ ...IDLE_VOICE_VIEW, phase: "ending", hostId: "local", sessionId: "cutex.s1", route: "direct" });
    for (const sel of ["[data-voice-chip-end]", "[data-voice-end]"]) {
      const b = div.querySelector<HTMLButtonElement>(sel)!;
      expect(b.getAttribute("aria-disabled")).toBe("true");
      expect(b.getAttribute("data-tip")).toBe("voice.phase.ending");
      await act(async () => b.click());
    }
    expect(fx.stop).not.toHaveBeenCalled();
  });
});
