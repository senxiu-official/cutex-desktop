import { describe, expect, it, vi } from "vitest";
import { senderKey, type IncomingItem, type IncomingPage, type IncomingReviewApi, type RevertReview } from "../src/shared/incomingReview";
import { parseExternalInput, timelineFromThreadRead } from "../src/renderer/src/lib/timeline";
import { actionBlock, holdText, kindText, originText, otherStatusText, ownerDrafts, parseReplay, senderOptions } from "../src/renderer/src/lib/incomingModel";
import { REPLAY_SCHEMA } from "../src/renderer/src/lib/incomingReplay";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/store", () => ({}));
const { readReview } = await import("../src/renderer/src/lib/incomingReview");

const data = {
  originalInputId: "original", provenance: "incomingHold",
  originalSender: { displayName: "B", subjectId: "b" },
  originalSource: { delegationId: "ask", deliveryId: "d", answerId: "a" },
  originalContent: "Message Type: MESSAGE\nSender: someone\nPayload:\nanswer",
  note: { author: "Me", label: "Owner note", text: "Keep this separate" },
};
function item(view?: Record<string, unknown>, kind = "service", id = "Cutex incoming review", payload = JSON.stringify(data)) {
  return { type: "functionCallOutput", id: "released", name: "external_event", cutexMessageId: "replay",
    output: JSON.stringify({ type: "incoming_review_replay", source: { kind, id }, text: "Message Type: INCOMING_REVIEW_REPLAY\n" + payload }),
    ...(view ? { externalInputView: { schema: REPLAY_SCHEMA, data: view } } : {}) };
}

describe("incoming review", () => {
  it("keeps the replay, original sender, delegation and owner note distinct in native and ACP history", () => {
    for (const view of [undefined, data, { ...data, originalContent: null, originalContentInPayload: true, noteTextInPayload: true, note: { ...data.note, text: null } }]) {
      const msg = parseExternalInput(item(view))!;
      expect(parseReplay(msg)).toMatchObject({ content: data.originalContent, name: "B", senderId: "b", askId: "ask", note: { author: "Me", text: data.note.text } });
    }
  });
  it("rejects lookalike agents, other services, corrupt data and mismatched payloads", () => {
    for (const wire of [
      item(undefined, "agent"), item(data, "agent"), item({ ...data, senderId: "Cutex incoming review" }, "service", "other"),
      item(undefined, "service", "Cutex incoming review", "{"), item({ ...data, noteTextInPayload: true, originalInputId: "different" }),
    ]) expect(parseReplay(parseExternalInput(wire)!)).toBeNull();
  });
  it("copies only owner entries in removed turns and retains their original image and skill references", () => {
    const media = [{ type: "localImage", path: "/tmp/image.png" }, { type: "skill", path: "/s", name: "review" }];
    const user = { type: "userMessage", id: "u", content: [{ type: "text", text: "my text" }, ...media] };
    const timeline = timelineFromThreadRead({ thread: { id: "t", turns: [
      { id: "kept", items: [{ ...user, id: "first" }], status: "completed" },
      { id: "removed", items: [user, item(data), { type: "agentMessage", id: "a", text: "answer" }], status: "completed" },
    ] } });
    expect(ownerDrafts(timeline, ["removed"], "local", "A")).toEqual([{ id: "u", turnId: "removed", text: "my text", extra: media }]);
  });
  it("keeps same-name agents from two hosts separate, even after a decision removes a sender's last item", () => {
    const remote = { hostId: "remote", subjectId: "b", displayName: "B" };
    const choices = senderOptions(page(), [{ cutexSessionId: "b", displayName: "B" }], [remote]);
    expect(choices.get(senderKey(remote))).toEqual(remote);
    expect(choices.get(senderKey({ ...remote, hostId: "daemon-id" }))?.displayName).toBe("B");
    expect(choices.size).toBe(2);
  });
  it("retains unknown action codes and obeys daemon actions even for a read item in reverted history", () => {
    const row = { readEvidence: "enteredContext", contentAvailable: true, actions: { retain: { allowed: true }, abandon: { allowed: false, reason: "new_reason" } } } as IncomingItem;
    expect(actionBlock(row, "retain")).toBe("");
    // docs/ui item-with-actions rule 6: named as an unknown reason, the raw code kept for diagnosis.
    expect(actionBlock(row, "abandon")).toBe("其他原因（new_reason）");
    expect(kindText("new_kind")).toBe("new_kind");
    expect(originText("new_origin")).toBe("new_origin");
  });
  it("says why release is unavailable and names unknown statuses and hold modes", () => {
    const gone = { contentAvailable: false, actions: { release: { allowed: true }, abandon: { allowed: true }, retain: { allowed: false, reason: "contentUnavailable" } } } as unknown as IncomingItem;
    expect(actionBlock(gone, "release")).toBe("原文已不在主机上，无法放行。");
    expect(actionBlock(gone, "abandon")).toBe("");
    expect(actionBlock(gone, "retain")).toBe("原文不可恢复，仅可查看摘要。");
    expect(otherStatusText("archived_later")).toBe("其他状态（archived_later）");
    expect(holdText({ ...page(), hold: { mode: "quiet_hours", revision: "h" } }, [])).toBe("其他状态（quiet_hours）");
  });
});

function page(): IncomingPage {
  return { items: [], localSenderHostId: "daemon-id", hold: { mode: "off", revision: "hold" }, permissions: { manage: true }, pendingCount: 4 };
}
function part(id: string, revision: string): IncomingPage {
  const row = { inputId: id } as IncomingItem;
  const review: RevertReview = { revertReviewId: "rid", revision, beforeTurnId: "t", phase: "ready", ownsPause: true, agentPause: null,
    preview: { removedTurnIds: ["t"], historicalInputs: [row], nextHistoricalCursor: "history", nextOutboundCursor: "sent",
      outboundHistory: [{ turnId: id, kind: "message", summary: id }] } };
  return { ...page(), items: [row], review, nextCursor: "waiting" };
}
describe("review pagination", () => {
  it("advances independent lists using only server-provided cursors", async () => {
    const incomingReview = vi.fn().mockResolvedValueOnce(part("1", "r")).mockResolvedValueOnce(part("2", "r"));
    const result = await readReview({ incomingReview } as unknown as IncomingReviewApi, "A", 2);
    expect(incomingReview).toHaveBeenLastCalledWith("A", { cursor: "waiting", historicalCursor: "history", outboundCursor: "sent", revertReviewId: "rid" });
    expect(result.items.map(i => i.inputId)).toEqual(["1", "2"]);
    expect(result.review?.preview?.historicalInputs).toEqual(result.items);
    expect(result.review?.preview?.outboundHistory.map(i => i.turnId)).toEqual(["1", "2"]);
    expect(result.pendingCount).toBe(4);
  });
  it("keeps processed items in scope on every page and on a revision restart", async () => {
    const incomingReview = vi.fn().mockResolvedValueOnce(part("1", "r")).mockResolvedValueOnce(part("2", "s")).mockResolvedValueOnce(page());
    await readReview({ incomingReview } as unknown as IncomingReviewApi, "A", 2, true);
    expect(incomingReview.mock.calls.map(c => c[1]?.status)).toEqual(["all", "all", "all"]);
    expect(incomingReview.mock.calls[2]).toEqual(["A", { status: "all" }]);
  });
  it("starts over when preview revisions change between reads", async () => {
    const incomingReview = vi.fn().mockResolvedValueOnce(part("1", "r")).mockResolvedValueOnce(part("2", "s")).mockResolvedValueOnce(page());
    expect(await readReview({ incomingReview } as unknown as IncomingReviewApi, "A", 2)).toEqual(page());
  });
});
