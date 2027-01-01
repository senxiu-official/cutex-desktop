// @vitest-environment jsdom
// 项目可用 Profile (review of f8c0b4679, ui-design-language-review): a save reply or a read never steps back to an older revision; a host that drops the capability takes no late reply.
// 项目可用 Profile (owner 2026-12-15), renderer side: 项目 › 设置 › 可用 Profile (module profile-scope) edits the list and the
// default and saves the whole setting with its revision; the save waits with its reason (nothing changed, a default
// that is not ticked); an ID the host no longer has stays by its ID and can be removed; a conflict reads again. The tags:
// 「项目默认」 / 「范围外」 beside a Profile choice, 「不在项目可用范围」 on a member. Nothing without the capability.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  features: new Set(["project-profile-scope-v1"]),
  value: { revision: 3, allowedProfileIds: ["gamma", "old-relay"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: ["alden"] } as Record<string, unknown>,
  reads: 0, noList: false, pendingRead: null as Promise<unknown> | null,
  writes: [] as unknown[],
  writeResult: null as unknown,
  toasts: [] as string[],
  sidebar: { active: [{ cutexSessionId: "alden", displayName: "Alden" }], retired: [], hostRows: { alden: { projectId: "desktop" } } },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m, bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => ({
    projectProfileScope: async () => (fx.reads++, fx.pendingRead ?? { ok: true, value: structuredClone(fx.value) }),
    setProjectProfileScope: async (_p: string, write: unknown) => (fx.writes.push(write), fx.writeResult ?? { ok: true, value: { ...(write as object), revision: 4, outOfScopeMemberSessionIds: [] } }),
  }),
}));
const profiles = [
  { id: "gamma", name: "gamma", cliKind: "codex" },
  { id: "pro", name: "pro", cliKind: "codex" },
];
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({
  ...(await original<object>()),
  cachedProfileList: () => fx.noList ? null : ({ defaultProfile: "gamma", profiles }),
  loadProfileList: async () => { if (fx.noList) throw Error("GET /v2/profiles failed"); return { defaultProfile: "gamma", profiles }; },
  onProfileListChange: () => () => {},
}));
vi.mock("../src/renderer/src/components/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({ ...(await original<object>()), useHostData: () => ({ daemon: { kind: "connected" } }) }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: (m: string) => fx.toasts.push(m) }));
vi.mock("../src/renderer/src/store", async (original) => ({
  ...(await original<object>()),
  featuresOf: () => fx.features,
  sidebarOf: () => fx.sidebar,
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProfileScopeEditor } = await import("../src/renderer/src/modules/profile-scope/Editor");
const { ProfileScopeTag, MemberScopeTag } = await import("../src/renderer/src/components/ProfileScopeTag");
const { useProfileScopes } = await import("../src/renderer/src/lib/profileScope");

let root: Root | null = null;
let host: HTMLDivElement;
const q = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });

beforeEach(() => {
  fx.features = new Set(["project-profile-scope-v1"]);
  fx.value = { revision: 3, allowedProfileIds: ["gamma", "old-relay"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: ["alden"] };
  fx.reads = 0; fx.noList = false; fx.pendingRead=null;
  fx.sidebar.active = [{cutexSessionId:"alden",displayName:"Alden",profile:"old"}] as never;
  fx.writes = [];
  fx.writeResult = null;
  fx.toasts = [];
  useProfileScopes.setState({ reads: {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const renderEditor = async () => {
  act(() => root!.render(h(ProfileScopeEditor, { hostId: "local", projectId: "desktop" } as never)));
  await flush();
};
const box = (id: string) => q(`[data-profile-scope-item="${id}"] [role="checkbox"], [data-profile-scope-item="${id}"] input[type="checkbox"], [data-profile-scope-item="${id}"] button`)!;
const save = () => q<HTMLButtonElement>("[data-profile-scope-save]")!;


const { loadProfileScope } = await import("../src/renderer/src/lib/profileScope");
const { hostFeatureSet } = await import("../src/shared/users");
const v4 = () => ({ revision: 4, allowedProfileIds: ["pro"], defaultProfileId: "pro", outOfScopeMemberSessionIds: [] });
const row = () => h(MemberScopeTag, { hostId: "local", projectId: "desktop", sessionId: "alden" });
const renderRow = async () => { act(() => root!.render(row())); await flush(); };
const refresh=async()=>{await act(async()=>{await loadProfileScope("local","desktop")})};
const saved=()=>useProfileScopes.getState().reads["local\ndesktop"]?.value;
const pick=async()=>{fx.value={...fx.value,allowedProfileIds:["gamma"]};await renderEditor();act(()=>box("pro").click());};
const conflict=async()=>{
  await pick();
  fx.value=v4();
  fx.writeResult={ok:false,code:"project_profile_scope_revision_conflict",message:"updated"};
  act(()=>save().click());await flush();
  expect(q('[data-profile-scope-stale="4"]')?.textContent).toContain('"allowed":"pro","def":"pro"');
  expect(fx.writes).toEqual([{expectedRevision:3,allowedProfileIds:["gamma","pro"],defaultProfileId:"gamma"}]);
  fx.writeResult=null;
};
it("load latest shows version 4 without writing it, then new edit uses revision 4",async()=>{
  await conflict();
  act(()=>q("[data-profile-scope-load-latest]")!.click());
  expect(q("[data-profile-scope-stale]")).toBeNull();
  expect(q('[data-profile-scope-item="pro"]')?.textContent).toContain("profileScope.tag.default");
  expect(q('[data-profile-scope-item="gamma"][data-profile-scope-on]')).toBeNull();
  act(()=>save().click());await flush();expect(fx.writes).toHaveLength(1);
  act(()=>box("gamma").click());
  act(()=>save().click());await flush();
  expect(fx.writes[1]).toEqual({expectedRevision:4,allowedProfileIds:["pro","gamma"],defaultProfileId:"pro"});
});
it("keep mine does not write until save and a second intervening change blocks again",async()=>{
  await conflict();
  act(()=>q("[data-profile-scope-keep-mine]")!.click());await flush();
  expect(fx.writes).toHaveLength(1);
  fx.value={revision:5,allowedProfileIds:[],defaultProfileId:null,outOfScopeMemberSessionIds:[]};
  await refresh();
  expect(q('[data-profile-scope-stale="5"]')).not.toBeNull();
  act(()=>save().click());await flush();expect(fx.writes).toHaveLength(1);
  act(()=>q("[data-profile-scope-keep-mine]")!.click());await flush();
  expect(fx.writes).toHaveLength(1);
  act(()=>save().click());await flush();
  expect(fx.writes[1]).toEqual({expectedRevision:5,allowedProfileIds:["gamma","pro"],defaultProfileId:"gamma"});
});
it("Profile retry after failure enables editing",async()=>{
  fx.noList=true;await renderEditor();
  const retry=q('[data-profile-scope-state="profiles-failed"] button')!;
  expect(retry.textContent).toContain("profile-scope.retry");
  fx.noList=false;act(()=>retry.click());await flush();
  expect(q("[data-profile-scope-list]")).not.toBeNull();
  expect(q('[data-profile-scope-state="profiles-failed"]')).toBeNull();
});
const pendingWrite=async()=>{
  await pick();
  let finish!:(v:any)=>void;
  fx.writeResult=new Promise(resolve=>{finish=resolve});
  act(()=>save().click());await flush();expect(fx.writes).toHaveLength(1);
  return async()=>{await act(async()=>finish({ok:true,value:{...v4(),allowedProfileIds:["gamma","pro"],defaultProfileId:"gamma"}}))};
};
it("late PUT response for v4 must not replace an already displayed v5 GET",async()=>{
  const finish=await pendingWrite();
  fx.value={...v4(),revision:5};
  fx.sidebar.active = [{cutexSessionId:"alden",displayName:"Alden",profile:"pro"}] as never;
  await renderEditor();
  expect(fx.reads).toBe(2);
  expect(saved()?.revision).toBe(5);
  expect(q('[data-profile-scope-stale="5"]')).not.toBeNull();
  await finish();await flush();
  expect(saved()?.revision).toBe(5);
});
it("no cache resurrection via pending save after host stops advertising scope",async()=>{
  const finish=await pendingWrite();
  fx.features=new Set();await renderRow();expect(saved()).toBeUndefined();
  await finish();await flush();
  expect(q("[data-member-scope-out]")).toBeNull();
  fx.value={...v4(),revision:6,outOfScopeMemberSessionIds:["alden"]};
  fx.features=new Set(["project-profile-scope-v1"]);await renderRow();
  expect(saved()?.revision).toBe(6);
});
it("later GET issued by the roster should still apply when an earlier PUT finishes first",async()=>{
  const finish=await pendingWrite();
  let read!:(v:any)=>void;
  fx.pendingRead=new Promise(resolve=>{read=resolve});
  fx.sidebar.active = [{cutexSessionId:"alden",displayName:"Alden",profile:"pro"}] as never;
  await renderEditor();
  expect(fx.reads).toBe(2);
  await finish();await flush();
  await act(async()=>read({ok:true,value:{...v4(),revision:5}}));await flush();
  expect(saved()?.revision).toBe(5);
});
it("retry a scope GET which failed while cached",async()=>{
  await renderEditor();
  fx.pendingRead=Promise.resolve({ok:false,code:"retry_this_error",message:"retry it"});
  await refresh();
  expect(q('[data-profile-scope-state="read-stale"]')?.textContent).toContain("retry_this_error");
  fx.pendingRead=null;fx.value=v4();
  act(()=>q('[data-profile-scope-state="read-stale"] button')!.click());await flush();
  expect(saved()?.revision).toBe(4);
  expect(q('[data-profile-scope-state="read-stale"]')).toBeNull();
});
