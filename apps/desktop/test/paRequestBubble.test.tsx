// @vitest-environment jsdom
// A personal assistant's request in its Director's conversation (owner 2026-11-30, preview v3): the header line above
// the bubble (assistant · 代你 / 代你·规则 · 请求 #id vN · live state · time), the bubble with only the request's
// sections at the owner bubble's width, the stop variant; anything else stays the plain received row.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaRequest } from "../src/shared/personalAssistants";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "h" }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {} }, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/components/Parties", () => ({ Who: ({ id, name, label, hostId }: { hostId?: string; id: string | null; name: string | null; label?: string | null }) => h("span", { "data-who": id ?? "", "data-who-host": hostId }, label || name || "session-name") }));
vi.mock("../src/renderer/src/modules/TimelineRowFallback", () => ({ TimelineRowFallback: () => h("div", { "data-fallback": "" }) }));
const refresh = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../src/renderer/src/lib/personalAssistantStore", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/renderer/src/lib/personalAssistantStore")>()), refreshHost: refresh }));

const { usePa, resetPaStore } = await import("../src/renderer/src/lib/personalAssistantStore");
const { RequestNoticeRow } = await import("../src/renderer/src/modules/personal-assistants/RequestNoticeRow");
const { PA_REQUEST_VIEW } = await import("../src/renderer/src/lib/paRequestNotice");
const { MESSAGE_BUBBLE_WIDTH } = await import("../src/renderer/src/lib/bubbleStyle");

const A = "pa-5c1f";
const view = (over: Record<string, unknown> = {}) => ({
  senderId: "Cutex Alarm", senderName: "Cutex Alarm", deliveryMode: null, text: "Message Type: PERSONAL_ASSISTANT_REQUEST", schema: PA_REQUEST_VIEW, eventType: "alarm", sourceKind: "service",
  data: { requestId: "dr-3d4e5f6a7b8c", requestRevision: 2, assistantId: A, assistantName: "Life", senderSessionId: "kai", projectId: "desktop", sourceRef: "chat · 11-29", confirmedBy: "owner", confirmedAt: null,
    outcome: "Write the r302 release checklist", constraints: "Read only", acceptanceCriteria: null, evidenceToReturn: "The checklist path", ...over },
});
const req = (over: Partial<PaRequest> = {}): PaRequest => ({
  id: "dr-3d4e5f6a7b8c", assistantId: A, projectId: "desktop", outcome: "x", constraints: "", sourceRef: "chat", director: { sessionId: "eva", epoch: 1 },
  assistantRevision: 4, state: "accepted", revision: 2, updatedAt: "2026-11-29T01:00:00Z", detail: null, ...over,
});
const store = (r: PaRequest | null, assistants: unknown[] = []) => usePa.setState({ byHost: { h: { instanceId: "i1", assistants: assistants as never, views: {}, requests: { [A]: r ? [r] : [] }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = async (message: unknown) => act(async () => root.render(h(RequestNoticeRow, { message: message as never, sessionId: "eva", readOnly: false })));
const head = () => div.querySelector("[data-bubble-head]") as HTMLElement;

beforeEach(() => {
  resetPaStore();
  refresh.mockClear();
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("the request bubble", () => {
  it("puts the assistant, 代你, the request and its live state on the line above, on the left", async () => {
    store(req());
    await render(view());
    expect(head().getAttribute("data-bubble-head")).toBe("left");
    expect(head().querySelector("[data-who]")?.getAttribute("data-who")).toBe("kai");
    expect(head().textContent).toContain("Life");
    expect(head().querySelector("[data-notice-via]")?.textContent).toBe("personal-assistants.notice.forYou");
    expect(head().textContent).toContain("v2");
    expect(head().querySelector("[data-notice-state]")?.getAttribute("data-notice-state")).toBe("accepted");
    // The bubble: the owner bubble's width; only the request (empty sections hidden).
    const bubble = div.querySelector(`[data-pa-request] .${CSS.escape(MESSAGE_BUBBLE_WIDTH)}`) as HTMLElement;
    expect(bubble).not.toBeNull();
    expect(bubble.textContent).toContain("personal-assistants.notice.goal");
    expect(bubble.textContent).toContain("Write the r302 release checklist");
    expect(bubble.textContent).not.toContain("personal-assistants.notice.acceptance");
    expect(bubble.textContent).toContain("personal-assistants.notice.evidence");
    expect(bubble.querySelector("[data-bubble-head]")).toBeNull();
  });

  it("follows the request's state and hides it when unread", async () => {
    store(req({ state: "completed" }));
    await render(view());
    expect(div.querySelector("[data-notice-state]")?.getAttribute("data-notice-state")).toBe("completed");
    await act(async () => store(req({ state: "accepted", stopRequested: { requestedAt: "2026-11-30T01:00:00Z", source: { origin: "owner", actor: "owner", actionId: "s" } } })));
    expect(div.querySelector("[data-notice-state]")?.getAttribute("data-notice-state")).toBe("stopping");
    await act(async () => store(null));
    expect(div.querySelector("[data-notice-state]")).toBeNull();
  });

  it("reads the host once when nothing of it is known", async () => {
    await render(view());
    expect(refresh).toHaveBeenCalledWith("h");
  });

  it("says 代你·规则 for a rule and leads with the stop banner", async () => {
    store(req());
    await render(view({ confirmedBy: "rule", stopRequested: { requestedAt: "2026-11-30T01:00:00Z" } }));
    expect(div.querySelector("[data-notice-via]")?.textContent).toBe("personal-assistants.notice.forYouRule");
    expect(div.querySelector("[data-notice-stop]")?.textContent).toBe("personal-assistants.notice.stop");
  });

  it("splits an older host's body", async () => {
    await render(view({ outcome: undefined, constraints: undefined, acceptanceCriteria: undefined, evidenceToReturn: undefined, body: "Goal text\n\nAcceptance criteria:\nCheck it" }));
    const text = div.querySelector("[data-pa-request]")!.textContent!;
    expect(text).toContain("Goal text");
    expect(text).toContain("personal-assistants.notice.acceptance");
    expect(text).not.toContain("Acceptance criteria:");
  });

  it("keeps the plain row for anything that is not cutex's request view", async () => {
    await render({ ...view(), sourceKind: "agent" });
    expect(div.querySelector("[data-pa-request]")).toBeNull();
    expect(div.querySelector("[data-fallback]")).not.toBeNull();
    await render(view({ outcome: "", constraints: "", evidenceToReturn: "" }));
    expect(div.querySelector("[data-fallback]")).not.toBeNull();
  });
});

describe("the assistant's name", () => {
  it("is its configured name, else the view's copy, else the session's", async () => {
    store(req(), [{ id: A, config: { name: "生活助理" } }]);
    const home = usePa.getState().byHost.h!;
    usePa.setState({ byHost: { other: { ...home, assistants: [{ id: A, config: { name: "Wrong twin" } } as never] }, h: home } });
    await render(view({ assistantName: "Old name" }));
    expect(head().querySelector("[data-who]")?.getAttribute("data-who-host")).toBe("h");
    expect(head().querySelector("[data-who]")?.textContent).toBe("生活助理");
    store(req());
    await render(view({ assistantName: "Life" }));
    expect(head().querySelector("[data-who]")?.textContent).toBe("Life");
    await render(view({ assistantName: undefined }));
    expect(head().querySelector("[data-who]")?.textContent).toBe("session-name");
  });
});
