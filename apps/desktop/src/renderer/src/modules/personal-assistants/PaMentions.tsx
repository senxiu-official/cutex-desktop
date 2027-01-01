// Project and agent names in the 个人助理 surface, each with its icon (owner 2026-11-29: projects and agents carry their
// icon wherever they are named — the shared components/EntityIcon EntityMention, the faces the sidebar and pickers use).
import { EntityMention } from "../../components/EntityIcon";
import { Avatar } from "../../components/Avatar";
import { sidebarOf, useApp } from "../../store";
import { indexedRow } from "../../store/selectors";
import { projectName, sessionName, type PaHost } from "./paHooks";

/** A project's name with its badge (`host`: the project's host; `hostId` when it is not known). */
export function ProjectName({ host, hostId, projectId }: { host: PaHost | undefined; hostId?: string; projectId: string }) {
  const where = host?.hostId ?? hostId;
  const name = projectName(host, projectId);
  return where ? <EntityMention entity={{ kind: "project", id: projectId, hostId: where }}>{name}</EntityMention> : <>{name}</>;
}

function usePaMember(hostId: string, id: string | null) {
  return useApp(s => {
    const sidebar = sidebarOf(s, hostId);
    const row = id && sidebar ? indexedRow(sidebar.active, id) ?? indexedRow(sidebar.retired, id) : null;
    return sidebar?.cached || row?.visible === false ? "hidden" : row ? "known" : "missing";
  });
}

export function PaFace({ hostId, sessionId, name, size }: { hostId: string; sessionId: string | null; name: string; size: number }) {
  const known = usePaMember(hostId, sessionId) === "known";
  return <Avatar hostId={hostId} name={name} seed={known ? sessionId : null} agent={{ hostId }} size={size} />;
}

export function PaAgentMention({ hostId, sessionId, name }: { hostId: string; sessionId: string; name: string }) {
  const member = usePaMember(hostId, sessionId);
  if (member === "hidden") return <>{name}</>;
  return <EntityMention entity={{ kind: "agent", hostId, id: sessionId, name }} link={member === "known"}>{name}</EntityMention>;
}

/** An agent's name (by session id on `host`) with its avatar. */
export function AgentName({ host, sessionId }: { host: PaHost | undefined; sessionId: string }) {
  const name = sessionName(host, sessionId) ?? sessionId;
  return host ? <PaAgentMention hostId={host.hostId} sessionId={sessionId} name={name} /> : <>{name}</>;
}
