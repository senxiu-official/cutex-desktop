// @vitest-environment jsdom
// 个人助理 (owner 2026-11-29): which projects an assistant manages and its role in each are both in 权限 (设置 no longer
// shows scope rules); the roles are listed for the projects in the 项目范围 once it is read; both cards add rules through
// one scope picker (全部项目 · 主机 ▸ · 文件夹 ▸).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({ roles: [] as unknown[], report: null as null | ((refs: unknown[]) => void) }));
vi.mock("../src/renderer/src/modules/personal-assistants/ProjectScopeCard", () => ({
  ProjectScopeCard: (p: { onEffective?(refs: unknown[]): void }) => { seen.report = p.onEffective ?? null; return h("div", { "data-card": "pscope" }); },
}));
vi.mock("../src/renderer/src/modules/personal-assistants/ScopeRulesCard", () => ({
  ScopeRulesCard: (p: { projects?: unknown[] }) => { seen.roles.push(p.projects); return h("div", { "data-card": "roles" }); },
}));
vi.mock("../src/renderer/src/modules/personal-assistants/AssistantForm", () => ({ AssistantSettings: () => h("div", { "data-card": "AssistantSettings" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/RuntimeCard", () => ({ RuntimeCard: () => h("div", { "data-card": "RuntimeCard" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/TodaySettings", () => ({ TodaySettingsCard: () => h("div", { "data-card": "TodaySettingsCard" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/GrantsCard", () => ({ GrantsCard: () => h("div", { "data-card": "GrantsCard" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/AuditList", () => ({ AuditList: () => h("div", { "data-card": "AuditList" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/NotesList", () => ({ NotesList: () => h("div", { "data-card": "NotesList" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/TemplatesCard", () => ({ TemplatesCard: () => h("div", { "data-card": "TemplatesCard" }) }));
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({ ensureDetail: () => Promise.resolve() }));
vi.mock("../src/renderer/src/store", () => ({ sidebarOf: () => null, useApp: (f: (s: unknown) => unknown) => f({}) }));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({ usePaTick: () => 0 }));
// No module host here: the 设置 tab's module cards (assistant.settingsCard, contract 1.36) are none.
vi.mock("../src/renderer/src/modules/react", async (orig) => ({ ...(await orig<typeof import("../src/renderer/src/modules/react")>()), useSlot: () => [] }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string) => k }) }));

import { AssistantDetail } from "../src/renderer/src/modules/personal-assistants/AssistantDetail";
import { scopeMenu as pickMenu } from "../src/renderer/src/modules/personal-assistants/scopePicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, box: HTMLDivElement;
beforeEach(() => { seen.roles = []; seen.report = null; box = document.body.appendChild(document.createElement("div")); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

const assistant = { id: "pa-1", revision: 1, enabled: true, sessionId: null, coordinationProjectId: null, grants: { tier: "coordinator", operations: [], fullOwner: false }, config: { name: "a", profile: "p", homeInstanceId: "i", projectIds: [] } };
const row = { hostId: "local", assistant, view: { assistant, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: null, capabilities: {} } } as never;
const hosts = [{ hostId: "local", online: true, label: "EVA", instanceId: "i" }] as never;
const render = (tab: string) => act(() => root.render(h(AssistantDetail, { row, hosts, refreshKey: 0, tab: tab as never, onTab: () => {} })));
const cards = () => [...box.querySelectorAll("[data-card]")].map((e) => e.getAttribute("data-card"));

describe("where the scope lives", () => {
  it("设置 has no scope rules; 权限 has 项目范围 then 各项目的角色", () => {
    render("settings");
    expect(cards()).not.toContain("roles");
    expect(cards()).not.toContain("pscope");
    render("grants");
    expect(cards().filter((c) => c === "pscope" || c === "roles")).toEqual(["pscope", "roles"]);
  });

  it("the roles list the projects in the 项目范围 once it is read; before (or on older hosts) the assistant's own list", () => {
    render("grants");
    expect(seen.roles.at(-1)).toBeUndefined();
    const refs = [{ instanceId: "i", projectId: "p1" }];
    act(() => seen.report!(refs));
    expect(seen.roles.at(-1)).toEqual(refs);
  });
});

describe("the shared scope picker", () => {
  const t = (k: string) => k;
  type Item = { label: string; disabled?: boolean; hint?: string; onSelect(): void; submenu?: Item[] };
  const scopeMenu = (...a: Parameters<typeof pickMenu>) => pickMenu(...a) as unknown as Item[];
  it("全部项目 · 主机 ▸ · 文件夹 ▸, taken ones disabled, hints, and the full note alone", () => {
    const picked = vi.fn();
    const menu = scopeMenu(t as never, { hosts: [{ instanceId: "i", label: "EVA" }], folders: [{ id: "f1", name: "科研" }], taken: (c) => c.kind === "all", hint: () => "决定 2 个", onPick: picked });
    expect(menu.map((m) => m.label)).toEqual(["personal-assistants.pscope.all", "personal-assistants.pscope.hosts", "personal-assistants.pscope.folders"]);
    expect(menu[0]!.disabled).toBe(true);
    menu[2]!.submenu![0]!.onSelect();
    expect(picked).toHaveBeenCalledWith({ kind: "group", groupId: "f1", name: "科研" });
    expect(menu[1]!.submenu![0]).toMatchObject({ label: "EVA", hint: "决定 2 个" });
    const empty = scopeMenu(t as never, { hosts: [], folders: [], taken: () => false, onPick: picked });
    expect(empty[2]!.submenu![0]).toMatchObject({ label: "personal-assistants.pscope.noFolders", disabled: true });
    expect(scopeMenu(t as never, { hosts: [], folders: [], taken: () => false, onPick: picked, full: "最多 128 条" })).toEqual([expect.objectContaining({ label: "最多 128 条", disabled: true })]);
  });
});
