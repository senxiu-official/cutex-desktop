// @vitest-environment jsdom
// 项目可用 Profile in 换 Profile (owner 2026-12-15; review of 88b3e60d, ui-design-language-review): the conversation's host
// list and scope tag the targets; the owner may switch outside the list; the member tag follows a switch that lands
// after the turn.
import { act, createElement as h } from "react";
import {createRoot} from "react-dom/client";
import {expect, it, vi} from "vitest";
const fx=vi.hoisted(()=>({calls:[] as string[], switched:[] as string[], counts:0, outside:true, claude:false, readAccounts:vi.fn()}));
const profiles=(id:string)=>({defaultProfile:"base",profiles:["base","Shared","Extra"].map(name=>({id:id+"-"+name, name,cliKind:fx.claude?"claude":"codex",claudeAccount:name==="Shared"?"ca-target":"ca-source",allowSessionSwitch:true}))});
const api=(hostId:string)=>({
  listProfiles:async()=>{fx.calls.push("profiles:"+hostId);return profiles(hostId);},
  claudeAccounts:()=>fx.readAccounts(hostId),
  projectProfileScope:async(p:string)=>{fx.calls.push("scope:"+hostId);++fx.counts;return {ok:true,value:{revision:1,allowedProfileIds:[hostId+"-Shared"],defaultProfileId:hostId+"-Shared",outOfScopeMemberSessionIds:fx.outside?["member"]:[]}}},
  switchProfile:async (sid:string,name:string,when:string)=>{fx.switched.push(hostId+":"+name+":"+when);return {status:when==="now"?"done":"scheduled"}}
});

it("keeps a new host's Claude target disabled until its own account information can be read", async () => {
  const initial = useApp.getState();
  const accountFeatures = new Set(["claude-accounts", "claude-account-switch"]);
  const source = { active: [{ cutexSessionId: "member", revision: 1, claudeAccount: { id: "ca-source", kind: "subscription" }, claudeAccountSwitch: true }], retired: [] };
  const subscription = { accounts: [{ id: "ca-target", kind: "subscription" }] };
  let rejectRemote!: (reason: Error) => void;
  const remoteRead = new Promise<typeof subscription>((_resolve, reject) => { rejectRemote = reject; });
  fx.claude = true;
  fx.switched = [];
  fx.readAccounts.mockReset().mockResolvedValueOnce(subscription).mockReturnValueOnce(remoteRead).mockResolvedValueOnce(subscription);
  useApp.setState({
    hosts: { active: "local", hosts: [{ id: "local" }, { id: "other" }] } as never,
    sidebar: source as never,
    features: accountFeatures,
    byHost: { other: { sidebar: source, features: accountFeatures } } as never,
  });
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  const render = (hostId: string) => h(ConversationScope.Provider, { value: { hostId, paneId: "main", sessionId: "member", focused: true, visible: true } },
    h(ProfileSwitch, { profile: "base", sessionId: "member", busy: false }));
  const trigger = () => element.querySelector<HTMLButtonElement>("[data-testid=profile-switch-select]")!;
  const target = (value = "Shared") => document.querySelector<HTMLButtonElement>(`[role=option][data-value="${value}"]`)!;
  const open = async () => {
    if (trigger().getAttribute("aria-expanded") !== "true") await act(async () => trigger().click());
  };
  try {
    await act(async () => root.render(render("local")));
    await open();
    expect(target().getAttribute("aria-disabled")).not.toBe("true");
    await act(async () => root.render(render("other")));
    await open();
    expect(target().getAttribute("aria-disabled")).toBe("true");
    expect(target("Extra").getAttribute("aria-disabled")).not.toBe("true");
    await act(async () => rejectRemote(new Error("fixture read failed")));
    expect(element.textContent).toContain("composer.switch.claudeAccountUnknown");
    expect(target().getAttribute("aria-disabled")).toBe("true");
    const retry = Array.from(element.querySelectorAll("button")).find((button) => button.textContent === "hostAction.retry")!;
    await act(async () => retry.click());
    await open();
    expect(target().getAttribute("aria-disabled")).not.toBe("true");
    await act(async () => target().click());
    expect(fx.readAccounts.mock.calls).toEqual([["local"], ["other"], ["other"]]);
    expect(fx.switched).toEqual(["other:Shared:afterTurn"]);
  } finally {
    act(() => root.unmount());
    element.remove();
    useApp.setState(initial, true);
    fx.claude = false;
  }
});
vi.mock("../src/renderer/src/bridge",()=>({api:api("local"),apiFor:api,bridge:{on:()=>()=>{}},onEvent:()=>()=>{},cleanIpcMessage:(msg:string)=>msg}));
vi.mock("../src/renderer/src/i18n",async (o)=>({...await o<object>(),useI18n:()=>({t:(key:string)=>key,locale:"en"})}));
vi.mock("../src/renderer/src/components/ProfileAvatar",()=>({ProfileAvatar:()=>null}));
vi.mock("../src/renderer/src/lib/modelDisplay",async(o)=>({...await o<object>(),useModelName:()=>()=>""}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const {useApp}=await import("../src/renderer/src/store");
const {ConversationScope}=await import("../src/renderer/src/lib/conversationScope");
const {ProfileSwitch}=await import("../src/renderer/src/components/ProfileSwitch");
const {MemberScopeTag}=await import("../src/renderer/src/components/ProfileScopeTag");
const {useProfileScopes}=await import("../src/renderer/src/lib/profileScope");
const sidebar=(profile:string)=>({active:[{cutexSessionId:"member",profile,revision:profile==="base"?1:2}],retired:[],hostRows:{member:{projectId:"proj"}}});
const features=new Set(["project-profile-scope-v1"]);
it.each(["remote", "override", "scheduled"])("ProfileSwitch %s",async (name)=>{
  fx.calls=[];fx.switched=[];fx.counts=0;fx.outside=true;
  const hostId=name==="remote"?"other":"local";
  const initial=useApp.getState();
  useProfileScopes.setState({reads:{}});
  useApp.setState({hosts:{active:"local",hosts:[{id:"local"},{id:"other"}]} as never,sidebar:sidebar("base") as never,features,byHost:{other:{sidebar:sidebar("base"),features}} as never});
  const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
  try {
    const render=(profile:string)=>h(ConversationScope.Provider,{value:{hostId,paneId:"main",sessionId:"member",focused:true,visible:true}},
      h(ProfileSwitch,{profile,sessionId:"member",busy:name==="scheduled"}),h(MemberScopeTag,{hostId,projectId:"proj",sessionId:"member"}));
    await act(async()=>root.render(render("base")));
    // 切换账号 is one dropdown (owner 2026-12-16): open it, then the rows name each account with its scope word.
    await act(async()=>host.querySelector<HTMLButtonElement>("[data-testid=profile-switch-select]")!.click());
    const target=(what:string)=>document.querySelector<HTMLButtonElement>(`[role=option][data-value="${what}"]`)!;
    expect(target("base").getAttribute("aria-selected")).toBe("true");
    if(name==="remote"){
      expect(target("Shared").textContent).toContain("profileScope.tag.default");
    } else if(name==="override"){
      expect(target("Extra").textContent).toContain("profileScope.tag.out");
      await act(async()=>target("Extra").click());
      expect(fx.switched).toEqual(["local:Extra:now"]);
    } else {
      await act(async()=>target("Shared").click());
      expect(fx.switched).toEqual(["local:Shared:afterTurn"]);
      expect(host.querySelector("[data-member-scope-out]")).not.toBeNull();
      const before=fx.counts;
      fx.outside=false;
      await act(async()=>{ useApp.setState({sidebar:sidebar("Shared") as never});root.render(render("Shared")); });
      expect(host.querySelector("[data-member-scope-out]")).toBeNull();
    }
  } finally {act(()=>root.unmount());host.remove();useApp.setState(initial,true)}
});
