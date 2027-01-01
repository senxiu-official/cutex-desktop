// @vitest-environment jsdom
// 项目可用 Profile (review of b343d8f41, ui-design-language-review): at the same policy revision, a late save reply never
// replaces a read made with a newer roster (its members outside the list).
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
it.each(["new-read-first","old-save-first"])("member switch after a save has the SAME policy revision: %s",async(mode)=>{
  fx.sidebar.active=[{cutexSessionId:"alden",displayName:"Alden",profile:"old"}] as never;
  await pick();
  const writeResult={revision:4,allowedProfileIds:["gamma","pro"],defaultProfileId:"gamma",outOfScopeMemberSessionIds:["alden"]};
  let finish!:(v:any)=>void,read!:(v:any)=>void;
  fx.writeResult=new Promise(resolve=>{finish=resolve});
  act(()=>save().click());await flush();expect(fx.writes).toHaveLength(1);
  fx.value={...writeResult,outOfScopeMemberSessionIds:[]};
  if(mode==="old-save-first")fx.pendingRead=new Promise(resolve=>{read=resolve});
  fx.sidebar.active=[{cutexSessionId:"alden",displayName:"Alden",profile:"pro"}] as never;
  await renderEditor();expect(fx.reads).toBe(2);
  const before=saved()?.outOfScopeMemberSessionIds;
  await act(async()=>finish({ok:true,value:writeResult}));await flush();
  if(mode==="old-save-first"){await act(async()=>read({ok:true,value:fx.value}));await flush()}
  await renderRow();
  expect(saved()?.revision).toBe(4);expect(q("[data-member-scope-out]")).toBeNull();
});
