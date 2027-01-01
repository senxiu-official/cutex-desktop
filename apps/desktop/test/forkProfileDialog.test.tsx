// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionForkPreview, SessionForkPreviewRequest } from "../src/shared/sessionFork";
const env=vi.hoisted(()=>({features:new Set(["session-fork-profile","session-fork-preview","profile-auto-pick"]),live:true,preview:vi.fn(),profiles:vi.fn(),models:vi.fn(),quota:vi.fn(),fork:vi.fn(),choose:vi.fn(),close:vi.fn(),resets:new Set<(host:string)=>void>()}));
vi.mock("../src/renderer/src/bridge",()=>({api:{},bridge:{},apiFor:()=>({profileModels:env.models,forkPreview:env.preview,profileAutoPick:env.quota})}));
vi.mock("../src/renderer/src/store",()=>({agentHost:()=>"host-A",featuresOf:()=>env.features,useApp:Object.assign((selector:(v:object)=>unknown)=>selector({}),{getState:()=>({forkSession:env.fork})})}));
vi.mock("../src/renderer/src/lib/profileSnapshot",()=>({loadProfileList:env.profiles}));
vi.mock("../src/renderer/src/lib/hostSwitch",()=>({captureHostAction:()=>()=>env.live,onHostSwitch:()=>()=>{},onHostReset:(fn:(host:string)=>void)=>{env.resets.add(fn);return()=>env.resets.delete(fn);}}));
vi.mock("../src/renderer/src/i18n",()=>({useI18n:()=>({t:(k:string,v?:Record<string,unknown>)=>v?`${k} ${Object.values(v).join(" ")}`:k})}));
// The dialog's own logic over a native stand-in; the real picker in this dialog (Escape, pick): forkProfileRealPicker.test.tsx.
vi.mock("../src/renderer/src/components/EntitySelect",()=>import("./helpers/entitySelectStub"));
import { ForkForm } from "../src/renderer/src/components/ForkForm";
vi.mock("../src/renderer/src/modules/app",()=>({services:{side:{open:env.choose}}}));
import { useAgentPageState } from "../src/renderer/src/lib/agentPageState";
import { requestFork } from "../src/renderer/src/lib/requestFork";

// The store double is too thin for the avatar stack (agent looks, Profile pictures): icons are stubbed.
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:Root,host:HTMLDivElement; const resolve=vi.fn();
function preview(request:SessionForkPreviewRequest={}):SessionForkPreview{return {contractVersion:2,cutexSessionId:"source",afterTurnId:request.afterTurnId??null,profile:request.profile??null,sourceProfile:"locked-source",sourceCliKind:"claude",sourceProviderFamily:"anthropic",targets:[
 {id:"b",name:"target-b",cliKind:"claude",providerFamily:"anthropic",eligible:true,reason:null},
 {id:"c",name:"target-c",cliKind:"claude",providerFamily:"anthropic",eligible:true,reason:null},
 {id:"wrong",name:"other-provider",cliKind:"codex",providerFamily:"openai-chatgpt",eligible:false,reason:{code:"provider_family_mismatch",message:"Different"}},
],eligible:true,reason:null,historyBytes:8*1024**2,historyBytesEstimate:"upperBound",historyBytesMeaning:"Includes later turns",coldCache:!!request.profile,boundaryNote:"Source obligations stay with source"};}
async function mount(){await act(async()=>root.render(h(ForkForm,{sessionId:"source",hostId:"host-A",afterTurnId:"turn-1",onBack:env.close})));}
async function select(value:string){await act(async()=>{const el=host.querySelector("select")!;el.value=value;el.dispatchEvent(new Event("change",{bubbles:true}));});}
async function submit(){await act(async()=>{host.querySelector("form")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));});}
const submitButton=()=>host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
beforeEach(()=>{env.features=new Set(["session-fork-profile","session-fork-preview","profile-auto-pick"]);env.live=true;env.preview.mockReset().mockImplementation(async(_id:string,request:SessionForkPreviewRequest)=>preview(request));env.profiles.mockReset().mockResolvedValue({profiles:[]});env.quota.mockReset().mockResolvedValue({providers:[{pick:{candidates:[{profile:"target-b",remainingPercent:42}]}}]});env.fork.mockReset().mockResolvedValue(undefined);env.choose.mockReset().mockResolvedValue(undefined);env.close.mockReset();resolve.mockReset();host=document.createElement("div");document.body.append(host);root=createRoot(host);});
afterEach(()=>{act(()=>root.unmount());host.remove();});
describe("fork profile choice",()=>{
 it("keeps a confirmed cross-account creation busy across tab remount and repeated opens",async()=>{
  let finish!:()=>void;
  env.fork.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
  await mount();
  await select("target-b");
  await submit();
  await submit();
  expect(env.fork).toHaveBeenCalledTimes(1);
  act(()=>root.render(null));
  env.choose.mockReturnValue({status:"opened"});
  await requestFork("source","turn-1","host-A");
  await mount();
  expect(submitButton().textContent).toBe("fork.profile.creating");
  await submit();
  await submit();
  expect(env.fork).toHaveBeenCalledTimes(1);
  await act(async()=>finish());
  expect(env.close).not.toHaveBeenCalled();
  expect(submitButton().textContent).toBe("conversation.fork.create");
 });
 it("locks synchronously, leaves another host free and cannot release a newer operation on reset",async()=>{
  let first!:()=>void, second!:()=>void;
  env.fork.mockImplementationOnce(()=>new Promise<void>(resolve=>{first=resolve;}));
  await mount();
  await act(async()=>{
   for(let i=0;i<2;i++)host.querySelector("form")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
  });
  expect(env.fork).toHaveBeenCalledTimes(1);
  act(()=>root.render(null));
  await act(async()=>root.render(h(ForkForm,{sessionId:"source",hostId:"host-B",afterTurnId:"turn-1",onBack:env.close})));
  await submit();
  expect(env.fork).toHaveBeenLastCalledWith("source","turn-1","host-B",undefined);
  act(()=>root.render(null));
  act(()=>env.resets.forEach(reset=>reset("host-A")));
  env.close.mockReset();
  env.fork.mockImplementationOnce(()=>new Promise<void>(resolve=>{second=resolve;}));
  await mount();
  await submit();
  await act(async()=>first());
  expect(submitButton().textContent).toBe("fork.profile.creating");
  await submit();
  expect(env.fork).toHaveBeenCalledTimes(3);
  expect(env.close).not.toHaveBeenCalled();
  await act(async()=>second());
  expect(env.close).toHaveBeenCalledOnce();
 });
 it("requires both the feature and matching runtime support before offering overrides",async()=>{
  env.features.add("session-fork-options");
  await mount();
  expect(host.querySelector("[data-fork-model]")).toBeNull();
  expect(host.querySelectorAll("[data-fork-policy] [role=radio]")).toHaveLength(2);
  expect(env.models).not.toHaveBeenCalled();
  await submit();
  expect(env.fork).toHaveBeenCalledWith("source","turn-1","host-A",undefined);
 });
 it("submits only explicit choices, hides hidden models and blocks invalid reminder counts",async()=>{
  env.features.add("session-fork-options");
  env.preview.mockImplementation(async(_id:string,q:SessionForkPreviewRequest)=>({...preview(q),modelOverridesSupported:true,limitedReminderSupported:true}));
  env.models.mockResolvedValue({models:[{id:"one",requestModel:"base",supportedReasoningEfforts:["high","low"]},{id:"other",requestModel:"base",visibility:"hide"}]});
  await mount();
  const set=(selector:string,value:string)=>{
   const el=host.querySelector<HTMLInputElement|HTMLSelectElement>(selector)!;
   act(()=>{
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value")!.set!.call(el,value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement?"change":"input",{bubbles:true}));
   });
  };
  expect(host.querySelector('[data-fork-model] option[value="other"]')).toBeNull();
  set("[data-fork-name]","  Alpha  ");
  set("[data-fork-model]","one");
  set("[data-fork-effort]","high");
  const radios=host.querySelectorAll<HTMLButtonElement>("[data-fork-policy] [role=radio]");
  expect(radios).toHaveLength(4);
  act(()=>radios[2]!.click());
  set("input[type=number]","0");
  await submit();
  expect(env.fork).not.toHaveBeenCalled();
  set("input[type=number]","4");
  await submit();
  expect(env.fork).toHaveBeenCalledWith("source","turn-1","host-A",undefined,{name:"Alpha",model:"one",reasoningEffort:"high",reminderPolicy:{mode:"firstN",limit:4}});
 });
 it("refreshes profile facts before preview and defaults to the unchanged-profile operation",async()=>{
  await mount();expect(env.profiles.mock.invocationCallOrder[0]).toBeLessThan(env.preview.mock.invocationCallOrder[0]!);
  expect(host.querySelector("select")!.value).toBe("");expect([...host.querySelectorAll("option")].map(o=>o.value)).toEqual(["","target-b","target-c"]);
  await submit();expect(env.fork).toHaveBeenCalledWith("source","turn-1","host-A",undefined);expect(env.close).toHaveBeenCalledOnce();
 });
 it("shows size, cold cache and available quota, and requires an inline second click before cross-profile mutation",async()=>{
  await mount();await select("target-b");expect(host.textContent).toContain("8 MiB");expect(host.textContent).toContain("fork.profile.coldCache");expect(host.textContent).toContain("42");expect(host.textContent).toContain("fork.profile.sizeEstimate");
  await submit();expect(env.fork).not.toHaveBeenCalled();expect(submitButton().textContent).toBe("fork.profile.confirm");
  await submit();expect(env.fork).toHaveBeenCalledWith("source","turn-1","host-A","target-b");
 });
 it("changing selection disarms the confirm",async()=>{await mount();await select("target-b");await submit();await select("target-c");expect(submitButton().textContent).toBe("conversation.fork.review");expect(env.fork).not.toHaveBeenCalled();});
 it("allows an eligible target with unknown size but never bypasses an authoritative refusal",async()=>{
  await mount();env.preview.mockImplementation(async(_id:string,req:SessionForkPreviewRequest)=>({...preview(req),historyBytes:null,historyBytesEstimate:"unavailable"}));await select("target-b");expect(host.textContent).toContain("fork.profile.historyUnknown");expect(submitButton().disabled).toBe(false);await submit();expect(env.fork).not.toHaveBeenCalled();await submit();expect(env.fork).toHaveBeenCalledTimes(1);
  env.preview.mockImplementation(async(_id:string,req:SessionForkPreviewRequest)=>({...preview(req),eligible:false,reason:{code:"profile_fork_disallowed",message:"disabled"}}));await select("target-c");expect(submitButton().getAttribute("aria-disabled")).toBe("true");expect(host.textContent).toContain("fork.error.disallowed");
 });
 it.each(["preview","eligibility","submit"])("explains the endpoint-switch history restriction on %s and blocks another submit",async stage=>{
  const code="same_service_history_replay_unsupported";
  const refusal=new Error(`Error invoking remote method 'fork': CutexApiError: ${code}: cannot replay`);
  if(stage==="preview")env.preview.mockRejectedValueOnce(refusal);
  if(stage==="eligibility")env.preview.mockResolvedValueOnce({...preview({afterTurnId:"turn-1"}),eligible:false,reason:{code,message:"cannot replay"}});
  if(stage==="submit")env.fork.mockRejectedValueOnce(refusal);
  await mount();
  if(stage==="submit")await submit();
  expect(host.textContent).toContain("sameService.historyBlocked");
  expect(host.textContent).not.toContain("fork.error.unsupported");
  expect(submitButton().dataset.tip).toBe("sameService.historyBlocked");
  await submit();
  expect(env.fork).toHaveBeenCalledTimes(stage==="submit"?1:0);
  expect(env.close).not.toHaveBeenCalled();
 });
 it("keeps a plain signature-rejection error in the chooser and never retries automatically",async()=>{
  await mount();await select("target-b");await submit();env.fork.mockRejectedValueOnce(new Error("fork_history_signature_rejected"));await submit();expect(host.querySelector('[role="alert"]')?.textContent).toBe("fork.error.signature");expect(env.fork).toHaveBeenCalledTimes(1);expect(env.close).not.toHaveBeenCalled();
 });
 it("drops an older preview when selections complete out of order",async()=>{
  await mount();let oldResolve!:(v:SessionForkPreview)=>void;env.preview.mockImplementation((_id:string,req:SessionForkPreviewRequest)=>req.profile==="target-b"?new Promise<SessionForkPreview>(yes=>{oldResolve=yes;}):Promise.resolve({...preview(req),historyBytes:2048}));
  await select("target-b");await select("target-c");await act(async()=>oldResolve({...preview({afterTurnId:"turn-1",profile:"target-b"}),historyBytes:999}));expect(host.querySelector("select")!.value).toBe("target-c");expect(host.textContent).toContain("2 KiB");expect(host.textContent).not.toContain("999");
 });
 it("cannot overwrite a new source-family quota with an older snapshot response",async()=>{
  let oldQuota!:(value:unknown)=>void;
  env.quota.mockImplementation(({provider}:{provider:string})=>provider==="anthropic"?new Promise(yes=>{oldQuota=yes;}):Promise.resolve({providers:[{pick:{candidates:[{profile:"target-c",remainingPercent:18}]}}]}));
  env.preview.mockImplementation(async(_id:string,req:SessionForkPreviewRequest)=>({...preview(req),sourceProviderFamily:req.profile==="target-c"?"new-family":"anthropic"}));
  await mount();await select("target-c");await act(async()=>oldQuota({providers:[{pick:{candidates:[{profile:"target-c",remainingPercent:99}]}}]}));
  expect(host.textContent).toContain("fork.profile.quota 18");expect(host.textContent).not.toContain("fork.profile.quota 99");
 });
 it("an expired host connection cannot submit and late completion cannot close a newer dialog",async()=>{
  await mount();env.live=false;await submit();expect(env.fork).not.toHaveBeenCalled();env.live=true;let complete!:()=>void;env.fork.mockImplementationOnce(()=>new Promise<void>(yes=>{complete=yes;}));await submit();act(()=>root.render(null));await act(async()=>complete());expect(env.close).not.toHaveBeenCalled();
 });
 it("keeps the same-profile operation available if preflight is absent, while not calling unsupported routes",async()=>{
  env.features.delete("session-fork-preview");await mount();expect(env.preview).not.toHaveBeenCalled();expect(host.querySelector("[data-fork-policy]")).toBeNull();await submit();expect(env.fork).toHaveBeenCalledWith("source","turn-1","host-A",undefined);
 });
});
describe("fork entry capability",()=>{
 it("opens the page for the exact source, even on an old host, without creating a fork",async()=>{
   env.choose.mockReturnValue({status:"opened"});
   env.features.clear();
   await requestFork("source","turn-1","host-A");
   expect(env.choose).toHaveBeenCalledWith("conversation.agentView",{},expect.objectContaining({binding:{kind:"agent",hostId:"host-A",sessionId:"source"}}));
   expect(useAgentPageState.getState().sub["host-A\nsource"]).toBe("conversation.fork:turn-1");
   await requestFork("source",null,"host-A");
   expect(useAgentPageState.getState().sub["host-A\nsource"]).toBe("conversation.fork:");
   expect(env.fork).not.toHaveBeenCalled();
 });
});
