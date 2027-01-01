// 规则 › 项目角色 on the agent page (owner 2026-12-31): the role now, the 副主管 switch with 重启以生效 under it while its
// tools wait for a restart, and 设为主管… / 更换主管… (lib/projectRoleView).
import { useState } from "react";
import type { ProjectRoleView } from "../lib/projectRoleView";
import { useI18n } from "../i18n";
import { ActionRows } from "./ActionRows";
import { StartSwitch } from "./AgentStartSwitches";

const NOW = { director: "conversation.agentPage.roleIsDirector", deputy: "conversation.agentPage.roleIsDeputy", member: "conversation.agentPage.roleIsMember" } as const;

export function ProjectRoleRows({ view, onDone }: { view: ProjectRoleView; onDone(): void }) {
  const { t } = useI18n();
  const { deputy } = view;
  // Flipping the switch starts the rows over: a restart waiting for its second click is no longer armed.
  const [flips, setFlips] = useState(0);
  return (
    <div data-project-role={view.role}>
      <p className="px-0.5 pb-1 text-ui/[inherit]" data-project-role-now="">{t(NOW[view.role])}</p>
      {deputy && (
        <div className="px-0.5 py-1">
          <StartSwitch id="deputy" label={t("conversation.agentPage.roleDeputy")} value={deputy.on} reason={deputy.reason}
            nextLaunch={view.restartDue ? t("sidebar.operatorRestartRequired") : undefined} write={(on) => { setFlips((n) => n + 1); return deputy.set(on); }} />
        </div>
      )}
      <ActionRows key={flips} entries={[view.restart, view.director]} onDone={onDone} testId="role" />
    </div>
  );
}
