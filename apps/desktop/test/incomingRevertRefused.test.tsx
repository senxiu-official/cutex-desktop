// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { INCOMING_REVIEW } from "../src/shared/incomingReview";
import { IncomingPanel } from "../src/renderer/src/modules/conversation/IncomingPanel";

const fx = vi.hoisted(() => ({ read: vi.fn(), confirm: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: vi.fn() }));
vi.mock("../src/renderer/src/lib/agentPause", () => ({ noteAgentPause: vi.fn() }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ refreshDelegation: vi.fn() }));
vi.mock("../src/renderer/src/modules/conversation/IncomingBubble", () => ({ IncomingBubble: () => null }));
vi.mock("../src/renderer/src/lib/incomingModel", () => ({ ownerDrafts: () => [], senderOptions: () => new Map() }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((read: (s: object) => unknown) => read({}), { getState: () => ({ confirmHistoryReview: fx.confirm }) }),
  sidebarOf: () => ({ active: [] }), viewOf: () => undefined,
  featuresOf: () => new Set([INCOMING_REVIEW]), hostApi: () => ({ incomingReview: fx.read }),
}));

function page(revision: string, phase = "ready") {
  return { items: [], pendingCount: 0, hold: { mode: "off", revision: "h" }, permissions: { manage: true }, review: {
    revertReviewId: "review", beforeTurnId: "turn", ownsPause: true, phase, revision,
    preview: phase === "ready" ? { removedTurnIds: ["turn"], historicalInputs: [], outboundHistory: [] } : null,
  } };
}

it.each([false, true])("explains a switched session's revert refusal with preview error=%s", async previewError => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const refusal = "same_service_history_replay_unsupported";
  const ready = page("first");
  fx.read.mockReset().mockResolvedValueOnce(ready).mockResolvedValue(previewError ? {
    ...ready, review: { ...ready.review, preview: null, previewError: { code: refusal, message: "cannot replay" } },
  } : ready);
  fx.confirm.mockReset().mockRejectedValueOnce(new Error(`${refusal}: cannot replay`));
  try {
    await act(async () => root.render(createElement(IncomingPanel, { hostId: "local", sessionId: `switched-${previewError}`, visible: true } as ComponentProps<typeof IncomingPanel>)));
    await act(async () => host.querySelector<HTMLButtonElement>("[data-confirm-revert]")!.click());
    expect(fx.confirm).toHaveBeenCalledOnce();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("sameService.historyBlocked");
    expect(host.textContent).not.toContain(refusal);
    if (!previewError) {
      const button = host.querySelector<HTMLButtonElement>("[data-confirm-revert]")!;
      expect(button.dataset.tip).toBe("sameService.historyBlocked");
      await act(async () => button.click());
      expect(fx.confirm).toHaveBeenCalledOnce();
    }
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    fx.read.mockReset();
    fx.confirm.mockReset();
  }
});

it("reads the ready revision after refusal and only retries on confirmation, preserving uncertain failures", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const confirm = () => host.querySelector<HTMLButtonElement>("[data-confirm-revert]")!;
  const alert = () => host.querySelector("[role=alert]")?.textContent;
  fx.read.mockResolvedValueOnce(page("first")).mockResolvedValueOnce(page("second")).mockResolvedValueOnce(page("third", "committing"));
  fx.confirm.mockRejectedValueOnce(new Error("Error invoking remote method 'confirmRevert': CutexApiError: history_revert_refused: preflight failed"))
    .mockRejectedValueOnce(new Error("history_revert_failed: outcome unknown"));
  try {
    await act(async () => root.render(createElement(IncomingPanel, { hostId: "local", sessionId: "a", visible: true } as ComponentProps<typeof IncomingPanel>)));
    await act(async () => confirm().click());
    expect(fx.read).toHaveBeenCalledTimes(2);
    expect(fx.confirm).toHaveBeenCalledTimes(1);
    expect(alert()).toBe("conversation.incoming.revertRefused");
    expect(host.querySelector('[data-incoming-panel="ready"]')).toBeTruthy();
    await act(async () => confirm().click());
    expect(fx.confirm.mock.calls[1]?.[3]).toMatchObject({ expectedRevision: "second" });
    expect(alert()).toBe("history_revert_failed: outcome unknown");
    expect(host.querySelector('[data-incoming-panel="committing"]')).toBeTruthy();
    expect(confirm()).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
