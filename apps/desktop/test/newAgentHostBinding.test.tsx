// @vitest-environment jsdom
import { prepareFolder } from "../src/renderer/src/lib/firstConversation";
import { noteHostAccess } from "../src/renderer/src/lib/hostAccess";
import { act, createElement as h, isValidElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ pictures: [] as Array<{ id: string; data: string }>, focus: "host-a", calls: [] as string[], created: false, release: null as null | (() => void), profiles: null as any, catalog: null as any, catalogState: "ready", validateModel: false, submit: null as null | (() => void), dock: false, draftProject: "proj" as string | null, draftDirector: true, optional: true, lastCreate: null as any }));
const snapshot = () => ({
  active: fx.created ? [{ cutexSessionId: "new-agent", displayName: "New", revision: 3, avatar: null, avatarMode: null, runtime: { status: "offline", runtimeGeneration: 7 } }] : [],
  retired: [], hostRows: {},
  projects: { projects: [{ project_id: "proj", lifecycle: "active", authority_epoch: 2, project_revision: 4, workspace_root: "/work", presentation: { display_name: "Project", badge_label: "P" } }] },
});
function hostApi(id: string) {
  return {
    putProjectIconPicture: async (_project: string, body: { picture: { image: { data: string } } }) => {
      fx.pictures.push({ id, data: body.picture.image.data });
    },
    listProfiles: async () => fx.profiles ?? ({ profiles: [], defaultProfile: null }),
    profileModels: async () => { if (fx.catalogState === "pending") return new Promise(() => {}); if (fx.catalogState === "failed") throw new Error("offline"); return fx.catalog; },
    sidebar: async () => { fx.calls.push(`${id}:sidebar`); return snapshot(); },
    createAgent: async (request: { start: boolean }) => {
      fx.lastCreate = request;
      fx.calls.push(`${id}:create:${request.start}`);
      await new Promise<void>((resolve) => { fx.release = resolve; });
      fx.created = true;
      return { cutexSessionId: "new-agent" };
    },
    sessionAction: async (_id: string, method: string) => { fx.calls.push(`${id}:${method}`); },
    projectMutation: async (projectId: string, _expected: unknown, body: { kind: string; director_cutex_session_id?: string; cutex_session_id?: string }) => {
      fx.calls.push(`${id}:${projectId}:${body.kind}:${body.director_cutex_session_id ?? body.cutex_session_id ?? "null"}`);
    },
    submit: async (_id: string, _text: string, _strategy: string, startIfOffline: boolean) => { fx.calls.push(`${id}:submit:${startIfOffline}`); },
  };
}
const focusApi = new Proxy({}, { get: (_target, key) => Reflect.get(hostApi(fx.focus), key) });
vi.mock("../src/renderer/src/bridge", () => ({
  api: focusApi, apiFor: (id: string) => hostApi(id),
  bridge: { platform: "linux", on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (message: string) => message,
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...await original<object>(), useFocusHostId: () => fx.focus, useTargetApi: () => focusApi,
  useTargetFeatures: () => new Set([...(fx.optional ? ["project-optional-director"] : []), "project-icon", "project-icon-pictures", ...(fx.validateModel ? ["human-create-session"] : [])]), useTargetSidebar: () => snapshot(),
}));
vi.mock("../src/renderer/src/components/ProjectIconPicker", () => ({
  ProjectIconPicker: ({ hostId, value, onIcon }: any) => h("button", { type: "button", "data-choose-picture": value?.picture?.key ?? "",
    onClick: () => onIcon({ kind: "icon", value: "", picture: { key: "private/" + hostId, sync: true } }) }, "pick"),
}));
const target = { hostId: "host-a", look: { label: "A", indicator: { status: "online" } }, mode: "all", setHostId: () => {} };
vi.mock("../src/renderer/src/lib/useCreateHost", () => ({ useCreateHost: () => target, rememberCreateHost: () => {} }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ focus: fx.focus, hosts: [{ connected: true }, { connected: true }], host: () => null }) }));
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({ ...await original<object>(), cachedProfileList: () => fx.profiles ?? ({ profiles: [], defaultProfile: null }), loadProfileList: async () => fx.profiles ?? ({ profiles: [], defaultProfile: null }) }));
vi.mock("../src/renderer/src/lib/avatarStyleAssign", async (original) => ({ ...await original<object>(), newAgentStyleAvatar: () => null }));
vi.mock("../src/renderer/src/lib/componentView", () => ({ useComponentState: () => ({ state: { kind: "body" } }) }));
vi.mock("../src/renderer/src/lib/newAgentReturn", () => ({
  draftFits: () => true, dropNewAgentDraft: () => {}, keepNewAgentDraft: () => {},
  keptNewAgentDraft: () => fx.draftProject === null ? null : ({ hostId: "host-a", params: {}, form: {
    name: "New", task: "first task", profile: "", project: fx.draftProject, cwd: "/work", cwdTouched: true,
    avatar: { kind: "emoji", value: "🌱" }, picture: null, asDirector: fx.draftDirector, start: true,
    ...(fx.validateModel ? { launch: { model: "unlisted-model", reasoningEffort: "" }, launchTouched: true } : {}),
  } }),
}));
vi.mock("../src/renderer/src/components/LaunchPage", () => {
  const empty = () => null;
  function submitProps(node: ReactNode): { onSubmit(): void; disabled?: boolean } | null {
    if (Array.isArray(node)) return node.map(submitProps).find(Boolean) ?? null;
    if (!isValidElement(node)) return null;
    const props = node.props as { onSubmit?: () => void; disabled?: boolean; children?: ReactNode };
    return props.onSubmit ? props as { onSubmit(): void; disabled?: boolean } : submitProps(props.children);
  }
  return {
    LaunchPage: ({ children }: { children: ReactNode }) => {
      const props = submitProps(children);
      fx.submit = props?.onSubmit ?? null;
      const create = h("button", { "data-create": "", onClick: props?.onSubmit, disabled: props?.disabled }, "Create");
      // fx.dock: also render the dock (its launch options and their panels).
      return fx.dock ? h("div", null, children, create) : create;
    },
    LaunchComposer: empty, LaunchAttachments: empty, LaunchIntro: empty,
    LaunchDock: ({ children }: { children: ReactNode }) => (fx.dock ? h("div", null, children) : null),
    LaunchFieldsBox: ({ children }: { children: ReactNode }) => (fx.dock ? h("div", null, children) : null),
  };
});

const { useApp } = await import("../src/renderer/src/store");
const { NewAgentPage } = await import("../src/renderer/src/modules/agent-config/NewAgentPage");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each(["default", "unchecked", "draft", "existing", "switch", "legacy", "missing-key"])("new agent → new project: %s", async (scenario) => {
  const initial = useApp.getState();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  fx.dock = true;
  fx.draftProject = scenario === "draft" ? "__new_project__" : null;
  fx.draftDirector = false;
  fx.optional = scenario !== "legacy";
  if (scenario === "missing-key") fx.profiles = { defaultProfile: "p", profiles: [{ id: "p", name: "P", cliKind: "codex", authKind: "apiKey", authPresent: false }] };
  fx.calls.length = 0;
  useApp.setState({ sidebar: snapshot() as never, byHost: {}, openAgent: vi.fn(async () => {}), sessionAction: vi.fn(async () => {}), refreshHostSidebar: vi.fn(async () => {}) });
  const kind = (value: string) => host.querySelector<HTMLButtonElement>(`[data-project-kind="${value}"]`)!;
  // 设为主管 is a switch (owner 2026-12-23): read its state like a box's.
  const director = () => { const el = host.querySelector<HTMLButtonElement>(".launch-director [role=switch]")!; return Object.assign(el, { get checked() { return el.getAttribute("aria-checked") === "true"; } }) as HTMLButtonElement & { checked: boolean }; };
  const fill = async (input: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  try {
    const params = scenario === "existing" ? { host: "host-a", project: "proj", director: "1" }
      : scenario === "default" ? { host: "host-a", folderChoice: prepareFolder("host-a", "/chosen") } : { host: "host-a" };
    await act(async () => root.render(h(NewAgentPage, { params })));
    if (scenario === "default") {
      expect(host.querySelector(".launch-director")).toBeNull();
      expect(host.querySelector('[data-launch-option="project"]')?.textContent).toContain("/chosen");
      expect(fx.lastCreate).toBeNull();
    }
    if (scenario === "legacy") {
      expect(kind("new").getAttribute("aria-disabled")).toBe("true");
      await act(async () => kind("new").click());
      expect(host.querySelector('[data-launch-project-fields="new"]')).toBeNull();
      return;
    }
    if (scenario === "existing") expect(director().checked).toBe(true);
    if (scenario === "draft") {
      fx.optional = false;
      await act(async () => root.render(h(NewAgentPage, { params })));
      expect(host.querySelector<HTMLButtonElement>("[data-create]")!.disabled).toBe(true);
      await act(async () => { fx.submit?.(); });
      expect(fx.lastCreate).toBeNull();
      fx.optional = true;
      await act(async () => root.render(h(NewAgentPage, { params })));
    }
    if (scenario !== "draft") await act(async () => kind("new").click());
    expect(host.querySelector('[data-launch-project-fields="new"]')).not.toBeNull();
    expect(director().disabled).toBe(false);
    expect(director().checked).toBe(scenario !== "draft");
    if (scenario === "unchecked" || scenario === "existing") await act(async () => director().click());
    if (scenario !== "default") {
      await act(async () => kind("existing").click());
      expect(director().checked).toBe(scenario === "existing");
      await act(async () => kind("new").click());
      expect(director().checked).toBe(scenario === "switch" || scenario === "missing-key");
    }
    const fields = host.querySelectorAll<HTMLInputElement>('[data-launch-project-fields="new"] input');
    await fill(host.querySelector<HTMLInputElement>(".launch-name input")!, "New");
    await fill(fields[0]!, "Different");
    await fill(fields[1]!, "/sample");
    if (scenario === "missing-key") {
      expect(host.querySelector<HTMLButtonElement>("[data-create]")!.disabled).toBe(true);
      fx.calls.length = 0;
      await act(async () => { fx.submit?.(); });
      expect(fx.calls).toEqual([]);
      return;
    }
    await act(async () => { fx.submit?.(); });
    await act(async () => fx.release?.());
    expect(fx.lastCreate?.projectId).toBe("different");
    expect(fx.calls.filter(call => /:create_project:|:create:|:assign_director:/.test(call))).toEqual([
      "host-a:different:create_project:null",
      "host-a:create:false",
      ...(scenario === "default" || scenario === "switch" ? ["host-a:different:assign_director:new-agent"] : []),
    ]);
  } finally {
    fx.profiles = null;
    act(() => root.unmount());
    host.remove();
    useApp.setState(initial, true);
    fx.dock = false; fx.draftProject = "proj"; fx.draftDirector = true; fx.optional = true;
    fx.lastCreate = null; fx.created = false; fx.release = null;
  }
});

it("keeps create, metadata, Director CAS, start and first task on the original host after focus changes", async () => {
  const initial = useApp.getState();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const start = vi.fn(async (_id: string, _method: string, _params: unknown, hostId: string) => { fx.calls.push(`${hostId}:online`); });
  useApp.setState({ sidebar: snapshot() as never, byHost: {}, openAgent: vi.fn(async () => {}), sessionAction: start,
    refreshHostSidebar: vi.fn(async (hostId: string) => { fx.calls.push(`${hostId}:refresh`); }),
  });
  try {
    await act(async () => { root.render(h(NewAgentPage, { params: { host: "host-a", project: "proj", director: "1" } })); });
    const button = host.querySelector<HTMLButtonElement>("[data-create]")!;
    expect(button.disabled).toBe(false);
    fx.calls.length = 0;
    await act(async () => { button.click(); });
    expect(fx.calls).toEqual(["host-a:create:false"]);
    fx.focus = "host-b";
    await act(async () => { fx.release!(); });
    expect(fx.calls).toContain("host-a:cutex/session/metadata/update");
    expect(fx.calls).toContain("host-a:proj:assign_director:new-agent");
    expect(fx.calls).toContain("host-a:online");
    expect(fx.calls).toContain("host-a:submit:false");
    expect(fx.calls.some((call) => call.startsWith("host-b:"))).toBe(false);
    expect(start).toHaveBeenCalledExactlyOnceWith("new-agent", "cutex/runtime/online", { openVisibleTerminal: false }, "host-a");
  } finally {
    act(() => root.unmount());
    host.remove();
    useApp.setState(initial, true);
  }
});


it.each(["ready", "empty", "failed", "pending", "stale"])("creation checks an unlisted model only against a current nonempty catalog: %s", async state => {
  fx.validateModel = true; fx.catalogState = state;
  fx.profiles = { defaultProfile: "p", profiles: [{ id: "p", name: "P", cliKind: "codex", authKind: "chatgpt", model: "gpt-6.1-sol" }] };
  fx.catalog = { models: state === "empty" ? [] : [{ id: "gpt-6.1-sol", inputModalities: ["text"], supportedReasoningEfforts: [] }], selectedModel: "gpt-6.1-sol", modelsUnavailableReason: state === "stale" ? "unavailable" : null };
  const initial = useApp.getState(); const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  useApp.setState({ sidebar: snapshot() as never, byHost: {} });
  try {
    await act(async () => root.render(h(NewAgentPage, { params: { host: "host-a", project: "proj" } })));
    expect(host.querySelector<HTMLButtonElement>("[data-create]")!.disabled).toBe(state === "ready");
    if (state === "ready") { fx.calls.length = 0; await act(async () => fx.submit?.()); expect(fx.calls.some(c => c.includes(":create:"))).toBe(false); }
  } finally { act(() => root.unmount()); host.remove(); useApp.setState(initial, true); fx.validateModel = false; fx.profiles = null; fx.catalog = null; }
});

it.each([false, true])("does not carry a private project upload from A to B (pick again on B: %s)", async reselect => {
  const projectCreate = await import("../src/renderer/src/lib/projectCreate");
  const ensure = vi.spyOn(projectCreate, "ensureNewProject").mockResolvedValue({ outcome: "created", projectId: "proj" });
  const { acceptCatalog } = await import("../src/renderer/src/lib/iconPacks");
  for (const id of ["host-a", "host-b"]) noteHostAccess(id, { user: { isOwner: true, scope: "full" } });
  const initial = useApp.getState();
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  const prev = Object.getOwnPropertyDescriptor(window, "cutex");
  const read = vi.fn(async (id: string) => "data:image/png;base64," + btoa(id));
  Object.defineProperty(window, "cutex", { configurable: true, value: { iconPacks: { image: read, list: async () => null } } });
  acceptCatalog({ packs: [{ id: "private", name: "private", entries: ["host-a", "host-b"].map(id => ({
    id, name: id, tags: [], images: { image: id }, mode: "original" as const,
  })) }] });
  fx.dock = true; fx.draftProject = ""; fx.created = false; fx.pictures = []; fx.focus = "host-a";
  const slice = (id: string) => ({ daemon: { kind: "connected", instanceId: id }, sidebar: snapshot(),
    features: new Set(["project-icon", "project-icon-pictures"]) });
  useApp.setState({ hosts: { active: "host-a", hosts: [] }, ...slice("host-a"), byHost: { "host-b": slice("host-b") },
    openAgent: vi.fn(async () => {}), sessionAction: vi.fn(async () => {}), refreshHostSidebar: vi.fn(async () => {}) } as never);
  const form = async () => {
    await act(async () => root.render(h(NewAgentPage, { params: { host: target.hostId } })));
    await act(async () => host.querySelector<HTMLButtonElement>('[data-project-kind="new"]')!.click());
  };
  const choose = () => host.querySelector<HTMLButtonElement>("[data-choose-picture]")!;
  try {
    await form();
    await act(async () => choose().click());
    expect(choose().dataset.choosePicture).toBe("private/host-a");
    target.hostId = "host-b";
    await form();
    expect(choose().dataset.choosePicture).toBe("");
    if (reselect) await act(async () => choose().click());
    const fields = host.querySelectorAll<HTMLInputElement>('[data-launch-project-fields="new"] input');
    expect(fields).toHaveLength(2);
    for (const [index, value] of ["Different", "/new-b"].entries()) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(fields[index], value);
        fields[index]!.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    fx.calls.length = 0;
    await act(async () => { fx.submit?.(); });
    expect(fx.calls).toContain("host-b:create:false");
    expect(fx.pictures).toEqual(reselect ? [{ id: "host-b", data: btoa("host-b") }] : []);
    expect(read).toHaveBeenCalledTimes(Number(reselect));
    await act(async () => fx.release?.());
  } finally {
    act(() => root.unmount()); host.remove();
    useApp.setState(initial, true);
    if (prev) Object.defineProperty(window, "cutex", prev); else Reflect.deleteProperty(window, "cutex");
    ensure.mockRestore();
    acceptCatalog({ packs: [] });
    target.hostId = "host-a"; fx.dock = false; fx.draftProject = "proj"; fx.lastCreate = null; fx.created = false;
  }
});

// 303c48e3a: the project list is a portalled EntitySelect popover (5a29fcb09). The launch panel's outside-mousedown
// handler closed the panel before the option's click ran, so every new agent went to the temporary project.
it("已有项目 shows the project picker on the form; a project picked in its portalled list sticks and create sends it (owner 2026-12-09)", async () => {
  fx.dock = true; fx.draftProject = "";
  const initial = useApp.getState(); const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  useApp.setState({ sidebar: snapshot() as never, byHost: {}, openAgent: vi.fn(async () => {}), sessionAction: vi.fn(async () => {}), refreshHostSidebar: vi.fn(async () => {}) });
  try {
    await act(async () => root.render(h(NewAgentPage, { params: { host: "host-a" } })));
    expect(host.querySelector('[data-launch-project-fields="existing"]')).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-project-kind="existing"]')!.click());
    const panel = () => host.querySelector('[data-launch-project-fields="existing"]');
    const select = () => panel()!.querySelector<HTMLButtonElement>("[data-entity-select]")!;
    await act(async () => select().click());
    const option = document.body.querySelector<HTMLButtonElement>('button[role=option][data-value="proj"]')!;
    expect(panel()!.contains(option)).toBe(false);
    await act(async () => {
      option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      option.click();
    });
    expect(panel()).not.toBeNull();
    expect(select().getAttribute("data-value")).toBe("proj");
    fx.calls.length = 0;
    await act(async () => { fx.submit?.(); });
    expect(fx.lastCreate?.projectId).toBe("proj");
    await act(async () => { fx.release?.(); });
  } finally {
    act(() => root.unmount()); host.remove(); useApp.setState(initial, true);
    fx.dock = false; fx.draftProject = "proj"; fx.lastCreate = null; fx.created = false;
  }
});
