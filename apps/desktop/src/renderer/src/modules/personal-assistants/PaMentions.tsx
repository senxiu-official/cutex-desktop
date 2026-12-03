// Project and agent names in the 个人助理 surface, each with its icon (owner 2026-11-29: projects and agents carry their
// icon wherever they are named — the shared components/EntityIcon EntityMention, the faces the sidebar and pickers use).
import { EntityMention } from "../../components/EntityIcon";
import { projectName, sessionName, type PaHost } from "./paHooks";

/** A project's name with its badge (`host`: the project's host; `hostId` when it is not known). */
export function ProjectName({ host, hostId, projectId }: { host: PaHost | undefined; hostId?: string; projectId: string }) {
  const where = host?.hostId ?? hostId;
  const name = projectName(host, projectId);
  return where ? <EntityMention entity={{ kind: "project", id: projectId, hostId: where }}>{name}</EntityMention> : <>{name}</>;
}

/** An agent's name (by session id on `host`) with its avatar. */
export function AgentName({ host, sessionId }: { host: PaHost | undefined; sessionId: string }) {
  const name = sessionName(host, sessionId) ?? sessionId;
  return <EntityMention entity={{ kind: "agent", id: sessionId, name }}>{name}</EntityMention>;
}
