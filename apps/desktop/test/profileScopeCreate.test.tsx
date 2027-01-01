// @vitest-environment jsdom
// 项目可用 Profile in 新建智能体 (owner 2026-12-15; review of 88b3e60d, ui-design-language-review): the project default is
// chosen only for its own project; another project, none or a new one goes back to the host's fallback; a manual pick
// carries over.
import { act, createElement as h, isValidElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ focus: "host-a", calls: [] as string[], created: false, profiles: null as any, catalog: null as any, catalogState: "ready", validateModel: false, submit: null as null | (() => void), dock: false, draftProject: "proj", lastCreate: null as any, result: null as null | (() => Promise<{ cutexSessionId: string }>) }));
const snapshot = () => ({
  active: fx.created ? [{ cutexSessionId: "new-agent", displayName: "New", revision: 3, avatar: null, avatarMode: null, runtime: { status: "offline", runtimeGeneration: 7 } }] : [],
  retired: [], hostRows: {},
  projects: { projects: [{ project_id: "proj2", lifecycle: "active", authority_epoch: 2, project_revision: 4, workspace_root: "/other", presentation: { display_name: "Other", badge_label: "O" } }, { project_id: "proj", lifecycle: "active", authority_epoch: 2, project_revision: 4, workspace_root: "/work", presentation: { display_name: "Project", badge_label: "P" } }] },
});
function hostApi(id: string) {
  return {
    projectProfileScope: async (projectId:string) => {
       fx.calls.push("scope:"+projectId);
       return {ok:true, value:{revision:1, allowedProfileIds:projectId==="proj"?["pro"]:["normal"], defaultProfileId:projectId==="proj"?"pro":null, outOfScopeMemberSessionIds:[]}};
    },
    listProfiles: async () => fx.profiles ?? ({ profiles: [], defaultProfile: null }),
    profileModels: async () => { if (fx.catalogState === "pending") return new Promise(() => {}); if (fx.catalogState === "failed") throw new Error("offline"); return fx.catalog; },
    sidebar: async () => { fx.calls.push(`${id}:sidebar`); return snapshot(); },
    createAgent: async (request: { start: boolean }) => {
      fx.lastCreate = request;
      fx.calls.push(`${id}:create:${request.start}`);
      if (fx.result) return fx.result();
      fx.created = true;
      return { cutexSessionId: "new-agent" };
    },
    sessionAction: async (_id: string, method: string) => { fx.calls.push(`${id}:${method}`); },
    projectMutation: async () => { fx.calls.push(`${id}:director`); },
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
  useTargetFeatures: () => new Set(["project-optional-director", "project-profile-scope-v1", ...(fx.validateModel ? ["human-create-session"] : [])]), useTargetSidebar: () => snapshot(),
}));
const target = { hostId: "host-a", look: { label: "A", indicator: { status: "online" } }, mode: "all", setHostId: () => {} };
vi.mock("../src/renderer/src/lib/useCreateHost", () => ({ useCreateHost: () => target, rememberCreateHost: () => {} }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ focus: fx.focus, hosts: [{ connected: true }, { connected: true }], host: () => null }) }));
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({ ...await original<object>(), cachedProfileList: () => fx.profiles ?? ({ profiles: [], defaultProfile: null }), loadProfileList: async () => fx.profiles ?? ({ profiles: [], defaultProfile: null }) }));
vi.mock("../src/renderer/src/lib/avatarStyleAssign", async (original) => ({ ...await original<object>(), newAgentStyleAvatar: () => null }));
vi.mock("../src/renderer/src/lib/componentView", () => ({ useComponentState: () => ({ state: { kind: "body" } }) }));
vi.mock("../src/renderer/src/lib/newAgentReturn", () => ({
  draftFits: () => true, dropNewAgentDraft: () => {}, keepNewAgentDraft: () => {},
  keptNewAgentDraft: () => ({ hostId: target.hostId, params: {}, form: {
    name: "New", task: "first task", profile: "", project: fx.draftProject, cwd: "/work", cwdTouched: true,
    avatar: { kind: "emoji", value: "🌱" }, picture: null, asDirector: true, start: true,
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
    LaunchPage: ({ children, intro }: { children: ReactNode, intro:any }) => {
      const props = submitProps(children);
      fx.submit = props?.onSubmit ?? null;
      const create = h("button", { "data-create": "", onClick: props?.onSubmit, disabled: props?.disabled }, "Create");
      // fx.dock: also render the dock (its launch options and their panels).
      return fx.dock ? h("div", null, children, create, h("button", {"data-manual":"", onClick:()=>intro.props.columns.onSelect("pro")}, "Pick pro"),h("span",{"data-shown":intro.props.columns.profileId})) : create;
    },
    LaunchComposer: empty, LaunchAttachments: empty, LaunchIntro: empty,
    LaunchDock: ({ children }: { children: ReactNode }) => (fx.dock ? h("div", null, children) : null),
    LaunchFieldsBox: ({ children }: { children: ReactNode }) => (fx.dock ? h("div", null, children) : null),
  };
});

const { useApp } = await import("../src/renderer/src/store");
const { NewAgentPage } = await import("../src/renderer/src/modules/agent-config/NewAgentPage");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;


const {useProfileScopes} = await import("../src/renderer/src/lib/profileScope");
const run = async (name:string) => {
  fx.profiles={defaultProfile:"normal",profiles:["normal","pro"].map(n=>({id:n,name:n,cliKind:"codex",model:"gpt-6.1-sol",authKind:"chatgpt"}))};
  fx.calls=[];fx.dock=true;fx.draftProject="proj";fx.lastCreate=null;fx.created=false;
  const initial=useApp.getState(); const host=document.createElement("div"); document.body.append(host); const root=createRoot(host);
  useProfileScopes.setState({reads:{}});
  useApp.setState({sidebar:snapshot() as never,hosts:{active:"host-a",hosts:[{id:"host-a"}]} as never,features:new Set(["project-profile-scope-v1","project-optional-director"]),byHost:{},openAgent:vi.fn(async()=>{}),sessionAction:vi.fn(async()=>{}),refreshHostSidebar:vi.fn(async()=>{})});
  const shown=()=>host.querySelector("[data-shown]")?.getAttribute("data-shown");
  try {
    await act(async()=>root.render(h(NewAgentPage,{params:{host:"host-a",project:"proj"}})));
    expect(shown()).toBe("pro");
    if(name==="manual") await act(async()=>host.querySelector<HTMLButtonElement>("[data-manual]")!.click());
    if(name==="new" || name==="scratch") {
      await act(async()=>host.querySelector<HTMLButtonElement>('[data-project-kind="'+name+'"]')!.click());
      expect(fx.calls).not.toContain("scope:__new_project__");
      expect(shown()).toBe("normal");
      return;
    }
    await act(async()=>host.querySelector<HTMLButtonElement>("[data-entity-select]")!.click());
    await act(async()=>document.body.querySelector<HTMLButtonElement>('button[role=option][data-value="proj2"]')!.click());
    await act(async()=>{fx.submit?.()});
    expect(fx.lastCreate?.projectId).toBe("proj2");
    expect(fx.lastCreate?.profile ?? "normal").toBe(name==="manual"?"pro":"normal");
  } finally {
    act(()=>root.unmount()); host.remove();useApp.setState(initial,true);
  }
};
it.each(["auto","manual","scratch","new"])("a project default follows its project, only a manual pick carries over: %s",run);

// Use the real form and firstAgent guard, including their lifetime across an unmount.
async function exerciseCreate(exercise: (form: {
  host: HTMLDivElement; submit: () => Promise<void>; reopen: () => Promise<void>; rename: () => Promise<void>;
  created: () => string[]; opened: ReturnType<typeof vi.fn>;
}) => Promise<void>) {
  const { useRetainedCreate, useUnresolvedCreate } = await import("../src/renderer/src/lib/firstAgent");
  const initial = useApp.getState();
  const opened = vi.fn(async () => {});
  fx.profiles = { defaultProfile:"normal", profiles:["normal","pro"].map(n => ({id:n, name:n, cliKind:"codex", model:"gpt-6.1-sol", authKind:"chatgpt"})) };
  fx.calls = []; fx.created = false; fx.lastCreate = null; fx.dock = true;
  useProfileScopes.setState({ reads:{} });
  useApp.setState({sidebar:snapshot() as never, hosts:{active:"host-a",hosts:[{id:"host-a"}]} as never,
    features:new Set(["project-profile-scope-v1","project-optional-director"]), byHost:{}, openAgent:opened,
    sessionAction:vi.fn(async()=>{}), refreshHostSidebar:vi.fn(async()=>{})});
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const reopen = async () => {
    await act(async () => root.render(null));
    await act(async () => root.render(h(NewAgentPage, {params:{host:target.hostId, project:"proj"}})));
  };
  const submit = async () => { await act(async () => { fx.submit!(); }); };
  const rename = async () => {
    const input = host.querySelector<HTMLInputElement>('[placeholder="agent-config.newAgent.namePlaceholder"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Renamed");
      input.dispatchEvent(new Event("input", { bubbles:true }));
    });
    expect(input.value).toBe("Renamed");
  };
  try {
    await reopen();
    await exercise({ host, submit, reopen, rename, created: () => fx.calls.filter(call => call.includes(":create:")), opened });
  } finally {
    act(() => root.unmount());
    host.remove();
    fx.result = null;
    target.hostId = "host-a";
    useApp.setState(initial,true);
    useUnresolvedCreate.setState({}, true);
    useRetainedCreate.setState({}, true);
  }
}

it("reports a simultaneous same-name create after remount and releases it when the first request settles", async () => {
  await exerciseCreate(async ({ host, submit, reopen, created, opened }) => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    fx.result = async () => { await held; fx.created = true; return {cutexSessionId:"new-agent"}; };
    try {
      await submit();
      await submit();
      expect(created()).toHaveLength(1);
      await reopen();
      await submit();
      expect(created()).toHaveLength(1);
      expect(host.textContent).toContain("agent-config.newAgent.createInFlight");
      expect(opened).not.toHaveBeenCalled();
    } finally {
      await act(async () => { release(); await held; });
    }
    expect(opened).toHaveBeenCalledExactlyOnceWith("new-agent", "host-a");
    fx.result = async () => { throw new Error("agent_name_taken: occupied"); };
    await submit();
    expect(created()).toHaveLength(2);
    expect(host.textContent).toContain("firstAgent.name");
    expect(opened).toHaveBeenCalledOnce();
  });
});

it.each(["request_outcome_unknown", "socket closed", "empty ID", "saved native"])(
  "keeps the original create guarded after editing the name when the reply is %s", async reason => {
    await exerciseCreate(async ({host, submit, rename, created, opened}) => {
      fx.result = async () => {
        if (reason === "empty ID") return {cutexSessionId:""};
        if (reason === "saved native") throw Object.assign(new Error("agent_name_reserved"), {
          code:"agent_name_reserved", details:{recovery:"inspectSavedNative",nativeThreadId:"thread"},
        });
        throw new Error(reason);
      };
      await submit();
      await rename();
      await submit();
      expect(created()).toHaveLength(1);
      expect(opened).not.toHaveBeenCalled();
      expect(host.textContent).toContain(reason === "saved native" ? "firstAgent.saved" : "firstAgent.createUnknown");
      expect(host.textContent?.includes("firstAgent.abandon")).toBe(reason !== "saved native");
      expect(host.querySelector<HTMLButtonElement>("[data-create]")!.disabled).toBe(true);
      expect(fx.calls.some(call => call.includes(":submit:"))).toBe(false);
    });
  },
);

it("dismisses an uncertain creation locally and only opens the original request after an explicit retry", async () => {
  await exerciseCreate(async ({host, submit, reopen, created, opened}) => {
    fx.result = async () => { throw new Error("request_outcome_unknown"); };
    await submit();
    const original = fx.lastCreate.requestId;
    expect(original).toEqual(expect.any(String));
    const abandon = [...host.querySelectorAll("button")].find(button => button.textContent === "firstAgent.abandon");
    await act(async () => abandon!.click());
    expect(host.textContent).toContain("firstAgent.abandoned");
    expect(created()).toHaveLength(1);
    expect(opened).not.toHaveBeenCalled();
    await reopen();
    expect(created()).toHaveLength(1);
    fx.result = null;
    await submit();
    expect(created()).toHaveLength(2);
    expect(fx.lastCreate.requestId).toBe(original);
    expect(opened).toHaveBeenCalledExactlyOnceWith("new-agent", "host-a");
    expect(fx.calls.some(call => call.includes(":submit:"))).toBe(false);
  });
});

it("keeps a dismissed create from replaying against a replacement host connection", async () => {
  const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
  await exerciseCreate(async ({host, submit, created, opened}) => {
    fx.result = async () => { throw new Error("request_outcome_unknown"); };
    await submit();
    const abandon = [...host.querySelectorAll("button")].find(button => button.textContent === "firstAgent.abandon");
    await act(async () => abandon!.click());
    fireHostReset("host-a");
    fx.result = null;
    await submit();
    expect(created()).toHaveLength(1);
    expect(opened).not.toHaveBeenCalled();
    expect(host.textContent).toContain("firstAgent.noReplay");
  });
});

it("allows a deliberate rename after a definitive refusal and runs only once on success", async () => {
  await exerciseCreate(async ({submit, rename, created, opened}) => {
    fx.result = async () => { throw new Error("agent_name_taken: occupied"); };
    await submit();
    await rename();
    fx.result = null;
    await submit();
    await submit();
    expect(created()).toHaveLength(2);
    expect(fx.lastCreate.name).toBe("Renamed");
    expect(opened).toHaveBeenCalledExactlyOnceWith("new-agent", "host-a");
    expect(fx.calls.filter(call => call.includes(":submit:"))).toHaveLength(1);
  });
});

it("keeps an unconfirmed restored draft on its original host, without blocking a different host", async () => {
  await exerciseCreate(async ({submit, reopen, rename, created, opened}) => {
    fx.result = async () => { throw new Error("request_outcome_unknown"); };
    await submit();
    fx.result = null;
    target.hostId = "host-b";
    await reopen();
    await submit();
    expect(opened).toHaveBeenCalledExactlyOnceWith("new-agent", "host-b");
    target.hostId = "host-a";
    await reopen();
    await rename();
    await submit();
    expect(created()).toEqual(["host-a:create:false", "host-b:create:false"]);
    expect(opened).toHaveBeenCalledOnce();
  });
});

it("explains a same-name guard held by another creator outside NewAgentPage", async () => {
  const { firstAgent } = await import("../src/renderer/src/lib/firstAgent");
  const { NO_PROGRESS } = await import("../src/renderer/src/lib/newAgentSteps");
  await exerciseCreate(async ({host, submit, created, opened}) => {
    let release!: (id: string) => void;
    const held = new Promise<string>(resolve => { release = resolve; });
    const other = firstAgent("host-a", {
      create: () => held, start: async () => {}, refresh: async () => {}, assignDirector: async () => {},
    }, {name:" new ", start:false, director:false}, NO_PROGRESS, () => {}, async () => {});
    try {
      await submit();
      expect(created()).toHaveLength(0);
      expect(host.querySelector("[data-new-agent-error]")?.textContent).toContain("agent-config.newAgent.createInFlight");
      expect(opened).not.toHaveBeenCalled();
    } finally {
      release("other");
      await other;
    }
    await submit();
    expect(created()).toHaveLength(1);
    expect(opened).toHaveBeenCalledExactlyOnceWith("new-agent", "host-a");
  });
});
