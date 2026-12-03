// The title of a personal assistant's project role card (lib/paProjectRoles): 「Kai 请求把 cutex-desktop 的主管 Eva 换成
// Nova」, the assistant, project and agents as the app's references in semibold.
import type { ApprovalRecord } from "../../../../shared/ipc";
import type { PaProjectRolesCard } from "../../../../shared/personalAssistants";
import { useI18n } from "../../i18n";
import { ProjectRef, Who } from "../../components/Parties";
import { projectRolesAgent, projectRolesHost, projectRolesKey, templateParts } from "../../lib/paProjectRoles";

export function ProjectRolesTitle({ card, record, hostId }: { card: PaProjectRolesCard; record: ApprovalRecord; hostId: string }) {
  const { t } = useI18n();
  const projectHost = projectRolesHost(card, hostId);
  const parts = templateParts(t, projectRolesKey(card), ["assistant", "project", "agent", "successor"]);
  const successor = card.operation.kind === "replaceDirector" ? card.operation.successorName : null;
  const slot = (name: string) => {
    switch (name) {
      case "assistant":
        return <Who strong id={record.requesterCutexSessionId} name={record.requesterName ?? null} hostId={hostId} />;
      case "project":
        return <ProjectRef strong hostId={projectHost} projectId={card.projectRef.projectId} />;
      case "agent":
        return <Who strong id={projectRolesAgent(card)} name={null} hostId={projectHost} />;
      case "successor":
        return <span className="font-semibold">{successor}</span>;
      default:
        return null;
    }
  };
  return (
    <span data-project-roles-title={card.operation.kind}>
      {parts.map((p, i) => ("slot" in p ? <span key={i} className="inline-flex max-w-full align-bottom">{slot(p.slot)}</span> : <span key={i}>{p.text}</span>))}
    </span>
  );
}
