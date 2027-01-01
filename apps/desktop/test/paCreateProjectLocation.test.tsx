// @vitest-environment jsdom
// 创建个人助理 → 新项目位置 (owner 2026-12-06, delegation b563ac): on hosts with project creation the form shows the
// policy rows of 设置 → 建项目, prefilled with the host's project workspace root. project-workspace-root hosts get the
// policy with the create request; others get it right after create when the owner changed it (a failure is said, the
// assistant is kept). Hosts without project creation show no rows and send nothing.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: { method: string; args: unknown[] }[] = [];
const env = vi.hoisted(() => ({
  root: { supported: true, view: { root: "/home/sam/.cutex-project-workspaces", configuredRoot: null } as { root: string; configuredRoot: string | null } | null },
  updateFails: false,
}));
const toast = vi.hoisted(() => vi.fn());
const pick = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/modules/app", async (orig) => {
  const real = await orig<{ services: { ui: object } }>();
  return { ...real, services: new Proxy(real.services, { get: (t, k) => (k === "ui" ? new Proxy((t as { ui: object }).ui, { get: (u, m) => (m === "toast" ? toast : (u as Record<string | symbol, unknown>)[m]) }) : (t as Record<string | symbol, unknown>)[k]) }) };
});
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/contextMenu", async (orig) => ({ ...(await orig<object>()), folderDialog: pick }));
vi.mock("../src/renderer/src/lib/projectWorkspaceRoot", () => ({
  useProjectWorkspaceRoot: (hostId: string | null) => ({ supported: !!hostId && env.root.supported, view: hostId && env.root.supported ? env.root.view : null, loaded: true, error: null, busy: false, save: async () => true }),
}));
const assistant = { id: "pa-new", revision: 2, enabled: true, sessionId: "pa-s", coordinationProjectId: null, grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "生活助理", profile: "omega", homeInstanceId: "inst-a", projectIds: [] } };
const reply = { assistant, overlaps: [], moreOverlaps: false };
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({
    listProfiles: () => Promise.resolve({ defaultProfile: "omega", profiles: [{ name: "omega", cliKind: "codex", authKind: "chatgpt", model: "gpt" }] }),
    paCreateOptions: () => Promise.resolve({ homeInstanceId: "inst-a", profiles: [{ id: "1", name: "omega", runtime: "codex", eligible: true, reason: null, runtimePin: null }], capabilities: {}, observedAt: "2026-12-06T00:00:00Z", hostTimezone: "UTC" }),
    paCreate: (...args: unknown[]) => (calls.push({ method: "paCreate", args }), Promise.resolve(structuredClone(reply))),
    paUpdate: (...args: unknown[]) => (calls.push({ method: "paUpdate", args }), env.updateFails ? Promise.reject(new Error("invalid_workspace_root: workspace root does not exist")) : Promise.resolve(structuredClone(reply))),
  }),
  openHostAgent: () => Promise.resolve(),
}));

import { I18nProvider } from "../src/renderer/src/i18n";
import { CreateAssistant } from "../src/renderer/src/modules/personal-assistants/AssistantForm";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = "/home/sam/.cutex-project-workspaces";
const host = (features: string[] = ["personal-assistants-project-creation-v1"]): PaHost => ({
  hostId: "a", look: null, label: "EVA", online: true, instanceId: "inst-a", supported: true, featureSet: new Set(features),
  features: { recurring: true, qualifiedRefs: true, ownerViews: true, crossHost: false, readiness: true }, projects: [], names: new Map(),
}) as unknown as PaHost;

let container: HTMLDivElement;
let root: Root;
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async (hosts: PaHost[]) => {
  await act(async () => root.render(h(I18nProvider, null, h(CreateAssistant, { hosts, onCreated: () => {} }))));
  await settle();
};
const typeName = (text: string) => act(() => {
  const input = container.querySelector<HTMLInputElement>("input[type=text], input:not([type])")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const create = async () => {
  typeName("生活助理");
  await act(async () => button("创建").click());
  await settle();
};
const sent = () => calls.find((c) => c.method === "paCreate")?.args[0] as Record<string, unknown> | undefined;
const updates = () => calls.filter((c) => c.method === "paUpdate");

beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.length = 0;
  env.root = { supported: true, view: { root: ROOT, configuredRoot: null } };
  env.updateFails = false;
  toast.mockReset();
  pick.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("新项目位置 in the create form", () => {
  it("project-workspace-root: prefilled with the host's root and sent with the create request", async () => {
    await render([host()]);
    expect($("[data-pa-create-policy]")!.dataset.paCreatePolicy).toBe("atCreate");
    expect([...container.querySelectorAll<HTMLElement>("[data-pa-creation-root]")].map((r) => r.dataset.paCreationRoot)).toEqual([ROOT]);
    // The default choice names the host's root.
    expect(container.textContent).toContain(`主机默认（${ROOT}）`);
    await create();
    expect(sent()!.projectCreation).toEqual({ autoConfirm: false, allowedWorkspaceRoots: [ROOT], defaultProjectRoot: null });
    expect(updates()).toEqual([]);
  });

  it("project-workspace-root: an added folder is picked from the host root and sent at create", async () => {
    await render([host()]);
    pick.mockResolvedValue("/srv/projects");
    await act(async () => button("添加位置").click());
    expect(pick).toHaveBeenCalledWith(ROOT, "a");
    await create();
    expect((sent()!.projectCreation as { allowedWorkspaceRoots: string[] }).allowedWorkspaceRoots).toEqual([ROOT, "/srv/projects"]);
  });

  it("older host (no project-workspace-root): unchanged sends nothing; a change is saved right after create", async () => {
    env.root = { supported: false, view: null };
    await render([host()]);
    expect($("[data-pa-create-policy]")!.dataset.paCreatePolicy).toBe("after");
    expect(container.querySelectorAll("[data-pa-creation-root]").length).toBe(0);
    await create();
    expect(sent()).not.toHaveProperty("projectCreation");
    expect(updates()).toEqual([]);

    act(() => root.unmount());
    calls.length = 0;
    root = createRoot(container);
    await render([host()]);
    pick.mockResolvedValue("D:\\Projects");
    await act(async () => button("添加位置").click());
    await create();
    expect(sent()).not.toHaveProperty("projectCreation");
    expect(updates()).toHaveLength(1);
    expect(updates()[0]!.args[0]).toBe("pa-new");
    expect((updates()[0]!.args[1] as { change: unknown; expectedRevision: number })).toMatchObject({ expectedRevision: 2, change: { kind: "projectCreation", policy: { autoConfirm: false, allowedWorkspaceRoots: ["D:\\Projects"], defaultProjectRoot: null } } });
    expect(toast).not.toHaveBeenCalled();
  });

  it("older host: a failed save after create is said (the assistant is kept, the code shown)", async () => {
    env.root = { supported: false, view: null };
    env.updateFails = true;
    const created = vi.fn();
    await act(async () => root.render(h(I18nProvider, null, h(CreateAssistant, { hosts: [host()], onCreated: created }))));
    await settle();
    pick.mockResolvedValue("D:\\Projects");
    await act(async () => button("添加位置").click());
    await create();
    expect(updates()).toHaveLength(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(String(toast.mock.calls[0]![0])).toContain("新项目位置没有保存");
    expect(created).toHaveBeenCalledWith("a", "pa-new");
  });

  it("a host without project creation shows no rows and sends no policy", async () => {
    await render([host([])]);
    expect($("[data-pa-create-policy]")).toBeNull();
    await create();
    expect(sent()).toBeDefined();
    expect(sent()).not.toHaveProperty("projectCreation");
  });
});
