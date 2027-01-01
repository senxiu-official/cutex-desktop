// Agents named one after another in a line of text (版本清单: 、 or , between them). Each agent the lists resolve shows
// its avatar before its link (docs/ui/identity.md C4); a name no list knows stays plain words (AgentLink quietUnknown).
// A long list keeps all its names visible; the avatars arrive a chunk per frame (lib/useStagger) behind a same-width
// gap, so the names do not move as they come.
import { useApp } from "../store";
import { agentIndex } from "../lib/agentLook";
import { resolveAgentRefCached } from "../lib/agentLink";
import { useStaggeredCount } from "../lib/useStagger";
import { AgentLink } from "./AgentLink";
import { EntityIcon } from "./EntityIcon";

export function AgentNameRun({ agents, hostId, separator }: { agents: readonly { id: string; name: string }[]; hostId?: string; separator: string }) {
  const icons = useStaggeredCount(agents.length);
  return <>{agents.map((a, i) => <span key={a.id}>{i > 0 && separator}<RunName id={a.id} name={a.name} hostId={hostId} icon={i < icons} /></span>)}</>;
}

function RunName({ id, name, hostId, icon }: { id: string; name: string; hostId?: string; icon: boolean }) {
  const session = useApp((s) => resolveAgentRefCached(agentIndex(s), { id, name, hostId })?.session.cutexSessionId ?? null);
  const link = <AgentLink id={id} name={name} hostId={hostId} quietUnknown />;
  if (!session) return link;
  return (
    <span className="whitespace-nowrap" data-agent-run-name={session}>
      {icon
        ? <span className="mr-1 inline-flex h-[0.9em] items-center align-middle"><EntityIcon entity={{ kind: "agent", id: session, name }} fit /></span>
        : <span className="mr-1 inline-block w-4" aria-hidden />}
      {link}
    </span>
  );
}
