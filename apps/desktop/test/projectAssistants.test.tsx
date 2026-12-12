// @vitest-environment jsdom
// 协助本项目的助理 (owner 2026-12-02; cutex r311 GET /v2/projects/{id}/assisting-personal-assistants): the reader keeps
// well-formed rows; an older host (404) means no block; the 智能体 tab's card shows name / host / online / role with (i)
// and no button acting for the Director; a failure keeps a retryable note, never an empty list.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const calls = vi.hoisted(() => ({ answer: null as unknown, fail: null as Error | null, count: 0 }));
const api = vi.hoisted(() => new Proxy({}, {
  get: (_t, key) => key === "then" ? undefined
    : key === "projectAssistingAssistants" ? () => { calls.count++; return calls.fail ? Promise.reject(calls.fail) : Promise.resolve(calls.answer); }
    : () => Promise.resolve(null),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
import { CutexApiError, personalAssistantsApi, readProjectAssistants, PERSONAL_ASSISTANTS_FEATURE } from "@cutex-desktop/cutex-client";
import { useApp } from "../src/renderer/src/store";
import { I18nProvider } from "../src/renderer/src/i18n";
import { useProjectAssistantsStore } from "../src/renderer/src/lib/projectAssistants";
import { ProjectAssistantsCard, ProjectAssistantsLine } from "../src/renderer/src/components/ProjectAssistants";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (extra: Record<string, unknown> = {}) => ({ projectId: "desktop", sessionId: "kai", displayName: "生活助理", hostId: "HOST-A", online: true, projectRole: "coordinate", requestableActions: ["sendRequest", "leaveNote"], ...extra });
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.answer = null; calls.fail = null; calls.count = 0;
  useProjectAssistantsStore.setState({ byKey: {} });
  useApp.setState({ features: new Set([PERSONAL_ASSISTANTS_FEATURE]) } as never);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useApp.setState({ features: new Set() } as never);
});
const render = async (node: React.ReactNode) => { await act(async () => root.render(h(I18nProvider, null, node))); await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); }); };

it("reads the owner view's rows and leaves malformed ones out", () => {
  expect(readProjectAssistants({ items: [
    row(),
    row({ sessionId: "w", online: null, projectRole: "confirmForYou", requestableActions: ["leaveNote", "delegate"], displayName: "" }),
    row({ projectRole: "admin" }),
    { sessionId: "x" },
  ] })).toEqual([
    { projectId: "desktop", sessionId: "kai", displayName: "生活助理", hostId: "HOST-A", online: true, projectRole: "coordinate", requestableActions: ["sendRequest", "leaveNote"] },
    { projectId: "desktop", sessionId: "w", displayName: "w", hostId: "HOST-A", online: null, projectRole: "confirmForYou", requestableActions: ["leaveNote"] },
  ]);
  expect(() => readProjectAssistants({})).toThrow();
});

it("an older host without the route is null (no block); other failures are errors", async () => {
  const client = (err: unknown) => ({ request: () => Promise.reject(err) }) as never;
  expect(await personalAssistantsApi(client(new CutexApiError(404, "not_found", "no route"))).projectAssistingAssistants("desktop")).toBeNull();
  expect(await personalAssistantsApi(client(new CutexApiError(403, "forbidden", "not the owner"))).projectAssistingAssistants("desktop")).toBeNull();
  await expect(personalAssistantsApi(client(new CutexApiError(503, "persistence_unavailable", "busy"))).projectAssistingAssistants("desktop")).rejects.toThrow();
  const ok = { request: (_m: string, path: string) => Promise.resolve(path === "/v2/projects/desktop/assisting-personal-assistants" ? { items: [row()] } : null) } as never;
  expect(await personalAssistantsApi(ok).projectAssistingAssistants("desktop")).toHaveLength(1);
});

it("the card lists each assistant read-only, with (i) saying the Director can only request or leave a note", async () => {
  calls.answer = [readProjectAssistants({ items: [row()] })[0], { ...readProjectAssistants({ items: [row()] })[0]!, sessionId: "w", displayName: "工作助理", hostId: "workstation", online: null, projectRole: "confirmForYou", requestableActions: ["leaveNote"] }];
  await render(h(ProjectAssistantsCard, { hostId: "local", projectId: "desktop" }));
  const card = host.querySelector<HTMLElement>('[data-testid="project-assistants"]')!;
  expect(card.dataset.state).toBe("ok");
  expect([...card.querySelectorAll("[data-project-assistant]")].map((r) => r.getAttribute("data-project-assistant"))).toEqual(["kai", "w"]);
  expect([...card.querySelectorAll("[data-project-assistant-role]")].map((r) => r.textContent)).toEqual(["协调", "代你确认"]);
  expect([...card.querySelectorAll("[data-online]")].map((r) => r.getAttribute("data-online"))).toEqual(["true", "unknown"]);
  expect(card.textContent).toContain("workstation");
  expect(card.querySelector("[data-project-assistant-actions]")!.textContent).toContain("发送请求、发送留言");
  expect(card.querySelector("[data-setting-info]")!.getAttribute("aria-label")).toContain("无法向其发起委托");
  // Read-only: the only button is the (i).
  expect([...card.querySelectorAll("button")].every((b) => b.hasAttribute("data-setting-info"))).toBe(true);
});

it("nothing on an older host (404) or a host without personal assistants; a failure keeps a retryable note", async () => {
  calls.answer = null;
  await render(h(ProjectAssistantsCard, { hostId: "local", projectId: "desktop" }));
  expect(host.querySelector('[data-testid="project-assistants"]')).toBeNull();
  useApp.setState({ features: new Set() } as never);
  useProjectAssistantsStore.setState({ byKey: {} });
  calls.count = 0;
  await render(h(ProjectAssistantsCard, { hostId: "local", projectId: "other" }));
  expect(host.querySelector('[data-testid="project-assistants"]')).toBeNull();
  expect(calls.count).toBe(0);
  useApp.setState({ features: new Set([PERSONAL_ASSISTANTS_FEATURE]) } as never);
  calls.fail = new Error("persistence_unavailable");
  await render(h(ProjectAssistantsCard, { hostId: "local", projectId: "failing" }));
  const error = host.querySelector('[data-testid="project-assistants-error"]')!;
  expect(error.textContent).toContain("无法加载协助此项目的个人助理。");
  expect(host.querySelector('[data-testid="project-assistants-empty"]')).toBeNull();
  calls.fail = null; calls.answer = [];
  await act(async () => error.querySelector("button")!.click());
  await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
  expect(host.querySelector('[data-testid="project-assistants-empty"]')!.textContent).toBe("暂无个人助理协助此项目");
});

it("项目视图's line names them with their role, and is absent when nobody helps", async () => {
  calls.answer = readProjectAssistants({ items: [row()] });
  await render(h(ProjectAssistantsLine, { hostId: "local", projectId: "desktop" }));
  expect(host.querySelector('[data-testid="project-view-assistants"]')!.textContent).toContain("生活助理· 协调");
  useProjectAssistantsStore.setState({ byKey: {} });
  calls.answer = [];
  await render(h(ProjectAssistantsLine, { hostId: "local", projectId: "empty" }));
  expect(host.querySelector('[data-testid="project-view-assistants"]')).toBeNull();
});
