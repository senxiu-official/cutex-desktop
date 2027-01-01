// @vitest-environment jsdom
// Ctrl+K looks a whole artifact ID up on every connected host with artifacts, whatever the view scope and whether
// that host's sidebar arrived (review 0005c0c1 P2·3; harness from the review's evidence). Off hosts are not asked.
import {act,createElement as h} from 'react'
import {createRoot} from 'react-dom/client'
import {it,vi,expect} from 'vitest'
import {ARTIFACTS_FEATURE} from '../src/shared/artifactStore'
import { HOST_PALETTE, type HostsState, type HostView, type ViewScope } from "../src/shared/hosts";
import type { DaemonState } from "../src/shared/ipc";
import { resolveHostScope, type HostDataSource } from "../src/renderer/src/lib/hostScope";

const online = (hostId: string): DaemonState => ({ kind: "connected", baseUrl: "mock://", hostId });
const build = (release: string | null, commit = "5f30a7cad4dcd8435e797592a380349df509e35d") => ({ version: "0.1.0", release, commit, builtAt: null, profile: "release", channel: "main" }) as never;
const WORKSTATION = "ssh-aaaa1111";
const ALPHA = "ssh-bbbb2222";

function state(scope: ViewScope, active = "local"): HostsState {
  const hosts: HostView[] = [
    { id: "local", kind: "local", label: "HOST-A", target: null, remotePort: null, cutexPath: null, paired: true, lastConnectedAt: null, autoConnect: true, color: HOST_PALETTE[0], platform: "windows", conn: { epoch: "e-local", tunnel: null, daemon: online("HOST-A"), cutexBuild: build("r224") } },
    { id: WORKSTATION, kind: "ssh", label: "workstation", target: "workstation", remotePort: 24270, cutexPath: "cutex", paired: true, lastConnectedAt: null, autoConnect: false, color: "#f97316", platform: "linux", conn: { epoch: "e-t", tunnel: { status: "up", localPort: 1, error: null, attempt: 0, retryAt: null, upSince: 1 }, daemon: online("WORKSTATION"), cutexBuild: build("r217") } },
    { id: ALPHA, kind: "ssh", label: "alpha", target: "alpha", remotePort: 24270, cutexPath: "cutex", paired: true, lastConnectedAt: null, autoConnect: true, color: "#a855f7", platform: "macos" },
  ];
  return { scope, active, startOn: "last", hosts, groups: [{ id: "grp-work", name: "work", hosts: ["local", WORKSTATION] }], tunnel: null, weakSecretStorage: false };
}

const source = (hosts: HostsState, extra: Partial<HostDataSource> = {}): HostDataSource => ({
  hosts,
  daemon: online("HOST-A"),
  features: new Set(["a"]),
  featuresKnown: true,
  sidebar: null,
  approvals: [{ approvalId: "x" } as never],
  services: null,
  byHost: { [WORKSTATION]: { daemon: online("WORKSTATION"), features: new Set(["b"]), featuresKnown: true, sidebar: null, approvals: [{ approvalId: "x" } as never, { approvalId: "y" } as never], services: null } },
  ...extra,
});
const f=vi.hoisted(()=>({scoped:null as any, state:null as any}))
vi.mock('../src/renderer/src/i18n',()=>({useI18n:()=>({t:(k:string)=>k})}))
vi.mock('../src/renderer/src/lib/scopedSidebarView',()=>({useScopedSidebar:()=>f.scoped,useScopedAttention:()=>({signals:{}})}))
vi.mock('../src/renderer/src/lib/lazyPage',()=>({preloadPage(){}}))
vi.mock('../src/renderer/src/store',()=>({useApp:Object.assign((fn:any)=>fn(f.state),{getState:()=>f.state}),featuresOf:(s:any,id:string)=>s.hosts.active===id?s.features:s.byHost[id]?.features??new Set()}))
vi.mock('../src/renderer/src/modules/app',()=>({services:{daemonFor:(id:string)=>({artifactStoreResolve:async()=>[]})}}))
vi.mock('../src/renderer/src/modules/react',()=>({useSlot:()=>[]}))
vi.mock('../src/renderer/src/modules/quick-switch/items',()=>({agentItems:()=>[],serviceItems:()=>[],artifactItems:()=>[],pageItems:()=>[],projectItems:()=>[],shelfPageItems:()=>[],newShelfPageItem:()=>({})}))
vi.mock('../src/renderer/src/modules/quick-switch/pinyin',()=>({pinyinNow:()=>({}),withPinyin:()=>[]}))
vi.mock('../src/renderer/src/modules/quick-switch/shelfPages',()=>({readShelfPages:()=>[]}))
vi.mock('../src/renderer/src/lib/paNames',()=>({usePaAgentsVersion:()=>0,paHostKeys:()=>({projects:[]})}))
vi.mock('../src/renderer/src/lib/projectPages',()=>({}))
vi.mock('../src/renderer/src/lib/projectTabsView',()=>({}))
vi.mock('../src/renderer/src/lib/projectAddonsView',()=>({}))
vi.mock('../src/renderer/src/lib/shelfPages',()=>({}))
import {usePaletteItems} from '../src/renderer/src/modules/quick-switch/useItems'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true
it.each([['one-host scope','host','live'],['all hosts','all','live'],['no sidebar yet','all','loading']])('every connected host with artifacts: %s',async(_name,kind,remote)=>{
 const hosts=state((kind==='all'?{kind:'all'}:{kind:'host',id:'local'}) as ViewScope)
 const s:any=source(hosts)
 s.features=new Set([ARTIFACTS_FEATURE]);s.byHost[WORKSTATION].features=new Set([ARTIFACTS_FEATURE])
 const scope=resolveHostScope(s)
 f.scoped={scope,model:{groups:[],chats:[]},hosts:scope.hostsInScope.map((look:any)=>({look,state:!look.connected?'offline':look.id===WORKSTATION?remote:'live'}))}
 f.state=s
 const root=createRoot(document.createElement('div'))
 let actual:unknown[]=[]
 function Probe(){actual=usePaletteItems().artifactHosts;return null}
 await act(async()=>{root.render(h(Probe))})
 // ALPHA has no connection; WORKSTATION is connected but outside a one-host scope or without its sidebar yet.
 expect(actual).toEqual([{id:'local',label:'HOST-A'},{id:WORKSTATION,label:'workstation'}])
 await act(async()=>{root.unmount()})
})
it('a connected host without the artifacts feature is not asked',async()=>{
 const s:any=source(state({kind:'all'} as ViewScope))
 s.features=new Set([ARTIFACTS_FEATURE])
 const scope=resolveHostScope(s)
 f.scoped={scope,model:{groups:[],chats:[]},hosts:[]}
 f.state=s
 const root=createRoot(document.createElement('div'))
 let actual:unknown[]=[]
 function Probe(){actual=usePaletteItems().artifactHosts;return null}
 await act(async()=>{root.render(h(Probe))})
 expect(actual).toEqual([{id:'local',label:'HOST-A'}])
 await act(async()=>{root.unmount()})
})
// Review 0810850a P3: a host retrying its connection keeps its features but cannot answer; it is not asked.
it('a host that is not online now is not asked',async()=>{
 const hosts=state({kind:'all'} as ViewScope)
 const view=hosts.hosts[1]! as any
 view.conn={...view.conn,tunnel:{status:'retrying',localPort:1,error:'timeout',attempt:2,retryAt:Date.now()+5000,upSince:null},daemon:{kind:'disconnected'}}
 const s:any=source(hosts)
 s.features=new Set([ARTIFACTS_FEATURE]);s.byHost[WORKSTATION].features=new Set([ARTIFACTS_FEATURE]);s.byHost[WORKSTATION].daemon={kind:'disconnected'}
 const scope=resolveHostScope(s)
 expect(scope.hosts.find((h)=>h.id===WORKSTATION)).toMatchObject({connected:true})
 f.scoped={scope,model:{groups:[],chats:[]},hosts:[]}
 f.state=s
 const root=createRoot(document.createElement('div'))
 let actual:unknown[]=[]
 function Probe(){actual=usePaletteItems().artifactHosts;return null}
 await act(async()=>{root.render(h(Probe))})
 expect(actual).toEqual([{id:'local',label:'HOST-A'}])
 await act(async()=>{root.unmount()})
})
