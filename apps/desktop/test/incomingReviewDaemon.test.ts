import { describe, expect, it, vi } from "vitest";
import { DaemonService } from "../src/main/daemon";

vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: () => [] }, dialog: {}, shell: {} }));

function service() {
  const client = { request: vi.fn(), cutex: vi.fn() };
  const api: DaemonService = Object.assign(Object.create(DaemonService.prototype), { client, requireClient: () => client, noteSidebarWrite: vi.fn() });
  return { api, client };
}

describe("daemon incoming review routes", () => {
  it("encodes session and cursors and only forwards the fixed GET parameters", () => {
    const { api, client } = service();
    const query = { cursor: "a&limit=8", historicalCursor: "x", outboundCursor: "z", revertReviewId: "r", limit: 30, rpc: "extra" };
    api.incomingReview("a/b", query);
    expect(client.request).toHaveBeenCalledWith("GET", "/v2/sessions/a%2Fb/incoming-review?cursor=a%26limit%3D8&revertReviewId=r&historicalCursor=x&outboundCursor=z&limit=30");
    expect(() => api.incomingReview("..")).toThrow();
    expect(client.request).toHaveBeenCalledTimes(1);
  });
  it("uses only the five named writes without converting revisions or broadening a sender rule", async () => {
    const { api, client } = service();
    const prepare = { actionId: "p", expectedRevision: 42, beforeTurnId: "t" };
    const close = { actionId: "c", expectedRevision: "rev-2", revertReviewId: "r" };
    const confirm = { ...close, actionId: "f", expectedRevision: "rev-1", retainInputIds: ["D"] };
    const decide = { inputId: "i", actionId: "d", decision: "release" as const, ownerNote: "Note", expectedRevision: "rev-i" };
    const hold = { actionId: "h", expectedRevision: "rules", mode: "sender" as const, sender: { hostId: "peer", subjectId: "B" } };
    await api.prepareRevert("A", prepare);
    await api.confirmRevert("A", confirm);
    await api.reviewIncoming("A", decide);
    await api.setIncomingHold("A", hold);
    await api.closeRevertReview("A", close);
    expect(client.cutex.mock.calls).toEqual([
      ["A", "cutex/session/history/prepareRevert", prepare], ["A", "cutex/session/history/confirmRevert", confirm],
      ["A", "cutex/input/reviewIncoming", decide], ["A", "cutex/input/setIncomingHold", hold],
      ["A", "cutex/session/history/closeRevertReview", close],
    ]);
  });
});
