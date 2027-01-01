// @vitest-environment jsdom
// The Director's answer to a personal assistant's request, in the assistant's conversation (cutex r306
// `cutex.personal-assistant-request-update.v1`, owner 2026-11-30 preview v3): one status line (#request vN · what
// happened · state · note), the note opening at the owner bubble's width; anything else stays the plain received row.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/modules/TimelineRowFallback", () => ({ TimelineRowFallback: () => h("div", { "data-fallback": "" }) }));

const { RequestUpdateRow } = await import("../src/renderer/src/modules/personal-assistants/RequestUpdateRow");
const { PA_REQUEST_UPDATE_VIEW } = await import("../src/renderer/src/lib/paRequestNotice");
const { MESSAGE_BUBBLE_WIDTH } = await import("../src/renderer/src/lib/bubbleStyle");

const view = (over: Record<string, unknown> = {}, msg: Record<string, unknown> = {}) => ({
  senderId: "Cutex Alarm", senderName: "Cutex Alarm", deliveryMode: null, text: "Message Type: PERSONAL_ASSISTANT_REQUEST_UPDATE", schema: PA_REQUEST_UPDATE_VIEW, eventType: "alarm", sourceKind: "service",
  data: { senderId: "eva", senderName: "Eva", requestId: "dr-3d4e5f6a7b8c", requestRevision: 3, revision: 3, title: "Checklist", state: "clarification", update: { kind: "response", response: "clarify" }, directorAuthored: true, detail: "Which step?\nSecond line", detailTruncated: false, ...over },
  ...msg,
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = async (message: unknown) => act(async () => root.render(h(RequestUpdateRow, { message: message as never, sessionId: "kai", readOnly: false })));
const row = () => div.querySelector("[data-pa-request-update]") as HTMLElement | null;

beforeEach(() => { div = document.createElement("div"); document.body.append(div); root = createRoot(div); });
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("the request update line", () => {
  it("says who, which request, what happened, the state and the note on one line; the note opens under it", async () => {
    await render(view());
    const line = row()!.querySelector("button")!;
    expect(line.textContent).toContain("Eva");
    expect(line.textContent).toContain("v3");
    expect(line.querySelector("[data-update-kind]")?.textContent).toBe("personal-assistants.notice.update.clarify");
    expect(line.querySelector("[data-update-state]")?.textContent).toBe("personal-assistants.notice.state.clarification");
    expect(line.textContent).toContain("Which step? Second line");
    await act(async () => line.click());
    const body = row()!.querySelector(".message-body") as HTMLElement;
    expect(body.className).toContain(MESSAGE_BUBBLE_WIDTH);
    expect(body.textContent).toContain("Which step?\nSecond line");
  });

  it("reads a settled stop by its outcome and marks what cutex sent itself", async () => {
    await render(view({ state: "cancelled", update: { kind: "withdrawal", stopOutcome: "partiallyOccurred" }, directorAuthored: false, detail: "" }));
    const kind = row()!.querySelector("[data-update-kind]") as HTMLElement;
    expect(kind.textContent).toBe("personal-assistants.notice.update.partiallyOccurred");
    expect(kind.title).toBe("personal-assistants.notice.update.system");
    expect(row()!.querySelector("button")!.disabled).toBe(true);
  });

  it("an unknown state shows no tag; an unknown kind reads as an update", async () => {
    await render(view({ state: "somethingNew", update: { kind: "later" } }));
    expect(row()!.querySelector("[data-update-state]")).toBeNull();
    expect(row()!.querySelector("[data-update-kind]")?.textContent).toBe("personal-assistants.notice.update.response");
  });

  it("the Director's own answer (cutex sends it with the Director as its source) is the line too", async () => {
    await render(view({}, { sourceKind: "agent" }));
    expect(row()).not.toBeNull();
  });

  it("an agent's look-alike message or a malformed view stays the plain row", async () => {
    await render(view({ directorAuthored: false }, { sourceKind: "agent" }));
    expect(row()).toBeNull();
    expect(div.querySelector("[data-fallback]")).not.toBeNull();
    await render(view({ requestId: undefined }));
    expect(row()).toBeNull();
  });
});
