// @vitest-environment jsdom
// 个人助理 on r301 project-scope hosts (nextup-delivery-study 2026-11-28):
// (a) a new assistant is created with no static projects and the picked ones are saved after it as scope exceptions;
//     the settings form only renames (`kind: "name"`), never rewriting the dynamic scope;
// (b) `cutex/schedules/changed` reads every assistant's agenda on that host again, not only the event's target;
// (c) a cached scope read (`scopeRefreshPending`) is shown as the last saved result while cutex recalculates;
//     the r302 project-actions page reader stays bounded and gated off.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaAssistant, PaView } from "../src/shared/personalAssistants";
import type { PaProjectScope } from "../src/shared/personalAssistantsPhase1";

const calls: { method: string; args: unknown[] }[] = [];
const toasts: string[] = [];
let scopeReply: () => Promise<PaProjectScope>;
let created: PaAssistant;
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/hostLists", () => {
  const record = (method: string, reply: (...args: unknown[]) => unknown) => (...args: unknown[]) => (calls.push({ method, args }), Promise.resolve(reply(...args)));
  return {
    hostApi: () => ({
      listProfiles: () => Promise.resolve({ defaultProfile: "claude", profiles: [{ name: "claude", cliKind: "claude", authKind: "none", model: "sonnet" }] }),
      paCreate: record("paCreate", () => ({ assistant: created, overlaps: [], moreOverlaps: false })),
      paUpdate: record("paUpdate", () => ({ assistant: { ...created, revision: created.revision + 1 }, overlaps: [], moreOverlaps: false })),
      paProjectScope: (...args: unknown[]) => (calls.push({ method: "paProjectScope", args }), scopeReply()),
      paProjectScopeSave: record("paProjectScopeSave", () => scope()),
      paGet: () => Promise.reject(new Error("not in this test")),
    }),
    hostDataNow: () => ({ features: new Set(["personal-assistants-project-scope-v1"]) }),
    openHostAgent: () => Promise.resolve(),
  };
});
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { toast: (text: string) => toasts.push(text) } } }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { AssistantSettings, CreateAssistant } from "../src/renderer/src/modules/personal-assistants/AssistantForm";
import { ProjectScopeCard } from "../src/renderer/src/modules/personal-assistants/ProjectScopeCard";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";
import { onSchedulesChanged, usePa } from "../src/renderer/src/lib/personalAssistantStore";
import { PA_PROJECT_ADMIN_FEATURE, PA_PROJECT_SCOPE_FEATURE, paProjectActionsQuery, readPaProjectActions, readPaProjectScope } from "../src/shared/personalAssistantsPhase1";
import { phase1 } from "../src/renderer/src/modules/personal-assistants/phase1Api";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ref = (projectId: string) => ({ instanceId: "inst-a", projectId });
const project = (id: string) => ({ project_id: id, presentation: { display_name: id }, director_name: null, director_cutex_session_id: null });
const host = (scopeHost: boolean): PaHost => ({
  hostId: "a", look: null, label: "EVA", online: true, instanceId: "inst-a", supported: true,
  features: { recurring: true, qualifiedRefs: true, ownerViews: true, crossHost: false, readiness: false },
  featureSet: new Set(scopeHost ? [PA_PROJECT_SCOPE_FEATURE] : []),
  projects: [project("desktop"), project("waveline")], names: new Map(),
}) as unknown as PaHost;
const assistant = (extra: Partial<PaAssistant> = {}): PaAssistant => ({
  id: "pa-1", revision: 3, enabled: true, sessionId: "pa-s", coordinationProjectId: null,
  grants: { tier: "coordinator", operations: [], fullOwner: false },
  config: { name: "生活助理", profile: "omega", homeInstanceId: "inst-a", projectIds: ["desktop"], projectRefs: [ref("desktop")] },
  ...extra,
}) as PaAssistant;
const scope = (extra: Partial<PaProjectScope> = {}): PaProjectScope => ({
  revision: 1, rules: [], include: [], exclude: [ref("waveline")], effective: [], nextCursor: null, ready: true, reason: null, unresolvedGroups: [], scopeRefreshPending: false, ...extra,
});
const view = (a: PaAssistant): PaView => ({ assistant: a, overlaps: [], moreOverlaps: false }) as unknown as PaView;

let container: HTMLDivElement;
let root: Root;
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async (node: ReturnType<typeof h>) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await settle();
};
const click = async (el: HTMLElement) => { await act(async () => el.click()); await settle(); };
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.length = 0;
  toasts.length = 0;
  created = assistant({ id: "pa-new", revision: 1, config: { name: "小葵", profile: "omega", homeInstanceId: "inst-a", projectIds: [], projectRefs: [] } });
  scopeReply = () => Promise.resolve(scope());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function createWithProjects(scopeHost: boolean) {
  await render(h(CreateAssistant, { hosts: [host(scopeHost)], onCreated: () => {} }));
  await type(container.querySelector("input")!, "小葵");
  await click($('[data-pa-picker-project="desktop"] [role="checkbox"]')!);
  await click($('[data-pa-picker-project="waveline"] [role="checkbox"]')!);
  await click(button("创建"));
}

describe("(a) create and settings on a project-scope host", () => {
  it("creates with no static projects, then saves the picked ones as exceptions (总是包含) at the read revision", async () => {
    await createWithProjects(true);
    expect(calls.map((c) => c.method)).toEqual(["paCreate", "paProjectScope", "paProjectScopeSave"]);
    const body = calls[0]!.args[0] as { config: { projectIds: string[]; projectRefs: unknown[] } };
    expect(body.config.projectIds).toEqual([]);
    expect(body.config.projectRefs).toEqual([]);
    const [id, save] = calls[2]!.args as [string, { expectedRevision: number; include: unknown[]; exclude: unknown[]; rules: unknown[]; actionId: string }];
    expect(id).toBe("pa-new");
    expect(save).toMatchObject({ expectedRevision: 1, rules: [], include: [ref("desktop"), ref("waveline")], exclude: [] });
    expect(save.actionId).toMatch(/project-scope/);
    expect(toasts).toEqual([]);
  });

  it("an older host keeps the static list in create and never asks for the scope", async () => {
    await createWithProjects(false);
    expect(calls.map((c) => c.method)).toEqual(["paCreate"]);
    expect((calls[0]!.args[0] as { config: { projectRefs: unknown[] } }).config.projectRefs).toEqual([ref("desktop"), ref("waveline")]);
  });

  it("a failed scope save still finishes the create and says where to set the projects", async () => {
    scopeReply = () => Promise.reject(new Error("unavailable: busy"));
    let opened = "";
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: (_h: string, id: string) => (opened = id) }));
    await type(container.querySelector("input")!, "小葵");
    await click($('[data-pa-picker-project="desktop"] [role="checkbox"]')!);
    await click(button("创建"));
    expect(opened).toBe("pa-new");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toContain("权限 › 项目范围");
  });

  it("the settings form only renames there (kind: name)", async () => {
    await render(h(AssistantSettings, { hostId: "a", view: view(assistant()), hosts: [host(true)], readOnly: false }));
    await type(container.querySelector("input")!, "小爱");
    await click(button("保存"));
    const change = (calls.find((c) => c.method === "paUpdate")!.args[1] as { change: unknown }).change;
    expect(change).toEqual({ kind: "name", name: "小爱" });
  });
});

describe("(b) schedules/changed", () => {
  it("ticks the agenda of every assistant of that host, and nothing on a host not loaded", () => {
    usePa.setState({ byHost: { a: { assistants: [assistant(), assistant({ id: "pa-2" })], ticks: { "pa-1": { agenda: 2 } }, loadedAt: 1 } as never } });
    onSchedulesChanged("a");
    const ticks = usePa.getState().byHost.a!.ticks;
    expect(ticks["pa-1"]).toMatchObject({ agenda: 3 });
    expect(ticks["pa-2"]).toMatchObject({ agenda: 1 });
    onSchedulesChanged("b");
    expect(usePa.getState().byHost.b).toBeUndefined();
  });
});

describe("(c) scopeRefreshPending and r302 project actions", () => {
  it("parses the flag (absent = false)", () => {
    expect(readPaProjectScope({ revision: 1, rules: [], include: [], exclude: [], effective: [], scopeRefreshPending: true }).scopeRefreshPending).toBe(true);
    expect(readPaProjectScope({ revision: 1, rules: [], include: [], exclude: [], effective: [] }).scopeRefreshPending).toBe(false);
    expect(readPaProjectScope({ revision: 1, rules: [], include: [], exclude: [], effective: [], scopeRefreshPending: "yes" }).scopeRefreshPending).toBe(false);
  });

  it("keeps the project scope read failure after a conflict and refreshes without saving again", async () => {
    const save = vi.spyOn(phase1, "saveProjectScope").mockRejectedValueOnce(new Error("revision_conflict: another editor"));
    try {
      await render(h(ProjectScopeCard, { hostId: "a", view: view(assistant()), hosts: [host(true)], readOnly: false }));
      await click($('[data-pa-pscope-exceptions] button[aria-label="移除"]')!);
      scopeReply = async () => { throw new Error("scope unavailable"); };
      await click(button("保存"));
      expect($('[role="alert"]')?.textContent).toContain("scope unavailable");
      expect(container.textContent).not.toContain("已读取最新内容");
      scopeReply = async () => scope({ revision: 2 });
      await click(button("刷新"));
      expect(container.textContent).toContain("已读取最新内容");
      expect(save).toHaveBeenCalledOnce();
    } finally {
      save.mockRestore();
    }
  });

  it("the card says it shows the last saved result, and reads once more a little later", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let n = 0;
      scopeReply = () => Promise.resolve(scope({ scopeRefreshPending: n++ === 0 }));
      await render(h(ProjectScopeCard, { hostId: "a", view: view(assistant()), hosts: [host(true)], readOnly: false }));
      expect($("[data-pa-pscope-refreshing]")?.textContent).toContain("上次保存的结果");
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      await settle();
      expect(calls.filter((c) => c.method === "paProjectScope")).toHaveLength(2);
      expect($("[data-pa-pscope-refreshing]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("project actions: bounded pages, and no request on a host without project admin", async () => {
    expect(paProjectActionsQuery(null)).toEqual({ limit: "100" });
    expect(paProjectActionsQuery("c2", 20)).toEqual({ cursor: "c2", limit: "20" });
    expect(() => paProjectActionsQuery(null, 101)).toThrow();
    const page = readPaProjectActions({
      items: [{ schema: "cutex.personal-assistant-project-action.v1", state: "completed", assistantId: "pa-1", actor: { assistantId: "pa-1", cutexSessionId: "pa-s", assistantRevision: 4 }, actionId: "act-1", projectRef: ref("desktop"), operation: "createHelper", result: { sessionId: "h1" }, committedAt: "2026-11-28T01:00:00Z" }],
      nextCursor: null,
    });
    expect(page.items[0]).toMatchObject({ actionId: "act-1", operation: "createHelper", projectRef: ref("desktop"), actor: { assistantRevision: 4 } });
    expect(() => readPaProjectActions({ items: Array.from({ length: 101 }, () => ({})), nextCursor: null })).toThrow();
    expect(await phase1.projectActions("a", new Set([PA_PROJECT_SCOPE_FEATURE]), "pa-1", null)).toBeNull();
    expect(PA_PROJECT_ADMIN_FEATURE).toBe("personal-assistants-project-admin-v1");
  });
});
