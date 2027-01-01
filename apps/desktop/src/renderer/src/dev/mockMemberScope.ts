// Mock cutex project-member-scope-v1 (shared/memberScope, lib/memberScopes): the owner's GET / POST
// /v2/agent-management/member-scopes over the mock's own memberships. Every new mock host has it (dev/mockFeatures);
// `?legacy` is a host without it (no 职责 shown, no edit entry). Seeded scopes on cutex-desktop (Eva, Alden, Helper,
// Mika; Ayumi, offline, beside her 备注; Lead has none). `?scopeLong`: Alden's is the full 80 characters (the narrow Shelf truncation).
// `?scopeFail`: saves are refused (the toast).
import type { SessionResource } from "@cutex-desktop/protocol";
import { memberScopeKey, memberScopeRequest, type MemberScopeList, type MemberScopeRow } from "../../../shared/memberScope";

type Sidebar = {
  active: SessionResource[];
  hostRows: Record<string, { projectId?: string | null } | undefined>;
  projects?: { projects: { project_id: string; lifecycle?: string | null }[] } | null;
};

const Q = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const LONG = "负责 cutex 构建、发布套件、协议类型生成和 Windows/Linux 双平台回归，合并前在精确提交上编译并留下收据，再交给主管审核后发布。";

const scopes = new Map<string, string>([
  [memberScopeKey("desktop", "eva"), "统筹桌面发布与合并"],
  [memberScopeKey("desktop", "alden"), Q.has("scopeLong") ? [...LONG].slice(0, 80).join("") : "cutex 构建与协议类型生成"],
  [memberScopeKey("desktop", "helper"), "队列刷新与 cargo 测试"],
  [memberScopeKey("desktop", "mika"), "Composer 与队列面板界面"],
  // Offline, with the owner's own 备注 too (「composer 队列面板」): the two lines side by side.
  [memberScopeKey("desktop", "d-ayumi"), "队列面板拖拽排序与快捷键"],
]);

/** A live member of an active project on this mock host. */
function member(sidebar: Sidebar, projectId: string, sessionId: string): boolean {
  const project = sidebar.projects?.projects.find((p) => p.project_id === projectId);
  if (!project || (project.lifecycle && project.lifecycle !== "active")) return false;
  return sidebar.hostRows[sessionId]?.projectId === projectId && sidebar.active.some((s) => s.cutexSessionId === sessionId && s.lifecycle !== "retired");
}

export function mockMemberScopes(sidebar: Sidebar): MemberScopeList {
  const members: MemberScopeRow[] = [];
  for (const [key, scope] of scopes) {
    const [projectId, sessionId] = key.split("\n") as [string, string];
    if (member(sidebar, projectId, sessionId)) members.push({ projectId, sessionId, scope });
  }
  return { members };
}

export function mockSetMemberScope(sidebar: Sidebar, projectId: string, sessionId: string, scope: string | null): MemberScopeRow {
  const row = memberScopeRequest(projectId, sessionId, scope);
  if (Q.has("scopeFail")) throw new Error("member_scope_unavailable: the host refused the change");
  if (!member(sidebar, projectId, sessionId)) throw new Error("member_not_found: not a member of this project");
  const key = memberScopeKey(projectId, sessionId);
  if (row.scope) scopes.set(key, row.scope);
  else scopes.delete(key);
  return row;
}
