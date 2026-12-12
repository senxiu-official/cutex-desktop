// Who wrote a status line or closed an agenda: the owner, the system, or an agent by its stable ID (its name from the
// sidebar when this desktop knows it); a role this version does not know keeps its code.
import { useI18n, type MessageKey } from "../../i18n";
import { useAgentNames } from "../../lib/delegationsView";
import { withCode } from "../../lib/unknownCode";
import type { AgendaActor } from "../../../../shared/agendas";

const ROLE_KEY = { owner: "agenda.role.owner", system: "agenda.role.system", director: "agenda.role.director", deputy: "agenda.role.deputy", assistant: "agenda.role.assistant" } as const satisfies Record<string, MessageKey>;

export function useActorName(): (a: AgendaActor | null) => string {
  const { t } = useI18n();
  const agentName = useAgentNames();
  return (a) => {
    if (!a) return "";
    if (a.name) return a.name;
    if (a.id && !Object.hasOwn(ROLE_KEY, a.role)) return agentName(a.id);
    return Object.hasOwn(ROLE_KEY, a.role) ? t(ROLE_KEY[a.role as keyof typeof ROLE_KEY]) : withCode(t, a.role, a.role);
  };
}
