// 权限's projects (owner 2026-11-29: 设置 and 权限 both had scope rules): 项目范围 (which projects, r301 project-scope)
// and right under it 各项目的角色 (只看 / 协调 / 代你确认, scope-rules) for the projects in that scope, adding rules
// through one scope picker (./scopePicker). They stay two lists: cutex ranks the two rule sets differently (项目范围:
// 文件夹 > 主机; 角色: 主机 > 文件夹), so one row could not mean the same in both. Hosts without 项目范围: the roles go
// by the assistant's project list (设置 keeps that list). Hosts with r306 unified project rules (owner 2026-11-30): one
// rule set for both, ./ProjectRulesCard (the two old cards read-only while cutex awaits the owner's migration confirm).
import { useState } from "react";
import type { PaView } from "../../../../shared/personalAssistants";
import type { PaProjectRef } from "../../lib/personalAssistants";
import { ProjectScopeCard } from "./ProjectScopeCard";
import { ScopeRulesCard } from "./ScopeRulesCard";
import { ProjectRulesCard } from "./ProjectRulesCard";
import { PA_PROJECT_RULES_FEATURE } from "./phase1Contract";
import type { PaHost } from "./paHooks";

export function ScopeAndRoles({ hostId, view, hosts, readOnly }: { hostId: string; view: PaView; hosts: readonly PaHost[]; readOnly: boolean }) {
  const [inScope, setInScope] = useState<{ key: string; refs: readonly PaProjectRef[] } | null>(null);
  const key = `${hostId}\n${view.assistant.id}`;
  const old = (locked: boolean) => (
    <>
      <ProjectScopeCard hostId={hostId} view={view} hosts={hosts} readOnly={locked} onEffective={(refs) => setInScope({ key, refs })} />
      <ScopeRulesCard hostId={hostId} view={view} hosts={hosts} readOnly={locked} projects={inScope?.key === key ? inScope.refs : undefined} />
    </>
  );
  if (hosts.find((h) => h.hostId === hostId)?.featureSet?.has(PA_PROJECT_RULES_FEATURE)) return <ProjectRulesCard hostId={hostId} view={view} hosts={hosts} readOnly={readOnly} legacy={old(true)} />;
  return old(readOnly);
}
