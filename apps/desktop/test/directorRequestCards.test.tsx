// @vitest-environment jsdom
// Requests between a personal assistant and its Director, in both conversations (owner 2026-12-05 「主管请求在会话里的
// 显示」): the createProject call that sends the first task stands out of the folded tool group as a request card with
// the request's live state; the Director's `director_request_respond` is the same compact status line the assistant
// receives; ordinary tool calls keep their rows.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaRequest } from "../src/shared/personalAssistants";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "h" }));
vi.mock("../src/renderer/src/components/Parties", () => ({
  Who: ({ id }: { id: string | null }) => h("span", { "data-who": id ?? "" }, id),
  ProjectRef: ({ projectId }: { projectId: string }) => h("span", { "data-project": projectId }, projectId),
}));
vi.mock("../src/renderer/src/modules/TimelineRowFallback", () => ({ TimelineRowFallback: () => h("div", { "data-fallback": "" }) }));

const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
const { firstTaskOfTool, projectActionStandalone } = await import("../src/renderer/src/modules/personal-assistants/projectActionTool");
const { directorRespondOfTool, directorRespondMatches } = await import("../src/renderer/src/modules/personal-assistants/directorRequestTool");
const { ProjectActionRow } = await import("../src/renderer/src/modules/personal-assistants/ProjectActionRow");
const { DirectorRespondRow } = await import("../src/renderer/src/modules/personal-assistants/DirectorRespondRow");
const mod = (await import("../src/renderer/src/modules/personal-assistants")).default as { contributes?: Record<string, unknown> };

const A = "pa-5c1f";
const RID = "dr-kivo0a1b2c3d4e5f60718293a4b5c6d7e";
const TASK = "Mirror the character wiki on HOST-A.\nSearch works offline.";
const ref = { instanceId: "i1", projectId: "kivo-mirror" };
const mcp = (tool: string, args: unknown, result: unknown, over: Record<string, unknown> = {}) => ({
  type: "mcpToolCall", id: `t-${tool}`, server: "cutex", tool, status: "completed", arguments: args,
  result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result }, ...over,
}) as never;
const receipt = (over: Record<string, unknown> = {}) => ({ schema: "cutex.personal-assistant-project-action.v1", actionId: "pa-create-kivo", state: "approvalRequired", assistantId: A, projectRef: ref, ...over });
const create = (firstTask: unknown = TASK, result: Record<string, unknown> = receipt()) =>
  mcp("pa_project_manage", { actionId: "pa-create-kivo", operation: { kind: "createProject", setup: { workspace: { kind: "new", directoryName: "kivo-mirror" }, firstTask } } }, result);
const respond = (over: Record<string, unknown> = {}, args: Record<string, unknown> = {}) =>
  mcp("director_request_respond", { actionId: "act-1", requestId: RID, expectedRevision: 1, response: "accept", detail: "Back by 8 pm.", ...args }, { id: RID, state: "accepted", revision: 2, outcome: "Sum up today's merges\nsecond line" }, over);

describe("the first task a createProject call sends", () => {
  it("reads the task and, once cutex queued it, its request id", () => {
    expect(firstTaskOfTool(create())).toEqual({ text: TASK, requestId: null });
    expect(firstTaskOfTool(create(TASK, receipt({ state: "completed", result: { firstTaskDelivery: "queued", firstTaskRequestId: RID } })))).toEqual({ text: TASK, requestId: RID });
  });

  it("is none without a task, for another operation or another tool", () => {
    expect(firstTaskOfTool(create(""))).toBeNull();
    expect(firstTaskOfTool(create(null))).toBeNull();
    expect(firstTaskOfTool(mcp("pa_project_manage", { operation: { kind: "archiveProject", setup: { firstTask: TASK } } }, receipt()))).toBeNull();
    expect(firstTaskOfTool(mcp("pa_project_action_status", { actionId: "pa-create-kivo" }, receipt()))).toBeNull();
  });

  it("stands outside the folded tool group; a status read keeps folding", () => {
    expect(projectActionStandalone(create())).toBe(true);
    expect(projectActionStandalone(mcp("pa_project_action_status", { actionId: "pa-create-kivo" }, receipt()))).toBe(false);
    expect(projectActionStandalone(create(TASK, { not: "a receipt" }))).toBe(false);
  });
});

describe("a Director's director_request_respond", () => {
  it("is the request's status line: id, the revision cutex returned, the answer, its state and note", () => {
    expect(directorRespondOfTool(respond())).toMatchObject({ requestId: RID, revision: 2, title: "Sum up today's merges", state: "accepted", kind: "accept", directorAuthored: true, detail: "Back by 8 pm." });
  });

  it("keeps the ordinary tool row while running, after a refusal or for another tool", () => {
    expect(directorRespondMatches(respond({ status: "inProgress" }))).toBe(false);
    expect(directorRespondMatches(respond({ isError: true }))).toBe(false);
    expect(directorRespondMatches(respond({ result: { content: [{ type: "text", text: "revision conflict" }], structuredContent: null } }))).toBe(false);
    expect(directorRespondMatches(respond({ tool: "director_request_list" }))).toBe(false);
    expect(directorRespondMatches(respond({}, { response: undefined }))).toBe(false);
  });

  it("is registered as a standalone row next to the project action", () => {
    const tools = (mod.contributes?.["timeline.tool"] ?? []) as { id: string; standalone?: unknown }[];
    expect(tools.find((x) => x.id === "personal-assistants.directorRespond")?.standalone).toBe(directorRespondMatches);
    expect(tools.find((x) => x.id === "personal-assistants.projectAction")?.standalone).toBe(projectActionStandalone);
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = async (el: ReturnType<typeof h>) => act(async () => root.render(el));
const req = (over: Partial<PaRequest> = {}): PaRequest => ({
  id: RID, assistantId: A, projectId: "kivo-mirror", outcome: TASK, constraints: "", sourceRef: "chat", director: { sessionId: "lead", epoch: 1 },
  assistantRevision: 1, state: "accepted", revision: 2, updatedAt: "2026-12-05T01:00:00Z", detail: null, ...over,
});
const store = (requests: PaRequest[]) => usePa.setState({ byHost: { h: { instanceId: "i1", assistants: [{ id: A, sessionId: "kai" }] as never, views: {}, requests: { [A]: requests }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } as never });
const card = () => div.querySelector("[data-pa-first-task]") as HTMLElement | null;

beforeEach(() => { div = document.createElement("div"); document.body.append(div); root = createRoot(div); store([]); });
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("the first-task request card", () => {
  it("before approval: to the project's Director, the task, what happens next", async () => {
    await render(h(ProjectActionRow, { item: create(), sessionId: "kai" }));
    expect(div.querySelector("[data-pa-project-action]")?.getAttribute("data-pa-project-action")).toBe("approvalRequired");
    expect(card()!.textContent).toContain("personal-assistants.firstTask.director");
    expect(card()!.querySelector("p")!.textContent).toBe(TASK);
    expect(card()!.querySelector("[data-first-task-pending]")!.textContent).toBe("personal-assistants.firstTask.afterApproval");
  });

  it("once queued: the request's live state, its Director and #tag; the project line reads built", async () => {
    store([req()]);
    await render(h(ProjectActionRow, { item: create(), sessionId: "kai" }));
    expect(card()!.getAttribute("data-pa-first-task")).toBe(RID);
    expect(card()!.querySelector("[data-first-task-state]")!.getAttribute("data-first-task-state")).toBe("accepted");
    expect(card()!.querySelector("[data-who]")!.getAttribute("data-who")).toBe("lead");
    expect(div.querySelector("[data-pa-project-action]")!.getAttribute("data-pa-project-action")).toBe("completed");
  });

  it("matches the request by id when the receipt has one, not another of the project's requests", async () => {
    store([req({ id: "dr-other0a1b2c3d4e5f60718293a4b5c6d", state: "completed" }), req({ state: "clarification" })]);
    await render(h(ProjectActionRow, { item: create(TASK, receipt({ state: "completed", result: { firstTaskDelivery: "queued", firstTaskRequestId: RID } })), sessionId: "kai" }));
    expect(card()!.querySelector("[data-first-task-state]")!.getAttribute("data-first-task-state")).toBe("clarification");
  });

  it("a blocked creation says the task was not sent", async () => {
    await render(h(ProjectActionRow, { item: create(TASK, receipt({ state: "blocked", reason: "workspaceExists" })), sessionId: "kai" }));
    expect(card()!.querySelector("[data-first-task-pending]")!.textContent).toBe("personal-assistants.firstTask.notSent");
  });

  it("no record of the action: the task's send is unconfirmed, not 未发送 (a resend could duplicate it); a denial is not sent", async () => {
    await render(h(ProjectActionRow, { item: create(TASK, receipt({ state: "notFound" })), sessionId: "kai" }));
    expect(card()!.querySelector("[data-first-task-pending]")!.textContent).toBe("personal-assistants.firstTask.unconfirmed");
    await render(h(ProjectActionRow, { item: create(TASK, receipt({ state: "denied" })), sessionId: "kai" }));
    expect(card()!.querySelector("[data-first-task-pending]")!.textContent).toBe("personal-assistants.firstTask.notSent");
  });

  it("without a task it stays the one project line", async () => {
    await render(h(ProjectActionRow, { item: create(""), sessionId: "kai" }));
    expect(div.querySelector("[data-pa-first-task-card]")).toBeNull();
    expect(div.querySelector("[data-pa-project-action]")).not.toBeNull();
  });
});

describe("the Director's reply line", () => {
  it("renders the compact request update line; an unreadable call falls back", async () => {
    await render(h(DirectorRespondRow, { item: respond(), sessionId: "eva" }));
    expect(div.querySelector("[data-pa-request-update]")!.textContent).toContain("Back by 8 pm.");
    await render(h(DirectorRespondRow, { item: respond({ isError: true }), sessionId: "eva" }));
    expect(div.querySelector("[data-fallback]")).not.toBeNull();
  });
});
