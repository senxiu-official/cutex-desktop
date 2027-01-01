// @vitest-environment jsdom
// 项目可用 Profile member tags (review of f8c0b4679, ui-design-language-review): one roster update walks the roster at
// most once for every tag, and one member's Profile change reads its project once.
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
it.each([[50,1],[100,1],[200,1],[400,1],[200,5]])("one unrelated session update, %i tags in %i projects",async(count,n)=>{
  const initial=useApp.getState();
  const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
  const active=Array.from({length:count},(_,i)=>({cutexSessionId:"s-"+i,profile:"base",revision:1}));
  let probes=0;
  const build=(instrument:boolean)=>({active,retired:[],hostRows:Object.fromEntries(active.map(({cutexSessionId},i)=>[cutexSessionId,instrument?{get projectId(){probes++;return "proj"+(i%n);}}:{projectId:"proj"+(i%n)}]))});
  useProfileScopes.setState({reads:{}});
  fx.counts=0;
  const state={hosts:{active:"local",hosts:[{id:"local"}]} as never,sidebar:build(true) as never,features,byHost:{}};
  const unrelated=()=>useApp.setState(s=>({sessions:{...s.sessions}}));
  try {
    useApp.setState(state);
    await act(async()=>root.render(h("div",{},...active.map(({cutexSessionId},i)=>h(MemberScopeTag,{key:cutexSessionId,hostId:"local",projectId:"proj"+(i%n),sessionId:cutexSessionId})))));
    expect(fx.counts).toBe(n);
    probes=0; unrelated(); const initialCount=probes;
    await act(async()=>{useApp.setState({sidebar:build(false) as never})});
    expect(fx.counts).toBe(n);
    const updated=build(false);updated.active=active.map((r,i)=>i===0?{...r,profile:"after"}:r);
    await act(async()=>{useApp.setState({sidebar:updated as never})});
    expect(fx.counts).toBe(n+1);
    await act(async()=>{useApp.setState({features:new Set<string>()})});
    expect(initialCount).toBeLessThanOrEqual(count);
  } finally {act(()=>root.unmount());host.remove();useApp.setState(initial,true)}
});
