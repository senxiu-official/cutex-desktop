// @vitest-environment jsdom
// 项目可用 Profile (review of f8c0b4679, ui-design-language-review): the member tags follow a switch that lands while
// nothing showed them (the menu closed), and members joining or leaving the project.
import { act, createElement as h } from "react";
import {createRoot} from "react-dom/client";
import {expect, it, vi} from "vitest";
const fx=vi.hoisted(()=>({calls:[] as string[], switched:[] as string[], counts:0, outside:true}));
const profiles=(id:string)=>({defaultProfile:"base",profiles:["base","Shared","Extra"].map(name=>({id:id+"-"+name, name,cliKind:"codex",allowSessionSwitch:true}))});
const api=(hostId:string)=>({
  listProfiles:async()=>{fx.calls.push("profiles:"+hostId);return profiles(hostId);},
  projectProfileScope:async(p:string)=>{fx.calls.push("scope:"+hostId);++fx.counts;return {ok:true,value:{revision:1,allowedProfileIds:[hostId+"-Shared"],defaultProfileId:hostId+"-Shared",outOfScopeMemberSessionIds:fx.outside?["member"]:[]}}},
  switchProfile:async (sid:string,name:string,when:string)=>{fx.switched.push(hostId+":"+name+":"+when);return {status:when==="now"?"done":"scheduled"}}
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
it.each(["mounted","closed","closed-join","closed-leave"])("a scheduled switch then open the roster: %s",async(path)=>{
  const initial=useApp.getState(),hostId="local";
  useProfileScopes.setState({reads:{}});
  fx.calls=[];fx.counts=0;fx.outside=path!=="closed-leave";fx.switched=[];
  const start=path==="closed-leave"?"Shared":"base",end=start==="base"?"Shared":"Extra";
  useApp.setState({hosts:{active:"local",hosts:[{id:"local"}]} as never,sidebar:sidebar(start) as never,features,byHost:{}});
  const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
  const row=()=>h(MemberScopeTag,{hostId,projectId:"proj",sessionId:"member"});
  const sw=()=>h(ConversationScope.Provider,{value:{hostId,paneId:"main",sessionId:"member",focused:true,visible:true}},h(ProfileSwitch,{profile:start,sessionId:"member",busy:true}));
  try {
    await act(async()=>root.render(sw()));
    await act(async()=>host.querySelector<HTMLButtonElement>("[data-testid=profile-switch-select]")!.click());
    const target=document.querySelector<HTMLButtonElement>(`[role=option][data-value="${end}"]`)!;
    await act(async()=>target.click());
    expect(fx.switched).toEqual(["local:"+end+":afterTurn"]);
    if (path!=="mounted") await act(async()=>root.render(null));
    if (path==="closed-join") await act(async()=>{useApp.setState({sidebar:{active:[],retired:[],hostRows:{}} as never})});
    fx.outside=!fx.outside;
    await act(async()=>{useApp.setState({sidebar:sidebar(end) as never})});
    await act(async()=>root.render(row()));
    const actual=!!host.querySelector("[data-member-scope-out]");
    expect(actual).toBe(fx.outside);
  } finally {act(()=>root.unmount());host.remove();useApp.setState(initial,true)}
});
