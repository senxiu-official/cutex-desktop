// @vitest-environment jsdom
// Host project workspace root (cutex project-workspace-root, owner 2026-12-06, delegation b563ac):
// - main forwards GET / PUT /v2/settings/project-workspace-root ({root} or {root: null} = default);
// - PA create carries the optional projectCreation policy (validated like the PATCH change);
// - an approval for a new folder under the host root (hostRootNew) reads like the older managedRootNew;
// - 主机 → 新项目: hidden without the capability, the effective root shown, the owner changes it with the host's folder
//   picker or restores the default, a refusal shows cutex's message with its code, others see it read-only.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  features: new Set<string>(["project-workspace-root"]),
  configured: null as string | null,
  owner: true,
  fail: null as string | null,
  puts: [] as (string | null)[],
}));
const pick = vi.hoisted(() => vi.fn());
const DEFAULT = "/home/sam/.cutex-project-workspaces";
vi.mock("../src/renderer/src/bridge", () => ({
  apiFor: () => ({
    projectWorkspaceRoot: async () => ({ root: env.configured ?? DEFAULT, configuredRoot: env.configured }),
    setProjectWorkspaceRoot: async (root: string | null) => {
      env.puts.push(root);
      if (env.fail) throw new Error(env.fail);
      env.configured = root;
      return { root: env.configured ?? DEFAULT, configuredRoot: env.configured };
    },
  }),
}));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  const useApp = create(() => ({ hosts: { hosts: [{ id: "a", conn: { epoch: 1 } }] } }));
  return { useApp, featuresOf: () => env.features };
});
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ folderDialog: pick }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useHostAccess: () => ({ isOwner: env.owner }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ title, id, children }: { title: string; id?: string; children: ReactNode }) => h("section", { id }, h("h3", null, title), children),
  SettingRow: ({ label, hint, info, reset, children, readOnly }: { label: string; hint: ReactNode; info: ReactNode; reset: ReactNode; children: ReactNode; readOnly?: boolean }) =>
    h("div", { "data-row": label, "data-read-only": readOnly ? "" : undefined }, h("span", { "data-info": "" }, info), h("span", { "data-hint": "" }, hint), reset, children),
  ResetButton: ({ disabled, onClick }: { disabled?: boolean; onClick(): void }) => h("button", { "data-reset": "", disabled, onClick }, "reset"),
  Button: ({ disabled, onClick, children }: { disabled?: boolean; onClick(): void; children: ReactNode }) => h("button", { "data-change": "", disabled, onClick }, children),
}));

const { ProjectRootSection } = await import("../src/renderer/src/components/settings/ProjectRootSection");
const { readProjectRoot } = await import("../src/renderer/src/lib/projectWorkspaceRoot");
const { DaemonService } = await import("../src/main/daemon");
const { paCreateBody } = await import("../src/shared/personalAssistants");
const { readCreationCard } = await import("../src/renderer/src/lib/paProjectCreation");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, node: HTMLDivElement;
const $ = (sel: string) => node.querySelector<HTMLElement>(sel);
const settle = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async () => { await act(async () => root.render(h(ProjectRootSection, { hostId: "a" }))); await settle(); };
beforeEach(() => {
  env.features = new Set(["project-workspace-root"]);
  env.configured = null; env.owner = true; env.fail = null; env.puts = [];
  pick.mockReset();
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); });

describe("main bridge", () => {
  it("GET and PUT /v2/settings/project-workspace-root; null restores the default; an empty root is refused", async () => {
    const request = vi.fn(async () => ({ root: DEFAULT, configuredRoot: null }));
    const self = { requireClient: () => ({ request }) } as unknown as InstanceType<typeof DaemonService>;
    await DaemonService.prototype.projectWorkspaceRoot.call(self);
    await DaemonService.prototype.setProjectWorkspaceRoot.call(self, "/srv/projects");
    await DaemonService.prototype.setProjectWorkspaceRoot.call(self, null);
    expect(request.mock.calls).toEqual([
      ["GET", "/v2/settings/project-workspace-root"],
      ["PUT", "/v2/settings/project-workspace-root", { body: { root: "/srv/projects" } }],
      ["PUT", "/v2/settings/project-workspace-root", { body: { root: null } }],
    ]);
    expect(() => DaemonService.prototype.setProjectWorkspaceRoot.call(self, "  ")).toThrow();
  });
  it("reads the reply defensively", () => {
    expect(readProjectRoot({ root: DEFAULT, configuredRoot: null })).toEqual({ root: DEFAULT, configuredRoot: null });
    expect(readProjectRoot({ root: "/x", configuredRoot: "/x" })).toEqual({ root: "/x", configuredRoot: "/x" });
    expect(readProjectRoot({ root: "" })).toBeNull();
    expect(readProjectRoot(null)).toBeNull();
  });
});

describe("PA create carries the policy", () => {
  const base = { actionId: "act-1", config: { name: "Life", profile: "omega", homeInstanceId: "inst", projectIds: [] } };
  it("projectCreation is sent as given; omitted stays omitted; a malformed one is refused", () => {
    const policy = { autoConfirm: false, allowedWorkspaceRoots: [DEFAULT, "/srv/p"], defaultProjectRoot: null };
    expect(paCreateBody({ ...base, projectCreation: policy }).projectCreation).toEqual(policy);
    expect(paCreateBody(base)).not.toHaveProperty("projectCreation");
    expect(() => paCreateBody({ ...base, projectCreation: { autoConfirm: false, allowedWorkspaceRoots: ["/a", "/a"] } })).toThrow();
    expect(() => paCreateBody({ ...base, projectCreation: { autoConfirm: "no", allowedWorkspaceRoots: [] } as never })).toThrow();
  });
});

describe("approval cards for a new folder under the host root", () => {
  it("hostRootNew: the parent is the existing root, else the host root", () => {
    const record = (workspace: Record<string, unknown>) => ({
      approvalId: "apr-1", kind: "personal_assistant_project_creation", requestSha256: "ab".repeat(32), state: "pending",
      details: { assistantId: "pa-1", actionId: "act-1", projectRef: { instanceId: "i", projectId: "p" }, workspacePath: `${DEFAULT}/ledger`, createsDirectory: true, proposal: { presentation: { display_name: "Ledger" }, workspace, director: {}, firstTask: null } },
    }) as never;
    expect(readCreationCard(record({ kind: "hostRootNew", root: DEFAULT, directoryName: "ledger" }))!.proposal).toMatchObject({ workspaceKind: "hostRootNew", directoryName: "ledger", parentPath: DEFAULT });
    expect(readCreationCard(record({ kind: "hostRootNew", root: DEFAULT, directoryName: "ledger", existingRoot: { path: "/srv/root", identity: "r" } }))!.proposal.parentPath).toBe("/srv/root");
  });
});

describe("主机 → 新项目", () => {
  it("hidden without the capability", async () => {
    env.features = new Set();
    await render();
    expect(node.innerHTML).toBe("");
  });

  it("shows the effective root (default); the owner picks another folder; 恢复默认 sends null", async () => {
    await render();
    expect($("[data-project-root]")!.dataset.projectRoot).toBe(DEFAULT);
    expect($("[data-hint]")!.textContent).toBe("shell.access.projectRoot.default");
    expect($("[data-info]")!.textContent).toBe("shell.access.projectRoot.help");
    expect(($("[data-reset]") as HTMLButtonElement).disabled).toBe(true);
    pick.mockResolvedValue("/srv/projects");
    await act(async () => $("[data-change]")!.click());
    await settle();
    expect(pick).toHaveBeenCalledWith(DEFAULT, "a");
    expect(env.puts).toEqual(["/srv/projects"]);
    expect($("[data-project-root]")!.dataset.projectRoot).toBe("/srv/projects");
    expect($("[data-hint]")!.textContent).toBe("shell.access.projectRoot.custom");
    await act(async () => ($("[data-reset]") as HTMLButtonElement).click());
    await settle();
    expect(env.puts).toEqual(["/srv/projects", null]);
    expect($("[data-project-root]")!.dataset.projectRoot).toBe(DEFAULT);
  });

  it("a cancelled pick or the same folder sends nothing", async () => {
    await render();
    pick.mockResolvedValue(null);
    await act(async () => $("[data-change]")!.click());
    pick.mockResolvedValue(DEFAULT);
    await act(async () => $("[data-change]")!.click());
    await settle();
    expect(env.puts).toEqual([]);
  });

  it("a network location (cutex project_workspace_root_network) is refused in words with its code", async () => {
    await render();
    env.fail = "400 project_workspace_root_network: project workspace root must be on a local disk, not a network location";
    pick.mockResolvedValue("//nas/projects");
    await act(async () => $("[data-change]")!.click());
    await settle();
    expect($("[data-project-root]")!.dataset.projectRoot).toBe(DEFAULT);
    const line = $("[data-project-root-error]")!;
    expect(line.dataset.projectRootError).toBe("project_workspace_root_network");
    expect(line.textContent).toContain("shell.access.projectRoot.network");
    expect(line.textContent).toContain("project_workspace_root_network");
    expect(line.textContent).not.toContain("saveFailed");
  });

  it("the network refusal and the (i) hint have words in zh-CN, en and zh-Hant-CN", async () => {
    const zh = (await import("../src/renderer/src/modules/shell/i18n")).zhCN as Record<string, string>;
    const en = (await import("../src/renderer/src/modules/shell/i18n.en")).en as Record<string, string>;
    const { zhHantCN } = await import("../src/renderer/src/i18n/zh-Hant-CN");
    expect(zh["shell.access.projectRoot.network"]).toBe("不能用网络位置做项目根，请选本机硬盘上的文件夹");
    expect(en["shell.access.projectRoot.network"]).toBeTruthy();
    expect((zhHantCN as Record<string, string>)["shell.access.projectRoot.network"]).toBeTruthy();
    expect(zh["shell.access.projectRoot.help"]).toContain("网络位置");
    expect(en["shell.access.projectRoot.help"]).toContain("network location");
  });

  it("a refusal keeps the shown root and gives cutex's message with its code", async () => {
    await render();
    env.fail = "400 project_workspace_root_inside_cutex_home: root must be outside the cutex home";
    pick.mockResolvedValue("/home/sam/.cutex/projects");
    await act(async () => $("[data-change]")!.click());
    await settle();
    expect($("[data-project-root]")!.dataset.projectRoot).toBe(DEFAULT);
    const line = $("[data-project-root-error]")!;
    expect(line.dataset.projectRootError).toBe("project_workspace_root_inside_cutex_home");
    expect(line.textContent).toContain("shell.access.projectRoot.insideHome");
    expect(line.textContent).toContain("project_workspace_root_inside_cutex_home");
    // Another refusal: cutex's message as sent (its code in it).
    env.fail = "500 settings_store_unavailable: try again";
    pick.mockResolvedValue("/srv/elsewhere");
    await act(async () => $("[data-change]")!.click());
    await settle();
    expect($("[data-project-root-error]")!.textContent).toBe("shell.access.projectRoot.saveFailed" + JSON.stringify({ error: "500 settings_store_unavailable: try again" }));
  });

  it("someone else sees it read-only: no change button, reset disabled", async () => {
    env.owner = false;
    env.configured = "/srv/projects";
    await render();
    expect($("[data-row]")!.hasAttribute("data-read-only")).toBe(true);
    expect($("[data-change]")).toBeNull();
    expect(($("[data-reset]") as HTMLButtonElement).disabled).toBe(true);
    expect($("[data-project-root]")!.dataset.projectRoot).toBe("/srv/projects");
  });
});
