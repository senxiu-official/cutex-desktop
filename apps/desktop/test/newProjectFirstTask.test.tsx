// @vitest-environment jsdom
// 新建项目 from 开始使用 (onboarding A): a new Director by default, its account and model on the page, and the optional
// 第一项任务 sent as its first message once it runs (owner 2026-12-09 P0-1, desktop version; P1-6 replaces it later).
import { act, createElement as h, createContext, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireHostReset } from "../src/renderer/src/lib/hostSwitch";
import type { ProfileItem } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({
  state: {} as Record<string, any>, sidebar: null as any, api: null as any, features: new Set<string>(), profiles: null as any,
  opened: [] as unknown[], mutations: [] as any[], calls: [] as string[], failSubmit: 0, failCreate: 0,
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: (s: any) => unknown) => select(fx.state), { getState: () => fx.state, subscribe: () => () => {}, setState: () => {} }), sidebarOf: () => fx.sidebar, featuresOf: () => fx.features, hostApi: () => fx.api }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => fx.api, bridge: { on: () => () => {} }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  TargetHostContext: createContext(null), useTargetHostId: () => "local", useTargetIsFocus: () => true, useTargetIsRemote: () => false,
  useTargetApi: () => fx.api, useTargetFeatures: () => fx.features, useTargetSidebar: () => fx.sidebar,
}));
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({ ...(await original<object>()), cachedProfileList: () => fx.profiles, loadProfileList: async () => fx.profiles, onProfileListChange: () => () => {} }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ focus: "local", hostsInScope: [{ id: "local" }], host: () => null }), useHostData: () => ({ services: [] }) }));
vi.mock("../src/renderer/src/lib/useCreateHost", () => ({ useCreateHost: () => ({ hostId: "local", mode: "none", look: { label: "EVA", indicator: { status: "online" } }, setHostId: () => {} }), rememberCreateHost: vi.fn() }));
vi.mock("../src/renderer/src/lib/modelDisplay", async (original) => ({ ...(await original<object>()), useModelName: () => (id: string) => id }));
vi.mock("../src/renderer/src/lib/hostHome", () => ({ useHostHomeOf: () => "/home/me" }));
vi.mock("../src/renderer/src/lib/projectIconSync", () => ({ setProjectIconOn: vi.fn(), useProjectIconDraft: () => [null, () => {}], useProjectIcons: () => ({}) }));
vi.mock("../src/renderer/src/lib/prefs", async (original) => ({ ...(await original<object>()), useUiPrefs: () => ({ projectIcons: {}, projectRemarks: {} }) }));
vi.mock("../src/renderer/src/lib/remoteMode", () => ({ pickDirectory: vi.fn(), useFolderPickBlocked: () => false, folderPickBlockedOn: () => false }));
vi.mock("../src/renderer/src/lib/useArchivedAgents", () => ({ useArchivedAgents: () => {} }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: { openPage: vi.fn(), openSettings: vi.fn() } } }));
vi.mock("../src/renderer/src/modules/projects/projectNav", () => ({ openProject: (...args: unknown[]) => fx.opened.push(["project", ...args]), openProjectFollow: vi.fn() }));
vi.mock("../src/renderer/src/modules/projects/useProjectFacts", () => ({ useProjectFacts: () => [] }));
vi.mock("../src/renderer/src/components/Page", () => ({ PageBody: ({ children }: { children: ReactNode }) => h("div", null, children), PageSections: ({ children }: { children: ReactNode }) => h("div", null, children), PageFill: ({ children }: { children: ReactNode }) => h("div", null, children) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  FormFields: ({ children }: any) => children, ScopeBaseline: ({ children }: any) => children, SettingsGroup: ({ children }: any) => children, InfoTip: () => null, Loading: () => null, Toggle: () => null, Banner: () => null,
  Button: ({ children, onClick }: any) => h("button", { onClick }, children),
  SettingRow: ({ children, label, hint }: any) => h("div", { "data-row": label }, children, hint ? h("small", null, hint) : null),
  Section: ({ children, actions }: any) => h("section", null, actions, children),
  Select: ({ value, options, onChange, disabled, label }: any) => h("select", { "aria-label": label, value, disabled, onChange: (e: any) => onChange(e.target.value) }, options.map((o: any) => h("option", { key: o.value, value: o.value, disabled: o.disabled }, o.label))),
  TextInput: ({ value, onChange, label, disabled }: any) => h("input", { "aria-label": label, value, disabled, onChange: (e: any) => onChange(e.target.value) }),
  TextArea: ({ value, onChange, label, disabled }: any) => h("textarea", { "aria-label": label, value, disabled, onChange: (e: any) => onChange(e.target.value) }),
  ErrorNote: ({ children }: any) => h("p", { role: "alert" }, children),
}));
vi.mock("../src/renderer/src/components/ReasonButton", () => ({ ReasonButton: ({ children, reason, onClick, disabled, ...rest }: any) => h("button", { ...rest, "data-reason": reason || "", onClick: () => !reason && !disabled && onClick() }, children) }));
vi.mock("../src/renderer/src/components/ProjectColorPicker", () => ({ ProjectColorButton: () => null }));
vi.mock("../src/renderer/src/components/ProjectIconPicker", () => ({ ProjectIconPicker: () => null }));
vi.mock("../src/renderer/src/components/BadgeTextInput", () => ({ BadgeTextInput: () => null }));
vi.mock("../src/renderer/src/components/HostPicker", () => ({ HostPicker: () => null }));
vi.mock("../src/renderer/src/components/ProjectNameHint", () => ({ ProjectNameHint: () => null, projectNameState: (_: unknown, name: string) => ({ match: { kind: "none" }, id: name.toLowerCase() || "p" }) }));

const { ProjectsPage } = await import("../src/renderer/src/modules/projects/ProjectsPage");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const profile = (name: string, extra: Partial<ProfileItem> = {}) => ({ id: name, name, cliKind: "codex", authKind: "chatgpt", authPresent: true, model: "gpt-x", isDefault: false, ...extra }) as unknown as ProfileItem;

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  fx.features = new Set(["project-optional-director", "project-create-workspace-root"]);
  fx.sidebar = { active: [], retired: [], hostRows: {}, projects: { projects: [] } };
  fx.profiles = { defaultProfile: "omega", profiles: [profile("omega"), profile("sigma")] };
  fx.opened = []; fx.mutations = []; fx.calls = []; fx.failSubmit = 0; fx.failCreate = 0;
  fx.api = {
    sidebar: async () => ({ ...fx.sidebar, projects: { projects: fx.mutations.filter((m) => m.kind === "create_project").map((m) => ({ project_id: m.id, authority_epoch: 1, project_revision: 1 })) } }),
    projectMutation: vi.fn(async (id: string, _expected: unknown, body: any) => { fx.mutations.push({ id, ...body }); }),
    profileModels: vi.fn(async () => ({ models: [{ id: "gpt-x" }, { id: "gpt-y" }] })),
    discoverModels: vi.fn(async () => ({ models: [] })),
    createAgent: vi.fn(async () => { fx.calls.push("create"); if (fx.failCreate-- > 0) throw new Error("create_failed: busy"); return { cutexSessionId: "dir-1" }; }),
    submit: vi.fn(async () => { fx.calls.push("submit"); if (fx.failSubmit-- > 0) throw new Error("submit_failed: offline"); }),
  };
  fx.state = {
    features: fx.features, sidebar: fx.sidebar, hosts: { active: "local", hosts: [] }, byHost: {},
    refreshHostSidebar: vi.fn(async () => {}), openSettings: vi.fn(), notify: vi.fn(),
    sessionAction: vi.fn(async () => { fx.calls.push("online"); }), openAgent: vi.fn(async (...args: unknown[]) => { fx.opened.push(["agent", ...args]); }),
  };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const mount = async (from?: string) => { await act(async () => root.render(h(ProjectsPage, { params: { project: "__new__", ...(from ? { from } : {}) } }))); await act(async () => {}); };
const field = <T extends HTMLElement>(label: string) => host.querySelector<T>(`[aria-label="${label}"]`)!;
const type = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => act(() => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
});
const createButton = () => host.querySelector<HTMLButtonElement>("[data-project-create]")!;

describe("新建项目 › 第一项任务", () => {
  it.each([undefined, "start"])("defaults to new without overriding an explicit opt-out (from=%s)", async from => {
    await mount(from);
    const picker = host.querySelector<HTMLSelectElement>('[data-row="sidebar.director"] select')!;
    expect(picker.value).toBe("__new_director__");
    expect(field<HTMLSelectElement>("projects.newDirector.account").value).toBe("omega");
    type(picker, "");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    expect(host.querySelector("[data-new-director]")).toBeNull();
    expect(!!host.querySelector("[data-start-team-hint]")).toBe(from === "start");
    await act(async () => createButton().click());
    expect(fx.calls).toEqual([]);
    expect(fx.mutations).toHaveLength(1);
    expect(fx.mutations[0]).toMatchObject({ kind: "create_project", director_cutex_session_id: null });
  });

  it("waits for host capabilities before offering the new Director", async () => {
    fx.features.delete("project-optional-director");
    await mount();
    expect(host.querySelector("[data-new-director]")).toBeNull();
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    type(field<HTMLInputElement>("projects.directory"), "/work/Atlas");
    expect(createButton().dataset.reason).toBe("projects.reason.director");
    fx.features = new Set([...fx.features, "project-optional-director"]);
    await mount();
    expect(field<HTMLSelectElement>("projects.newDirector.account").value).toBe("omega");
    await act(async () => createButton().click());
    expect(fx.calls).toEqual(["create", "online"]);
  });

  it("from 开始使用: a new Director with account, model and the first task; the task is its first message", async () => {
    await mount("start");
    expect(host.querySelector("[data-new-director]")).not.toBeNull();
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    type(field<HTMLSelectElement>("projects.newDirector.account"), "sigma");
    await act(async () => {});
    type(field<HTMLSelectElement>("projects.newDirector.model"), "gpt-y");
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "  Read the folder ");
    await act(async () => createButton().click());
    expect(fx.mutations[0]).toMatchObject({ kind: "create_project", director_cutex_session_id: null });
    expect(fx.api.createAgent.mock.calls[0][0]).toMatchObject({ projectId: fx.mutations[0].id, profile: "sigma", start: false, launch: { model: "gpt-y" } });
    expect(fx.mutations[1]).toMatchObject({ kind: "assign_director", cutex_session_id: "dir-1" });
    expect(fx.calls).toEqual(["create", "online", "submit"]);
    expect(fx.api.submit.mock.calls[0].slice(0, 4)).toEqual(["dir-1", "Read the folder", "auto", false]);
    expect(fx.opened).toEqual([["agent", "dir-1", "local"]]);
  });

  it("without a task: nothing is sent and the project opens", async () => {
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => createButton().click());
    expect(fx.calls).toEqual(["create", "online"]);
    expect(fx.opened[0]).toEqual(["project", fx.mutations[0].id, undefined, "local"]);
  });

  it("a failed first task: the project and Director stay; 重试 sends only the task, with the same message id", async () => {
    fx.failSubmit = 1;
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "Hi");
    await act(async () => createButton().click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("projects.newDirector.failedTask");
    expect(createButton().textContent).toBe("projects.newDirector.retry");
    await act(async () => createButton().click());
    expect(fx.mutations.filter((m) => m.kind === "create_project")).toHaveLength(1);
    expect(fx.calls).toEqual(["create", "online", "submit", "submit"]);
    expect(fx.api.submit.mock.calls[0][4].clientUserMessageId).toBe(fx.api.submit.mock.calls[1][4].clientUserMessageId);
    expect(fx.opened).toEqual([["agent", "dir-1", "local"]]);
  });
});

describe("新建项目 › the Director's account and a resumed attempt (review P2-1, P3-1, P3-2)", () => {
  it("an ACP account whose runtime the host lacks is greyed with why and not picked, even as the host's default", async () => {
    fx.profiles = { defaultProfile: "dsh", profiles: [profile("dsh", { cliKind: "dsh" } as Partial<ProfileItem>), profile("sigma")] };
    await mount("start");
    const account = field<HTMLSelectElement>("projects.newDirector.account");
    expect(account.value).toBe("sigma");
    const dsh = [...account.options].find((o) => o.value === "dsh")!;
    expect(dsh.disabled).toBe(true);
    expect(dsh.textContent).toContain("projects.newDirector.runtimeMissing");
  });

  it("the project made, the Director not: the project's fields are locked and say so; the Director's stay editable", async () => {
    fx.failCreate = 1;
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => createButton().click());
    expect(createButton().textContent).toBe("projects.newDirector.retry");
    expect(field<HTMLInputElement>("projects.name").disabled).toBe(true);
    expect(host.querySelector("[data-new-project-made]")?.textContent).toBe("projects.newDirector.madeProject");
    expect(field<HTMLSelectElement>("projects.newDirector.account").disabled).toBe(false);
    type(field<HTMLSelectElement>("projects.newDirector.account"), "sigma");
    await act(async () => createButton().click());
    expect(fx.mutations.filter((m) => m.kind === "create_project")).toHaveLength(1);
    expect(fx.api.createAgent.mock.calls[1][0]).toMatchObject({ profile: "sigma" });
    expect(fx.api.createAgent.mock.calls[1][0].requestId).not.toBe(fx.api.createAgent.mock.calls[0][0].requestId);
  });

  it("the Director made too: its account, model and name are locked as well; the first task can still be edited", async () => {
    fx.failSubmit = 1;
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "Hi");
    await act(async () => createButton().click());
    expect(host.querySelector("[data-new-project-made]")?.textContent).toBe("projects.newDirector.madeBoth");
    for (const label of ["projects.newDirector.account", "projects.newDirector.model", "projects.newDirector.name"]) expect(field<HTMLInputElement>(label).disabled, label).toBe(true);
    expect(field<HTMLTextAreaElement>("projects.newDirector.task").disabled).toBe(false);
  });

  it("a failed sidebar refresh after the steps: the button offers 重试, which resumes without making anything twice", async () => {
    let fail = true;
    fx.state.refreshHostSidebar = vi.fn(async () => { if (fail) throw new Error("sidebar_failed"); });
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => createButton().click());
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(createButton().textContent).toBe("projects.newDirector.retry");
    fail = false;
    await act(async () => createButton().click());
    expect(fx.mutations.filter((m) => m.kind === "create_project")).toHaveLength(1);
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.opened[0]).toEqual(["project", fx.mutations[0].id, undefined, "local"]);
  });
});

describe("新建项目 › 成员 (0.3.0 plan batch B)", () => {
  const byText = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
  const ids = () => {
    let n = 0;
    fx.api.createAgent = vi.fn(async (req: { name: string }) => {
      fx.calls.push(`create:${req.name}`);
      if (fx.failCreate > 0 && n > 0) { fx.failCreate--; throw new Error("create_failed: busy"); }
      return { cutexSessionId: n++ === 0 ? "dir-1" : `mem-${n - 1}` };
    });
  };
  const n1 = (key: string) => `${key} {"row":1}`;
  const labelled = <T extends HTMLElement>(label: string) => [...host.querySelectorAll<T>("[aria-label]")].find((e) => e.getAttribute("aria-label") === label)!;

  it("no member rows by default; from 开始使用 the hint says they can wait", async () => {
    await mount("start");
    expect(host.querySelector("[data-new-members]")).not.toBeNull();
    expect(host.querySelectorAll("[data-new-member]")).toHaveLength(0);
    expect(host.querySelector('[data-row="projects.newMember.title"] small')?.textContent).toBe("projects.newMember.hintStart");
    await mount();
    expect(host.querySelector('[data-row="projects.newMember.title"] small')?.textContent).toBe("projects.newMember.hint");
  });

  it("a host without 新建主管 (older cutex) offers no member rows", async () => {
    fx.features.delete("project-optional-director");
    await mount();
    expect(host.querySelector("[data-new-members]")).toBeNull();
  });

  it("a new member and an existing agent are made after the Director; the first task goes last", async () => {
    ids();
    fx.sidebar.active = [{ cutexSessionId: "a-9", displayName: "Nova", lifecycle: "active" }];
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => byText("projects.newMember.add").click());
    type(labelled<HTMLSelectElement>(n1("projects.newMember.account")), "sigma");
    await act(async () => {});
    type(field<HTMLSelectElement>("projects.newMember.addExisting"), "a-9");
    expect(host.querySelector("[data-new-member-existing]")?.textContent).toContain("Nova");
    expect(host.querySelector("[data-new-member-existing]")?.textContent).not.toContain("a-9");
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "Split the work");
    await act(async () => createButton().click());
    const project = fx.mutations[0].id;
    expect(fx.calls).toEqual(["create:projects.newDirector.defaultName {\"project\":\"Atlas\"}", "online", "create:projects.newMember.defaultName {\"project\":\"Atlas\",\"row\":1}", "online", "submit"]);
    expect(fx.api.createAgent.mock.calls[1][0]).toMatchObject({ projectId: project, profile: "sigma", start: false });
    expect(fx.mutations.map((m) => m.kind)).toEqual(["create_project", "assign_director", "add_member"]);
    expect(fx.mutations[2]).toMatchObject({ id: project, cutex_session_id: "a-9" });
    expect(fx.opened).toEqual([["agent", "dir-1", "local"]]);
  });

  it("a failed member: the project, Director and earlier rows stay; 重试 makes only that member, then sends the task once", async () => {
    ids();
    fx.failCreate = 1;
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => byText("projects.newMember.add").click());
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "Hi");
    await act(async () => createButton().click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("projects.newMember.failedCreate");
    expect(fx.calls.filter((c) => c === "submit")).toHaveLength(0);
    expect(createButton().textContent).toBe("projects.newDirector.retry");
    expect(labelled<HTMLInputElement>(n1("projects.newMember.name")).disabled).toBe(false);
    await act(async () => createButton().click());
    expect(fx.mutations.filter((m) => m.kind === "create_project")).toHaveLength(1);
    expect(fx.calls.filter((c) => c.startsWith("create:projects.newDirector"))).toHaveLength(1);
    expect(fx.calls.filter((c) => c.startsWith("create:projects.newMember"))).toHaveLength(2);
    expect(fx.calls.filter((c) => c === "submit")).toHaveLength(1);
    expect(fx.calls.at(-1)).toBe("submit");
  });

  it("a member made by an earlier attempt locks and is not made again", async () => {
    ids();
    fx.failSubmit = 1;
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => byText("projects.newMember.add").click());
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "Hi");
    await act(async () => createButton().click());
    expect(host.querySelector("[data-new-members-made]")?.textContent).toContain("projects.newMember.madeCount");
    expect(labelled<HTMLInputElement>(n1("projects.newMember.name")).disabled).toBe(true);
    expect(host.querySelector("[data-new-member-made]")).not.toBeNull();
    await act(async () => createButton().click());
    expect(fx.calls.filter((c) => c.startsWith("create:"))).toHaveLength(2);
    expect(fx.calls.filter((c) => c === "submit")).toHaveLength(2);
  });

  it("a member named like the Director blocks 创建 with why", async () => {
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => byText("projects.newMember.add").click());
    type(labelled<HTMLInputElement>(n1("projects.newMember.name")), "projects.newDirector.defaultName {\"project\":\"Atlas\"}");
    expect(createButton().dataset.reason).toBe(n1("projects.newMember.reasonSameName"));
    type(labelled<HTMLInputElement>(n1("projects.newMember.name")), "Scout");
    expect(createButton().dataset.reason).toBe("");
  });

  // Review P3-2: an existing agent joins with its own name and an existing Director keeps its own, so 创建 waits before
  // cutex would refuse the second agent once the project is half made.
  it("a member named like an existing agent row or the existing Director blocks 创建 too", async () => {
    fx.sidebar.active = [{ cutexSessionId: "a-9", displayName: "Nova", lifecycle: "active" }, { cutexSessionId: "a-8", displayName: "Pilot", lifecycle: "active" }];
    await mount();
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    await act(async () => byText("projects.newMember.add").click());
    type(labelled<HTMLInputElement>(n1("projects.newMember.name")), "nova");
    await act(async () => {});
    type(field<HTMLSelectElement>("projects.newMember.addExisting"), "a-9");
    expect(createButton().dataset.reason).toBe(`projects.newMember.reasonSameName {"row":2}`);
    type(labelled<HTMLInputElement>(n1("projects.newMember.name")), "Pilot");
    expect(createButton().dataset.reason).toBe("");
    type(host.querySelector<HTMLSelectElement>('[data-row="sidebar.director"] select')!, "a-8");
    expect(createButton().dataset.reason).toBe(n1("projects.newMember.reasonSameName"));
  });
});

describe("新建项目 › slow and lost replies", () => {
  const addRow = async () => act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("projects.newMember.add"))!.click());
  const setup = async () => {
    await mount("start");
    type(field<HTMLInputElement>("projects.name"), "Atlas");
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "Original");
  };

  it.each([true, false])("locks the submitted form and avoids late navigation after leaving (ok=%s)", async (ok) => {
    let finish!: () => void;
    fx.api.createAgent.mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => ok ? resolve({ cutexSessionId: "dir-1" }) : reject(new Error("lost"));
    }));
    await setup();
    await addRow();
    await act(async () => createButton().click());
    for (const selector of ["[data-project-name-field] input", "[data-new-director] select", "[data-new-member] button", "[data-new-director-task] textarea"]) {
      expect(host.querySelector(selector)?.matches(":disabled"), selector).toBe(true);
    }
    act(() => root.render(null));
    await act(async () => { finish(); });
    expect(fx.opened).toEqual([]);
    if (!ok) expect(fx.state.notify).toHaveBeenCalledWith(expect.stringContaining("Atlas"), "error");
  });

  it.each(["director", "member"])("renews a refused %s request even with unchanged input", async (who) => {
    await setup();
    if (who === "member") {
      await addRow();
      fx.api.createAgent.mockResolvedValueOnce({ cutexSessionId: "dir" });
    }
    fx.api.createAgent.mockRejectedValueOnce(new Error("runtime_start_failed: busy"));
    await act(async () => createButton().click());
    const denied = fx.api.createAgent.mock.calls.at(-1)[0];
    await act(async () => createButton().click());
    const retry = fx.api.createAgent.mock.calls.at(-1)[0];
    expect(retry).toEqual({ ...denied, requestId: expect.any(String) });
    expect(retry.requestId).not.toBe(denied.requestId);
  });

  it.each(["202", "request_in_progress"])("does not advance or edit a pending create (%s)", async (reply) => {
    await setup();
    if (reply === "202") fx.api.createAgent.mockResolvedValueOnce({ cutexSessionId: undefined });
    else fx.api.createAgent.mockRejectedValueOnce(new Error("request_in_progress: pending"));
    await act(async () => createButton().click());
    expect(host.querySelector("[role=alert]")?.textContent).toContain("projects.newDirector.unconfirmed");
    expect(field<HTMLSelectElement>("projects.newDirector.account").matches(":disabled")).toBe(true);
    expect(fx.mutations).toHaveLength(1);
    expect(fx.state.sessionAction).not.toHaveBeenCalled();
    expect(fx.api.submit).not.toHaveBeenCalled();
    await act(async () => createButton().click());
    expect(fx.api.createAgent.mock.calls[1]).toEqual(fx.api.createAgent.mock.calls[0]);
    expect(fx.opened).toEqual([["agent", "dir-1", "local"]]);
  });

  it.each(["director", "member"])("offers a member check and a fresh request for a permanently unknown %s", async (who) => {
    await setup();
    if (who === "member") {
      await addRow();
      fx.api.createAgent.mockResolvedValueOnce({ cutexSessionId: "dir" });
    }
    fx.api.createAgent.mockRejectedValueOnce(new Error("lost")).mockRejectedValueOnce(new Error("request_outcome_unknown: resync required"));
    await act(async () => createButton().click());
    const first = fx.api.createAgent.mock.calls.at(-1)[0];
    fx.state.refreshHostSidebar.mockClear();
    await act(async () => createButton().click());
    expect(fx.state.refreshHostSidebar).toHaveBeenCalledWith("local");
    expect(fx.api.createAgent.mock.calls.at(-1)[0]).toEqual(first);
    expect(fx.api.submit).not.toHaveBeenCalled();
    const note = host.querySelector("[role=alert]")!;
    expect(note.textContent).toContain("projects.createCheckMembers");
    expect(note.textContent).toContain("omega");
    expect(note.textContent).not.toContain("unconfirmed");
    const control = who === "director" ? "[data-new-director] select" : "[data-new-member] input";
    expect(host.querySelector(control)?.matches(":disabled")).toBe(false);
    await act(async () => note.querySelector("button")!.click());
    expect(fx.opened[0]).toEqual(["project", fx.mutations[0].id, "members", "local"]);
    await act(async () => createButton().click());
    expect(fx.api.createAgent.mock.calls.at(-1)[0].requestId).not.toBe(first.requestId);
    expect(fx.mutations.filter((m) => m.kind === "create_project")).toHaveLength(1);
  });

  it("replays each lost create with its own original request and resumes the next row", async () => {
    fx.api.createAgent.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce({ cutexSessionId: "dir" })
      .mockRejectedValueOnce(new Error("relay_timeout: busy")).mockResolvedValueOnce({ cutexSessionId: "mem" });
    await setup();
    await addRow();
    await act(async () => createButton().click());
    expect(host.querySelector("[role=alert]")?.textContent).toContain("projects.newDirector.unconfirmed");
    expect(field<HTMLSelectElement>("projects.newDirector.account").matches(":disabled")).toBe(true);
    await act(async () => createButton().click());
    expect(host.querySelector("[role=alert]")?.textContent).toContain("projects.newMember.unconfirmed");
    expect(host.querySelector("[data-new-member] button")?.matches(":disabled")).toBe(true);
    await act(async () => createButton().click());
    const [director, dirRetry, member, memberRetry] = fx.api.createAgent.mock.calls.map(([request]: any[]) => request);
    expect(director.requestId).toBeTruthy();
    expect(member.requestId).toBeTruthy();
    expect(director.requestId).not.toBe(member.requestId);
    expect(dirRetry).toEqual(director);
    expect(memberRetry).toEqual(member);
    expect(fx.opened).toEqual([["agent", "dir", "local"]]);
  });

  it.each(["lost", "relay_timeout: delayed", "outcome_unknown: delayed"])("keeps the task and its id on an unconfirmed reply (%s)", async (message) => {
    fx.api.submit.mockRejectedValueOnce(new Error(message));
    await setup();
    await act(async () => createButton().click());
    expect(host.querySelector("[role=alert]")?.textContent).toContain("projects.newDirector.taskUnconfirmed");
    expect(field<HTMLTextAreaElement>("projects.newDirector.task").disabled).toBe(true);
    await act(async () => createButton().click());
    expect(fx.api.submit.mock.calls[0]).toEqual(fx.api.submit.mock.calls[1]);
    expect(fx.opened).toEqual([["agent", "dir-1", "local"]]);
  });

  it("uses a new message id for a changed task after a definite refusal", async () => {
    fx.failSubmit = 1;
    await setup();
    await act(async () => createButton().click());
    type(field<HTMLTextAreaElement>("projects.newDirector.task"), "Other");
    await act(async () => createButton().click());
    expect(fx.api.submit.mock.calls[1][1]).toBe("Other");
    expect(fx.api.submit.mock.calls[1][4].clientUserMessageId).not.toBe(fx.api.submit.mock.calls[0][4].clientUserMessageId);
  });

  it("shares the catalog and discovery while any picker uses the account and releases it on close", async () => {
    fx.api.profileModels.mockResolvedValue({ models: [] });
    await setup();
    for (let i = 0; i < 5; i++) await addRow();
    expect(host.querySelectorAll("[data-new-member]")).toHaveLength(5);
    expect(fx.api.profileModels).toHaveBeenCalledTimes(1);
    expect(fx.api.discoverModels).toHaveBeenCalledTimes(1);
    await act(async () => fireHostReset("other"));
    expect(fx.api.profileModels).toHaveBeenCalledTimes(1);
    await act(async () => fireHostReset("local"));
    expect(fx.api.profileModels).toHaveBeenCalledTimes(2);
    expect(fx.api.discoverModels).toHaveBeenCalledTimes(2);
    await act(async () => root.render(null));
    await setup();
    expect(fx.api.profileModels).toHaveBeenCalledTimes(3);
  });

  it("lets a new row retry a catalog read that failed while the first picker is still mounted", async () => {
    fx.api.profileModels.mockRejectedValueOnce(new Error("offline"));
    await setup();
    expect(fx.api.profileModels).toHaveBeenCalledTimes(1);
    await addRow();
    expect(fx.api.profileModels).toHaveBeenCalledTimes(2);
    expect(host.querySelector("[data-new-member]")?.textContent).toContain("gpt-y");
    await addRow();
    expect(fx.api.profileModels).toHaveBeenCalledTimes(2);
  });

  it("does not start discovery for a picker that has left", async () => {
    let finish!: () => void;
    fx.api.profileModels.mockReturnValueOnce(new Promise((resolve) => { finish = () => resolve({ models: [] }); }));
    await setup();
    act(() => root.render(null));
    await act(async () => { finish(); });
    expect(fx.api.discoverModels).not.toHaveBeenCalled();
  });
});
