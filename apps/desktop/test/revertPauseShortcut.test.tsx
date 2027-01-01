// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AgentPausedSection } from "../src/renderer/src/components/AgentPauseParts";
import { refreshIncoming, useRevertPause } from "../src/renderer/src/lib/incomingReview";

const fx = vi.hoisted(() => ({
  read: vi.fn(), open: vi.fn(() => ({ status: "opened" })), show: vi.fn(), resume: vi.fn(),
}));
vi.mock("../src/renderer/src/store", () => ({
  agentHost: () => "local", hostApi: () => ({ incomingReview: fx.read }),
  useApp: Object.assign((read: (s: object) => unknown) => read({}), { getState: () => ({ selectedId: "A" }) }),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string) => k }) }));
vi.mock("../src/renderer/src/lib/hostSwitch", () => ({ captureHostAction: () => () => true, onHostReset: vi.fn(), onHostSwitch: vi.fn() }));
vi.mock("../src/renderer/src/lib/agentPause", () => ({ useAgentPause: () => ({ phase: "paused" }), useAgentPauseTiming: () => "now", agentPausingWords: () => ({ tag: "agentPause.tag.pausing", hint: "agentPause.tagHint.pausingNow", section: "agentPause.section.pausingNow" }), resumeAgent: fx.resume }));
vi.mock("../src/renderer/src/lib/agentPausePresentation", () => ({ agentPauseHint: () => "" }));
vi.mock("../src/renderer/src/lib/projectPause", () => ({ useProjectPause: () => null }));
vi.mock("../src/renderer/src/lib/time", () => ({ useClock: () => 0 }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: fx.open } } }));
vi.mock("../src/renderer/src/modules/conversation/revertNavigation", () => ({ showRevert: fx.show }));

function Pause() {
  const revertPause = useRevertPause("remote", "A");
  return h(AgentPausedSection, { hostId: "remote", sessionId: "A", revertPause: revertPause ?? undefined });
}

it("explains only an owned pause and opens its host's Revert even with no waiting mail", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const update = async (review: object | null, id = "remote") => {
    fx.read.mockResolvedValueOnce({ items: [], pendingCount: 0, review });
    await act(async () => refreshIncoming(id, "A"));
  };
  try {
    await act(async () => root.render(h(Pause)));
    const button = () => host.querySelector<HTMLButtonElement>('[data-testid="agent-resume"]')!;
    await update({ ownsPause: true, phase: "ready" }, "local");
    expect(button().textContent).toBe("agentPause.resumeButton");
    await update({ ownsPause: false, phase: "committed" });
    expect(host.querySelector("[data-revert-pause]")).toBeNull();
    await update({ ownsPause: true, phase: "ready" });
    expect(host.textContent).toContain("conversation.incoming.pausedForRevert");
    await update({ ownsPause: true, phase: "committed" });
    expect(host.textContent).toContain("conversation.incoming.awaitResume");
    expect(button().textContent).toBe("conversation.incoming.open");
    await act(async () => { button().click(); await vi.dynamicImportSettled(); });
    expect(fx.open).toHaveBeenCalledWith("conversation.agentView", {}, {
      binding: { kind: "agent", hostId: "remote", sessionId: "A" }, target: "page", reveal: true, focus: true,
    });
    expect(fx.show).toHaveBeenCalledWith("remote", "A");
    expect(fx.resume).not.toHaveBeenCalled();
    await update(null);
    expect(button().textContent).toBe("agentPause.resumeButton");
    expect(host.querySelector("[data-revert-pause]")).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
