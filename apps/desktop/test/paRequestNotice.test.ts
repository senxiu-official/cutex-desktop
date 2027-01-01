// The Director-side request view (cutex r303+ `cutex.personal-assistant-request.v1`) and the assistant-side update view
// (r306 `cutex.personal-assistant-request-update.v1`): only cutex's system views are read, r306 sections are used when
// present and r303–r305 bodies are split on their frozen labels.
import { describe, expect, it } from "vitest";
import { paRequestNotice, paRequestUpdate, splitRequestBody, PA_REQUEST_UPDATE_VIEW, PA_REQUEST_VIEW } from "../src/renderer/src/lib/paRequestNotice";
import type { ExternalMessage } from "../src/renderer/src/lib/timeline";
import { noticeTime } from "../src/renderer/src/modules/personal-assistants/requestNoticeModel";

const message = (data: Record<string, unknown>, over: Partial<ExternalMessage> = {}): ExternalMessage => ({
  senderId: "Cutex Alarm", senderName: "Cutex Alarm", deliveryMode: null, text: "Message Type: PERSONAL_ASSISTANT_REQUEST…", schema: PA_REQUEST_VIEW,
  data, eventType: "alarm", sourceKind: "service", ...over,
});
const header = { requestId: "dr-3d4e5f6a7b8c", requestRevision: 2, assistantId: "pa-5c1f", assistantName: "生活助理", senderSessionId: "kai", projectId: "desktop", onBehalfOf: "owner", sourceRef: "对话 · 11-29", confirmedBy: "owner", confirmedAt: "2026-11-29T09:42:10Z" };
// personal_assistants/request_notice.rs `freeze`.
const LEGACY_BODY = "整理 r302 的发布清单。\n\nConstraints:\n只读核对\n\nAcceptance criteria:\n1. 列出分支；\n2. 标出缺收据的项。\n\nEvidence to return:\n清单路径";

describe("paRequestNotice", () => {
  it("reads r306's own sections (null = empty) and ignores the body then", () => {
    const n = paRequestNotice(message({ ...header, body: "ignored", outcome: "目标", constraints: null, acceptanceCriteria: "验收", evidenceToReturn: null }))!;
    expect(n.sections).toEqual({ outcome: "目标", constraints: "", acceptanceCriteria: "验收", evidenceToReturn: "" });
    expect(n).toMatchObject({ requestId: "dr-3d4e5f6a7b8c", revision: 2, assistantName: "生活助理", senderSessionId: "kai", confirmedVia: "owner", stopRequested: false, truncated: false });
  });

  it("splits an r303–r305 body on its labels, in order and with sections left out", () => {
    expect(paRequestNotice(message({ ...header, body: LEGACY_BODY }))!.sections).toEqual({ outcome: "整理 r302 的发布清单。", constraints: "只读核对", acceptanceCriteria: "1. 列出分支；\n2. 标出缺收据的项。", evidenceToReturn: "清单路径" });
    expect(splitRequestBody("只有目标\n\nEvidence to return:\n路径", false)).toEqual({ outcome: "只有目标", constraints: "", acceptanceCriteria: "", evidenceToReturn: "路径" });
    expect(splitRequestBody("没有任何标签", false).outcome).toBe("没有任何标签");
  });

  it("drops the stop preamble of a stop revision", () => {
    const body = `STOP REQUESTED for this request only. Do not start or continue the original goal below.\n\nOriginal request:\n${LEGACY_BODY}`;
    const n = paRequestNotice(message({ ...header, body, stopRequested: { requestedAt: "2026-11-30T01:00:00Z", source: { origin: "owner", actor: "owner", actionId: "a" } } }))!;
    expect(n.stopRequested).toBe(true);
    expect(n.sections.outcome).toBe("整理 r302 的发布清单。");
    // Without a stop in the view, the same words are the request itself.
    expect(splitRequestBody(body, false).outcome.startsWith("STOP REQUESTED")).toBe(true);
  });

  it("names how it was confirmed: owner and ownerMessage are 代你, rule is 代你·规则", () => {
    expect(paRequestNotice(message({ ...header, confirmedBy: "ownerMessage", body: "x" }))!.confirmedVia).toBe("owner");
    expect(paRequestNotice(message({ ...header, confirmedBy: "rule", body: "x" }))!.confirmedVia).toBe("rule");
    expect(paRequestNotice(message({ ...header, confirmedBy: null, body: "x" }))!.confirmedVia).toBeNull();
  });

  it("marks a shortened notice", () => {
    expect(paRequestNotice(message({ ...header, body: "x", bodyTruncated: true }))!.truncated).toBe(true);
    expect(paRequestNotice(message({ ...header, outcome: "x", sectionsTruncated: true }))!.truncated).toBe(true);
  });

  it("never reads an agent's message, another schema or a malformed view", () => {
    // An agent's message carries its own view; text that looks like a request is not one.
    expect(paRequestNotice(message({ ...header, body: LEGACY_BODY }, { sourceKind: "agent" }))).toBeNull();
    expect(paRequestNotice(message({ ...header, body: LEGACY_BODY }, { schema: "cutex.agent-message.v1" }))).toBeNull();
    expect(paRequestNotice(message({ ...header, body: LEGACY_BODY }, { schema: null }))).toBeNull();
    expect(paRequestNotice(message({ ...header, requestId: undefined, body: "x" }))).toBeNull();
    expect(paRequestNotice(message({ ...header, requestRevision: "2", body: "x" }))).toBeNull();
  });
});

describe("paRequestUpdate", () => {
  const update = { senderId: "eva", senderName: "Eva", requestId: "dr-3d4e5f6a7b8c", requestRevision: 4, revision: 4, title: "整理 r302 的发布清单", projectId: "desktop", projectName: "cutex-desktop", state: "accepted", update: { kind: "response", response: "accept" }, reportOutcome: null, currentDirector: "eva", directorAuthored: true, detail: "周四晚上交", detailTruncated: false };
  const msg = (data: Record<string, unknown>, over: Partial<ExternalMessage> = {}) => message(data, { schema: PA_REQUEST_UPDATE_VIEW, ...over });

  it("reads a Director's response", () => {
    expect(paRequestUpdate(msg(update))).toMatchObject({ requestId: "dr-3d4e5f6a7b8c", revision: 4, title: "整理 r302 的发布清单", state: "accepted", kind: "accept", senderName: "Eva", directorAuthored: true, detail: "周四晚上交" });
  });

  it("reads a settled withdrawal and a Director change", () => {
    expect(paRequestUpdate(msg({ ...update, state: "cancelled", update: { kind: "withdrawal", stopOutcome: "partiallyOccurred" } }))).toMatchObject({ kind: "withdrawal", stopOutcome: "partiallyOccurred" });
    expect(paRequestUpdate(msg({ ...update, directorAuthored: false, update: { kind: "directorChanged", previousDirector: "lead" } }))).toMatchObject({ kind: "directorChanged", directorAuthored: false });
  });

  it("reads the Director's own answer, which cutex sends with the Director as its source (owner 2026-12-05)", () => {
    expect(paRequestUpdate(msg(update, { sourceKind: "agent" }))).toMatchObject({ requestId: "dr-3d4e5f6a7b8c", kind: "accept", directorAuthored: true });
  });

  it("reads a host before 11-30: every update the Director's, source agent, no directorAuthored, top-level response (timeline gallery 2026-12-05)", () => {
    const { update: _u, directorAuthored: _d, ...rest } = update;
    const old = { ...rest, response: "decline" };
    expect(paRequestUpdate(msg(old, { sourceKind: "agent" }))).toMatchObject({ requestId: "dr-3d4e5f6a7b8c", kind: "decline", directorAuthored: true, senderName: "Eva" });
    expect(paRequestUpdate(msg({ ...old, response: "accept" }, { sourceKind: "agent" }))).toMatchObject({ kind: "accept" });
  });

  it("never reads an agent's message or a view without its request", () => {
    expect(paRequestUpdate(msg({ ...update, directorAuthored: false }, { sourceKind: "agent" }))).toBeNull();
    expect(paRequestUpdate(msg({ ...update, directorAuthored: undefined, senderId: "cutex-pa-requests" }, { sourceKind: "agent" }))).toBeNull();
    expect(paRequestUpdate(msg({ ...update, state: undefined }))).toBeNull();
    expect(paRequestUpdate(message(update))).toBeNull();
  });
});

describe("noticeTime", () => {
  it("is the clock today and the date before", () => {
    const now = new Date(2026, 10, 30, 15, 0);
    expect(noticeTime(new Date(2026, 10, 30, 9, 5).toISOString(), now)).toBe("09:05");
    expect(noticeTime(new Date(2026, 10, 29, 23, 40).toISOString(), now)).toBe("11-29 23:40");
    expect(noticeTime(null, now)).toBeNull();
    expect(noticeTime("not a date", now)).toBeNull();
  });
});
