// @vitest-environment jsdom
// 项目可用 Profile (review of b343d8f41, ui-design-language-review): a host connection replaced or the capability
// withdrawn while no page shows the scope drops its reads, so a New Agent page opened later reads the current default.
import { act, createElement as h, isValidElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ focus: "host-a", calls: [] as string[], created: false, profiles: null as any, catalog: null as any, catalogState: "ready", validateModel: false, submit: null as null | (() => void), dock: false, draftProject: "proj", lastCreate: null as any }));
const snapshot = () => ({
  active: fx.created ? [{ cutexSessionId: "new-agent", displayName: "New", revision: 3, avatar: null, avatarMode: null, runtime: { status: "offline", runtimeGeneration: 7 } }] : [],
  retired: [], hostRows: {},
  projects: { projects: [{ project_id: "proj2", lifecycle: "active", authority_epoch: 2, project_revision: 4, workspace_root: "/other", presentation: { display_name: "Other", badge_label: "O" } }, { project_id: "proj", lifecycle: "active", authority_epoch: 2, project_revision: 4, workspace_root: "/work", presentation: { display_name: "Project", badge_label: "P" } }] },
});
const {fireHostReset}=await import("../src/renderer/src/lib/hostSwitch");
let newPolicy=false;
function hostApi(id: string) {
  return {
    projectProfileScope: async (projectId:string) => {
       fx.calls.push("scope:"+projectId);
       if(newPolicy)return {ok:true,value:{revision:2,allowedProfileIds:["normal"],defaultProfileId:"normal",outOfScopeMemberSessionIds:[]}};
       return {ok:true, value:{revision:1, allowedProfileIds:projectId==="proj"?["pro"]:["normal"], defaultProfileId:projectId==="proj"?"pro":null, outOfScopeMemberSessionIds:[]}};
    },
    listProfiles: async () => fx.profiles ?? ({ profiles: [], defaultProfile: null }),
    profileAutoPick:async()=>({available:true,providers:[{provider:"openai",pick:{pickedId:"normal",picked:"normal",candidates:[],excluded:[]}}]}),
    profileModels: async () => { if (fx.catalogState === "pending") return new Promise(() => {}); if (fx.catalogState === "failed") throw new Error("offline"); return fx.catalog; },
    sidebar: async () => { fx.calls.push(`${id}:sidebar`); return snapshot(); },
    createAgent: async (request: { start: boolean }) => {
      fx.lastCreate = request;
      fx.calls.push(`${id}:create:${request.start}`);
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
  useTargetFeatures: () => new Set(["project-optional-director", "project-profile-scope-v1","profile-auto-pick", ...(fx.validateModel ? ["human-create-session"] : [])]), useTargetSidebar: () => snapshot(),
}));
const target = { hostId: "host-a", look: { label: "A", indicator: { status: "online" } }, mode: "all", setHostId: () => {} };
vi.mock("../src/renderer/src/lib/useCreateHost", () => ({ useCreateHost: () => target, rememberCreateHost: () => {} }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ focus: fx.focus, hosts: [{ connected: true }, { connected: true }], host: () => null }) }));
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({ ...await original<object>(), cachedProfileList: () => fx.profiles ?? ({ profiles: [], defaultProfile: null }), loadProfileList: async () => fx.profiles ?? ({ profiles: [], defaultProfile: null }) }));
vi.mock("../src/renderer/src/lib/avatarStyleAssign", async (original) => ({ ...await original<object>(), newAgentStyleAvatar: () => null }));
vi.mock("../src/renderer/src/lib/componentView", () => ({ useComponentState: () => ({ state: { kind: "body" } }) }));
const {dropNewAgentDraft,keptNewAgentDraft,noteNewAgentProfile}=await import("../src/renderer/src/lib/newAgentReturn");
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
  newPolicy=false;
  fx.profiles={defaultProfile:"normal",profiles:["normal","pro"].map(n=>({id:n,name:n,providerFamily:"openai",autoPick:name==="auto-pick",cliKind:"codex",model:"gpt-6.1-sol",authKind:"chatgpt"}))};
  fx.calls=[];fx.dock=true;fx.draftProject="proj";fx.lastCreate=null;fx.created=false;
  const initial=useApp.getState(); const host=document.createElement("div"); document.body.append(host); const root=createRoot(host);
  useProfileScopes.setState({reads:{}});
  useApp.setState({sidebar:snapshot() as never,hosts:{active:"host-a",hosts:[{id:"host-a",conn:{epoch:"connection1"}}]} as never,features:new Set(["project-profile-scope-v1","project-optional-director"]),byHost:{},openAgent:vi.fn(async()=>{}),sessionAction:vi.fn(async()=>{}),refreshHostSidebar:vi.fn(async()=>{})});
  const shown=()=>host.querySelector("[data-shown]")?.getAttribute("data-shown");
  try {
    useApp.setState({openSettings:vi.fn()});
    dropNewAgentDraft();
    await act(async()=>root.render(h(NewAgentPage,{params:{host:"host-a",project:"proj"}})));
    const input=host.querySelector<HTMLInputElement>('[placeholder="agent-config.newAgent.namePlaceholder"]')!;
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"New");input.dispatchEvent(new Event("input",{bubbles:true}))});
    expect(input.value).toBe("New");
    expect(shown()).toBe("pro");
    if(name!=="mounted")await act(async()=>root.render(null));
    if(name!=="capability-only")await act(async()=>fireHostReset("host-a"));
    await act(async()=>{useApp.setState({features:new Set(),featuresKnown:false,sidebar:null})});
    const afterLoss=useProfileScopes.getState().reads["host-a\nproj"]?.value?.revision;
    newPolicy=true;
    await act(async()=>{useApp.setState({hosts:{active:"host-a",hosts:[{id:"host-a",conn:{epoch:name==="capability-only"?"connection1":"connection2"}}]} as never,sidebar:snapshot() as never,featuresKnown:true,features:new Set(["project-profile-scope-v1","project-optional-director"])})});
    if(name!=="mounted")await act(async()=>root.render(h(NewAgentPage,{params:{host:"host-a",project:"proj"}})));
    const input2=host.querySelector<HTMLInputElement>('[placeholder="agent-config.newAgent.namePlaceholder"]')!;
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input2,"New Again");input2.dispatchEvent(new Event("input",{bubbles:true}))});
    await act(async()=>{fx.submit?.()});
    expect(fx.lastCreate?.projectId).toBe("proj");
    expect(fx.lastCreate?.profile).toBe("normal");
  }finally{act(()=>root.unmount());host.remove();useApp.setState(initial,true);}
};
it.each(["mounted","closed-reset","capability-only"])("project default after host loses then regains scope while form is %s",run);
