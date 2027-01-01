// @vitest-environment jsdom
// 个人助理 requests confirmed in the assistant's conversation (owner 2026-11-29): a pa_request_prepare / revise call is
// a card — waiting (发送 · 修改 · 取消, 以后这个项目自动发送), sent by the owner or by rule (one line, 撤回), cancelled,
// replaced by a revision — that stands outside folded tool groups and shares the Shelf's store and calls.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaRequest } from "../src/shared/personalAssistants";

const fx = vi.hoisted(() => ({
  paRequest: vi.fn(), confirm: vi.fn(), cancel: vi.fn(), refresh: vi.fn(), scopeRules: vi.fn(), saveScopeRules: vi.fn(), ask: vi.fn(),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "h", useConvSession: () => null }));
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ paRequest: fx.paRequest }) }));
vi.mock("../src/renderer/src/lib/personalAssistantStore", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/renderer/src/lib/personalAssistantStore")>();
  return { ...real, confirmRequest: fx.confirm, cancelRequest: fx.cancel, refreshRequests: fx.refresh };
});
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({
  usePaHosts: () => [{ hostId: "h", instanceId: "i1", featureSet: new Set(["personal-assistants-scope-rules-v1"]) }],
  sessionName: (_h: unknown, id: string | null) => (id === "eva" ? "Eva" : id),
  projectName: (_h: unknown, id: string) => id,
  paErrorText: (e: unknown) => String(e instanceof Error ? e.message : e),
}));
vi.mock("../src/renderer/src/modules/personal-assistants/phase1Api", () => ({ phase1: { scopeRules: fx.scopeRules, saveScopeRules: fx.saveScopeRules } }));
vi.mock("../src/renderer/src/modules/personal-assistants/shelfData", () => ({ askAssistant: fx.ask }));

const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
const { RequestToolRow } = await import("../src/renderer/src/modules/personal-assistants/RequestToolRow");
const { inlineView, isPaRequestTool, requestOfTool, requestToolStandalone, reviseText } = await import("../src/renderer/src/modules/personal-assistants/requestTool");
const { segmentEntries } = await import("../src/renderer/src/lib/workGroups");

const A = "pa-1";
const req = (over: Partial<PaRequest> = {}): PaRequest => ({
  id: "dr-1", assistantId: A, projectId: "desktop", projectRef: { instanceId: "i1", projectId: "desktop" }, outcome: "Write the release checklist", constraints: "read only",
  sourceRef: "chat", director: { sessionId: "eva", epoch: 1 }, assistantRevision: 4, state: "awaitingOwner", revision: 1, updatedAt: "2026-11-29T01:00:00Z", detail: null, ...over,
});
const call = (r: unknown, over: Record<string, unknown> = {}) => ({
  type: "mcpToolCall", id: "c1", server: "cutex", tool: "pa_request_prepare", status: "completed", arguments: {},
  result: { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: null }, ...over,
}) as never;
const assistant = { id: A, revision: 4, config: { name: "Life", profile: "claude", homeInstanceId: "i1", projectIds: ["desktop"] }, grants: { tier: "coordinator", operations: [], fullOwner: false }, coordinationProjectId: "pa-life", sessionId: "kai", enabled: true };
const live = (r: PaRequest | null) => usePa.setState({ byHost: { h: { instanceId: "i1", assistants: [assistant as never], views: {}, requests: { [A]: r ? [r] : [] }, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: 1, loading: false, error: null } } });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = async (item: unknown) => act(async () => root.render(h(RequestToolRow, { item: item as never, sessionId: "kai" })));
const kind = () => div.querySelector("[data-pa-inline]")?.getAttribute("data-pa-inline-kind");
const clickSel = async (sel: string) => act(async () => { (div.querySelector(sel) as HTMLElement).click(); });

beforeEach(() => {
  for (const f of Object.values(fx)) f.mockReset();
  fx.refresh.mockResolvedValue(undefined);
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("the call's request", () => {
  it("is read from a finished prepare / revise call; a running or refused call, or another tool, has none", () => {
    expect(requestOfTool(call(req()))).toMatchObject({ id: "dr-1", state: "awaitingOwner", revision: 1 });
    expect(requestOfTool(call(req(), { tool: "mcp__cutex__pa_request_revise", server: "claude" }))).toMatchObject({ id: "dr-1" });
    expect(requestOfTool(call(req(), { status: "inProgress" }))).toBeNull();
    expect(requestOfTool(call({ ok: false, code: "project_not_requestable" }))).toBeNull();
    expect(isPaRequestTool(call(req(), { tool: "pa_request_list" }))).toBe(false);
  });

  it("stands outside folded tool groups (the same `standalone` hook as other cards)", () => {
    const tool = (id: string, item: unknown) => ({ kind: "tool", id, turnId: "t", item }) as never;
    const cmd = (id: string) => tool(id, { type: "commandExecution", id, command: "x", status: "completed" });
    const segs = segmentEntries([cmd("a"), cmd("b"), tool("p", call(req())), cmd("c")], { standalone: requestToolStandalone });
    expect(segs.map(s => s.kind)).toEqual(["work", "entry", "work"]);
    expect(segmentEntries([cmd("a"), tool("p", call({ ok: false, code: "x" })), cmd("c")], { standalone: requestToolStandalone }).map(s => s.kind)).toEqual(["work"]);
  });
});

describe("what the card shows", () => {
  it("awaitingOwner: waiting; sent by the owner; sent by rule; cancelled; replaced by a revision with other text", () => {
    expect(inlineView(req(), null)).toMatchObject({ kind: "waiting" });
    expect(inlineView(req(), req({ state: "accepted", revision: 3 }))).toMatchObject({ kind: "sent", by: "owner" });
    expect(inlineView(req({ state: "queued" }), req({ state: "queued" }))).toMatchObject({ kind: "sent", by: "rule" });
    expect(inlineView(req(), req({ state: "cancelled", revision: 2 }))).toMatchObject({ kind: "cancelled" });
    expect(inlineView(req(), req({ outcome: "Something else", revision: 2 }))).toMatchObject({ kind: "replaced", request: { outcome: "Write the release checklist" } });
    // r303 `confirmedBy` wins over the inference: a draft that waited but went by rule, or by the owner's chat reply.
    expect(inlineView(req(), req({ state: "queued", revision: 2, confirmedBy: "rule" }))).toMatchObject({ kind: "sent", by: "rule" });
    expect(inlineView(req(), req({ state: "queued", revision: 2, confirmedBy: "ownerMessage" }))).toMatchObject({ by: "ownerMessage" });
    expect(inlineView(req({ state: "queued" }), req({ state: "queued", confirmedBy: "owner" }))).toMatchObject({ by: "owner" });
  });

  it("a waiting card offers 发送 · 修改 · 取消 and 以后这个项目自动发送; a long request folds", async () => {
    live(req({ outcome: "1\n2\n3\n4\n5\n6" }));
    await render(call(req({ outcome: "1\n2\n3\n4\n5\n6" })));
    expect(kind()).toBe("waiting");
    for (const sel of ["[data-pa-inline-send]", "[data-pa-inline-edit]", "[data-testid=pa-inline-cancel]", "[data-pa-inline-auto]", "[data-pa-inline-more]"]) expect(div.querySelector(sel), sel).toBeTruthy();
    expect(div.textContent).toContain("personal-assistants.inline.to{\"name\":\"Eva\",\"project\":\"desktop\"}");
  });

  it("sent by rule is one line with 撤回; cancelled has none", async () => {
    live(req({ state: "queued" }));
    await render(call(req({ state: "queued" })));
    expect(div.querySelector("[data-pa-inline]")?.getAttribute("data-pa-inline-by")).toBe("rule");
    expect(div.textContent).toContain("personal-assistants.inline.sentRule");
    expect(div.querySelector("[data-testid=pa-inline-withdraw]")).toBeTruthy();
    live(req({ state: "cancelled", revision: 2 }));
    await render(call(req()));
    expect(kind()).toBe("cancelled");
    expect(div.querySelector("[data-testid=pa-inline-withdraw]")).toBeNull();
  });
});

describe("r303 confirmedBy / confirmedAt", () => {
  it("the one line says the owner confirmed it in the conversation, at confirmedAt; main keeps only known values", async () => {
    live(req({ state: "queued", revision: 2, confirmedBy: "ownerMessage", confirmedAt: "2026-11-29T03:04:00Z", updatedAt: "2026-11-29T09:00:00Z" }));
    await render(call(req()));
    expect(div.querySelector("[data-pa-inline]")?.getAttribute("data-pa-inline-by")).toBe("ownerMessage");
    expect(div.textContent).toContain("personal-assistants.inline.sentOwnerMessage");
    expect(div.textContent).toContain(new Date("2026-11-29T03:04:00Z").toLocaleString("en", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }));
    const { readPaRequestReply } = await import("../src/shared/personalAssistants");
    const base = { ...req({ state: "queued", revision: 2 }) };
    expect(readPaRequestReply({ request: { ...base, confirmedBy: "rule", confirmedAt: "2026-11-29T03:04:00Z" } })).toMatchObject({ confirmedBy: "rule", confirmedAt: "2026-11-29T03:04:00Z" });
    expect(readPaRequestReply({ request: { ...base, confirmedBy: "robot" } })).not.toHaveProperty("confirmedBy");
    expect(readPaRequestReply({ request: base })).not.toHaveProperty("confirmedBy");
  });
});

describe("acting on it", () => {
  const detail = (r: PaRequest) => ({ request: r, currentDirector: { sessionId: "eva", epoch: 1 }, currentAssistantRevision: 4, projectIssue: null, needsReview: false });

  it("发送 confirms exactly what is shown with the seated Director; the card then reads 已发给 · 你确认的", async () => {
    live(req());
    fx.paRequest.mockResolvedValue(detail(req()));
    fx.confirm.mockImplementation(async () => { const r = req({ state: "queued", revision: 2 }); live(r); return r; });
    await render(call(req()));
    await clickSel("[data-pa-inline-send]");
    expect(fx.confirm).toHaveBeenCalledWith("h", A, "dr-1", { expectedRevision: 1, expectedAssistantRevision: 4, director: { sessionId: "eva", epoch: 1 } });
    expect(kind()).toBe("sent");
    expect(div.querySelector("[data-pa-inline]")?.getAttribute("data-pa-inline-by")).toBe("owner");
    expect(fx.saveScopeRules).not.toHaveBeenCalled();
  });

  it("with 以后这个项目自动发送 ticked, the project's own rule becomes 代你确认 after sending", async () => {
    live(req());
    fx.paRequest.mockResolvedValue(detail(req()));
    fx.confirm.mockImplementation(async () => { const r = req({ state: "queued", revision: 2 }); live(r); return r; });
    fx.scopeRules.mockResolvedValue({ revision: 7, rules: [], effective: [] });
    fx.saveScopeRules.mockResolvedValue({ revision: 8, rules: [], effective: [] });
    await render(call(req()));
    await clickSel("[data-pa-inline-auto] [role=switch]");
    await clickSel("[data-pa-inline-send]");
    expect(fx.saveScopeRules).toHaveBeenCalledTimes(1);
    const [, id, body] = fx.saveScopeRules.mock.calls[0]!;
    expect(id).toBe(A);
    expect(body).toMatchObject({ expectedRevision: 7, rules: [{ scope: { kind: "project", ref: { instanceId: "i1", projectId: "desktop" } }, role: "confirmForYou" }] });
  });

  it("a stale revision is not sent: the requests are read again and the card says so", async () => {
    live(req());
    fx.paRequest.mockResolvedValue(detail(req({ revision: 2 })));
    await render(call(req()));
    await clickSel("[data-pa-inline-send]");
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(fx.refresh).toHaveBeenCalledWith("h", A);
    expect(div.querySelector("[data-pa-inline-note=warn]")?.textContent).toBe("personal-assistants.inline.stale");
  });

  it("a refusal because something changed (revision_conflict) reads again and warns", async () => {
    live(req());
    fx.paRequest.mockResolvedValue(detail(req()));
    fx.confirm.mockRejectedValue(new Error("revision_conflict: the request changed"));
    await render(call(req()));
    await clickSel("[data-pa-inline-send]");
    expect(fx.refresh).toHaveBeenCalledWith("h", A);
    expect(div.querySelector("[data-pa-inline-note=warn]")?.textContent).toBe("personal-assistants.inline.stale");
  });

  it("修改 asks the assistant to redraft it in its conversation", async () => {
    live(req());
    await render(call(req()));
    await clickSel("[data-pa-inline-edit]");
    expect(fx.ask).toHaveBeenCalledWith("h", expect.objectContaining({ id: A }), reviseText("personal-assistants.shelf.editPrompt", req()));
  });
});
