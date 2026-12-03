// @vitest-environment jsdom
// r318 a personal assistant's project role change (cutex pa_project_roles): the owner's generic card says the operation
// in words with the names as semibold references, falls back to the generic card when the details are incomplete, and
// keeps the frozen intent out of its facts. 设置 → 项目角色: 「换主管、授权时不用我确认」 saved as
// `{kind:"projectRoles", autoConfirm}`, hidden without `projectRoleAdministration`.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApprovalRecord } from "../src/shared/ipc";
import type { PaView } from "../src/shared/personalAssistants";

vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/modules/approvals/i18n");
  const pa = await import("../src/renderer/src/modules/personal-assistants/i18n");
  const all = { ...zhCN, ...(pa as unknown as { zhCN: Record<string, string> }).zhCN } as Record<string, string>;
  const t = (key: string, params: Record<string, string> = {}) => (all[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) => (k === "director" ? "主管" : k === "operator" ? "副主管" : k)).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? `{${k}}`);
  return { useI18n: () => ({ locale: "zh-CN", t }) };
});
vi.mock("../src/renderer/src/components/Parties", () => ({
  Who: ({ id, name, strong }: { id: string; name: string | null; strong?: boolean }) => h("b", { "data-who": id, "data-strong": String(!!strong) }, name ?? id),
  ProjectRef: ({ projectId, strong }: { projectId: string; strong?: boolean }) => h("b", { "data-project": projectId, "data-strong": String(!!strong) }, projectId),
}));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ byHost: {} }) }, sidebarOf: () => ({ projects: { projects: [{ project_id: "cutex-e" }] } }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ title, children }: { title: string; children: unknown }) => h("section", { "data-title": title }, children as never),
  SettingRow: ({ label, info, children }: { label: string; info?: string; children: unknown }) => h("div", { "data-label": label, "data-info": info }, children as never),
  Toggle: ({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange(v: boolean): void }) => h("button", { role: "switch", "aria-checked": String(checked), disabled, onClick: () => onChange(!checked) }),
}));
const update = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({ updateAssistant: update, refreshAssistant: vi.fn(async () => {}) }));

const { projectRolesCard, templateParts } = await import("../src/renderer/src/lib/paProjectRoles");
const { ProjectRolesTitle } = await import("../src/renderer/src/modules/approvals/ProjectRolesTitle");
const { localizedApprovalTitle } = await import("../src/renderer/src/lib/approvalTitle");
const { approvalFacts } = await import("../src/renderer/src/lib/approvals");
const { ProjectRolesPolicyCard } = await import("../src/renderer/src/modules/personal-assistants/ProjectRolesPolicyCard");
const { paChange } = await import("../src/shared/personalAssistants");

const card = (operation: Record<string, unknown> | null, projectRef: unknown = { instanceId: "i1", projectId: "cutex-e" }): ApprovalRecord => ({
  approvalId: "apr-1", kind: "personal_assistant_project_roles", reason: "personal_assistant_project_roles", requesterCutexSessionId: "kai", requesterName: "小爱",
  projectId: "cutex-e", summary: "Replace project Director · cutex-e", requestSha256: "ab".repeat(32), state: "pending", createdAt: "2026-12-03T00:00:00Z",
  details: { operation, projectRef, intent: { plan: { request: { operation } }, autoConfirm: false } },
}) as ApprovalRecord;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { update.mockReset(); div = document.createElement("div"); document.body.append(div); root = createRoot(div); });
afterEach(() => { act(() => root.unmount()); div.remove(); });
const t = (key: string, params: Record<string, string | number> = {}) => `${key}:${JSON.stringify(params)}`;

describe("reading the card", () => {
  it("replace / grant / revoke; anything incomplete is null (the generic card)", () => {
    expect(projectRolesCard(card({ kind: "replaceDirector", directorSessionId: "eva", predecessor: "member", successorName: "Nova" }))?.operation).toEqual({ kind: "replaceDirector", directorSessionId: "eva", predecessor: "member", successorName: "Nova" });
    expect(projectRolesCard(card({ kind: "replaceDirector", directorSessionId: "eva", predecessor: "archive" }))?.operation).toMatchObject({ successorName: null });
    expect(projectRolesCard(card({ kind: "grantOperator", operatorSessionId: "alden", expectedGrantRevision: 2 }))?.operation).toEqual({ kind: "grantOperator", operatorSessionId: "alden" });
    for (const bad of [card(null), card({ kind: "revokeOperator", expectedGrantRevision: 2 }), card({ kind: "replaceDirector", directorSessionId: "eva", predecessor: "fired" }), card({ kind: "grantOperator", operatorSessionId: "a" }, null), card({ kind: "other" })])
      expect(projectRolesCard(bad)).toBeNull();
    expect(projectRolesCard({ ...card({ kind: "grantOperator", operatorSessionId: "a" }), kind: "managed_service" })).toBeNull();
  });
  it("rows get a plain title; the frozen intent never shows as a fact", () => {
    expect(localizedApprovalTitle(card({ kind: "grantOperator", operatorSessionId: "alden" }), t as never)).toBe('approvals.title.projectRoles.grant:{"project":"cutex-e"}');
    expect(localizedApprovalTitle(card(null), t as never)).toBeNull();
    expect(approvalFacts(card(null).details, "personal_assistant_project_roles").map((f) => f.key)).not.toContain("intent");
  });
  it("templateParts splits a message around its slots", () => {
    expect(templateParts((_k, p) => `${p.a} 请求 ${p.b}`, "x" as never, ["a", "b"])).toEqual([{ slot: "a" }, { text: " 请求 " }, { slot: "b" }]);
  });
});

describe("the card title", () => {
  const draw = (record: ApprovalRecord) => act(async () => root.render(h(ProjectRolesTitle, { card: projectRolesCard(record)!, record, hostId: "local" })));
  it("replace with a named successor: assistant, project, Director and successor in semibold", async () => {
    await draw(card({ kind: "replaceDirector", directorSessionId: "eva", predecessor: "member", successorName: "Nova" }));
    expect(div.textContent).toBe("小爱 请求把 cutex-e 的主管 eva 换成 Nova");
    expect([...div.querySelectorAll("[data-strong]")].every((e) => e.getAttribute("data-strong") === "true")).toBe(true);
    expect(div.querySelector(".font-semibold")!.textContent).toBe("Nova");
  });
  it("grant and revoke 副主管", async () => {
    await draw(card({ kind: "grantOperator", operatorSessionId: "alden" }));
    expect(div.textContent).toBe("小爱 请求授予 alden cutex-e 的副主管权限");
    await draw(card({ kind: "revokeOperator", operatorSessionId: "helper" }));
    expect(div.textContent).toBe("小爱 请求撤销 helper 在 cutex-e 的副主管权限");
  });
  it("the generic card uses it, with the replaced Director's fate under it and no facts", () => {
    const text = readFileSync(join(__dirname, "../src/renderer/src/modules/approvals/PendingApprovalCard.tsx"), "utf8");
    expect(text).toContain("roles ? <ProjectRolesTitle card={roles}");
    expect(text).toContain("approvals.projectRoles.predecessor.${roles.operation.predecessor}");
    expect(text).toContain("{!roles && <Facts");
  });
});

describe("设置 → 项目角色", () => {
  const view = (caps: Record<string, unknown>, auto?: boolean) => ({ assistant: { id: "pa-1", revision: 9, config: { name: "小爱" }, ...(auto ? { autoConfirmProjectRoleChanges: true } : {}) }, capabilities: caps }) as unknown as PaView;
  it("hidden without projectRoleAdministration", async () => {
    await act(async () => root.render(h(ProjectRolesPolicyCard, { hostId: "local", view: view({}), readOnly: false })));
    expect(div.innerHTML).toBe("");
  });
  it("off by default; switching saves {kind:projectRoles, autoConfirm} at once", async () => {
    update.mockResolvedValue(view({ projectRoleAdministration: true }, true));
    await act(async () => root.render(h(ProjectRolesPolicyCard, { hostId: "local", view: view({ projectRoleAdministration: true }), readOnly: false })));
    expect(div.querySelector("[data-pa-project-roles]")!.getAttribute("data-pa-project-roles")).toBe("confirm");
    expect(div.querySelector("[data-info]")!.getAttribute("data-info")).toContain("分开设置"); // the reason in (i)
    const toggle = div.querySelector<HTMLElement>('[role="switch"]')!;
    await act(async () => toggle.click());
    expect(update).toHaveBeenCalledWith("local", expect.objectContaining({ id: "pa-1", revision: 9 }), { kind: "projectRoles", autoConfirm: true });
  });
  it("cutex-client carries the change and refuses a non-boolean", () => {
    expect(paChange({ kind: "projectRoles", autoConfirm: false })).toEqual({ kind: "projectRoles", autoConfirm: false });
    expect(() => paChange({ kind: "projectRoles", autoConfirm: "yes" } as never)).toThrow();
  });
});
