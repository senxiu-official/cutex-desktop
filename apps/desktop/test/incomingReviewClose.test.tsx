// @vitest-environment jsdom
// Closing a revert review whose outcome is unknown asks in place (owner 2026-12-16: no centre dialog for it): 关闭审核
// turns into 确认关闭 beside 继续等待, with a line on what closing can't do; no centre dialog is opened.
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingReviewApi } from "../src/shared/incomingReview";
import { IncomingPanel } from "../src/renderer/src/modules/conversation/IncomingPanel";

const fx = vi.hoisted(() => ({
  review: { phase: "committing", revertReviewId: "review", revision: "opaque", ownsPause: true },
  dialog: vi.fn(), close: vi.fn(), notify: vi.fn(), pause: vi.fn(), reload: vi.fn(), busy: false,
}));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: fx.dialog, confirmPermanentDelete: fx.dialog }));
vi.mock("../src/renderer/src/lib/agentPause", () => ({ noteAgentPause: fx.pause }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({}));
vi.mock("../src/renderer/src/components/AgentPauseParts", () => ({ AgentPauseTag: () => null }));
vi.mock("../src/renderer/src/modules/conversation/IncomingBubble", () => ({ IncomingBubble: () => null }));
vi.mock("../src/renderer/src/lib/incomingModel", () => ({ senderOptions: () => new Map() }));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((read: (s: object) => unknown) => read({}), { getState: () => ({ notify: fx.notify, refreshHostSidebar: fx.reload }) }),
  sidebarOf: () => ({ active: [{ cutexSessionId: "a", displayName: "A" }] }),
}));
vi.mock("../src/renderer/src/lib/incomingReview", () => ({
  useIncoming: () => ({ enabled: true, busy: fx.busy, page: { items: [], review: fx.review, permissions: { manage: true }, hold: { mode: "off" }, pendingCount: 0 } }),
  changeIncoming: (_host: string, _session: string, action: (api: Partial<IncomingReviewApi>) => Promise<void>) => action({ closeRevertReview: fx.close }),
}));

let root: Root;
let host: HTMLElement;
const close = () => host.querySelector<HTMLButtonElement>("[data-review-close]")!;
const click = async () => { await act(async () => { close().click(); }); };
function render() {
  act(() => root.render(createElement(IncomingPanel, { hostId: "peer", sessionId: "a", visible: true } as ComponentProps<typeof IncomingPanel>)));
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  fx.review.phase = "committing";
  fx.review.ownsPause = true;
  fx.busy = false;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const keep = () => host.querySelector<HTMLButtonElement>("[data-review-close-keep]");
const note = () => host.querySelector("[data-review-close-confirm] p");

describe("closing a revert review", () => {
  it("asks in place: 继续等待 backs out, 确认关闭 sends the same review id and revision exactly once", async () => {
    fx.close.mockResolvedValueOnce({ agentPause: null, resumed: true, outcomeUnknown: true });
    render();
    expect(host.textContent).toContain("conversation.incoming.closeWarning");
    expect(close().className).toContain("text-danger-text");
    expect(close().textContent).toBe("conversation.incoming.closeReview");
    await click();
    expect(fx.close).not.toHaveBeenCalled();
    expect(close().textContent).toBe("conversation.incoming.closeConfirmOk");
    expect(note()?.textContent).toBe("conversation.incoming.closeConfirm");
    expect(close().getAttribute("aria-describedby")).toBe(note()!.id);
    // 继续等待 has the focus: Enter alone never closes.
    expect(document.activeElement).toBe(keep());
    act(() => keep()!.click());
    expect(keep()).toBeNull();
    expect(close().textContent).toBe("conversation.incoming.closeReview");
    // Esc backs out too.
    await click();
    act(() => keep()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(keep()).toBeNull();
    expect(fx.close).not.toHaveBeenCalled();
    expect(fx.pause).not.toHaveBeenCalled();
    await click();
    await click();
    expect(fx.close).toHaveBeenCalledTimes(1);
    expect(fx.close).toHaveBeenCalledWith("a", { revertReviewId: "review", expectedRevision: "opaque", actionId: expect.any(String) });
    expect(fx.pause).toHaveBeenCalledWith("peer", "a", null);
    expect(fx.notify).toHaveBeenCalledWith("conversation.incoming.closedUnknown", "info", { hostId: "peer", sessionId: "a" });
    expect(fx.dialog).not.toHaveBeenCalled();
  });
  it("explains and keeps a borrowed pause and reports only what the receipt says", async () => {
    fx.review.ownsPause = false;
    const pause = { phase: "paused" };
    fx.close.mockResolvedValueOnce({ agentPause: pause, resumed: false });
    render();
    expect(host.textContent).toContain("conversation.incoming.closeBorrowed");
    await click();
    expect(note()?.textContent).toBe("conversation.incoming.closeConfirm");
    await click();
    expect(fx.pause).toHaveBeenCalledWith("peer", "a", pause);
    expect(fx.notify).not.toHaveBeenCalled();
    expect(fx.dialog).not.toHaveBeenCalled();
  });
  it("keeps busy actions blocked with a reason and never changes pause state on a stale revision", async () => {
    fx.busy = true;
    render();
    expect(close().getAttribute("aria-description")).toBe("conversation.incoming.busy");
    await click();
    expect(keep()).toBeNull();
    fx.busy = false;
    fx.close.mockRejectedValueOnce(new Error("incoming_review_revision_conflict"));
    render();
    await click();
    await click();
    expect(host.textContent).toContain("reply.reviewChanged");
    expect(host.textContent).not.toContain("incoming_review_revision_conflict");
    expect(fx.pause).not.toHaveBeenCalled();
  });
  it.each(["pausing", "committed"])("does not ask while %s", async phase => {
    fx.review.phase = phase;
    fx.close.mockResolvedValueOnce({ agentPause: null, resumed: true });
    render();
    await click();
    expect(keep()).toBeNull();
    expect(fx.close).toHaveBeenCalledTimes(1);
  });
});
