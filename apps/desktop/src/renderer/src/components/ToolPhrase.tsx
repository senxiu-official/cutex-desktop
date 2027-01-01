// The words of a tool row with its targets in place (owner 2026-12-09: 「查看了 cutex-E 的动态」, 「恢复了 settings-sweep-ui」):
// a translated template whose {who} / {project} / {name} slots become an agent (components/Parties Who), a project
// (ProjectRef, with its id when another project of that host has the same name) and plain text. A slot with nothing
// to show is dropped with the space around it. `fit`: the words sit in a box sized by its content (a standard tool
// row label), so the targets shrink with it instead of taking a share of the row.
import { Fragment, type ReactNode } from "react";
import { ProjectRef, Who } from "./Parties";
import { useConvHost } from "../lib/conversationScope";
import { sidebarOf, useApp } from "../store";
import type { AgentHint } from "../lib/agentHint";

export interface PhraseTargets {
  who?: { id: string | null; name: string | null; hint?: AgentHint | null } | null;
  project?: string | null;
  name?: string | null;
}

const SLOT = /(\{who\}|\{project\}|\{name\})/;

export function ToolPhrase({ template, targets, who, fit = false }: { template: string; targets: PhraseTargets; who?: ReactNode; fit?: boolean }) {
  const hostId = useConvHost();
  const parts = template.split(SLOT);
  const agent = who ?? (targets.who && (targets.who.id || targets.who.name) ? <Who id={targets.who.id} name={targets.who.name} hint={targets.who.hint} strong /> : null);
  const slot = (part: string): ReactNode => {
    if (part === "{who}") return agent ? <span className={`inline-flex min-w-0 ${fit ? "shrink" : "max-w-[35%] shrink-0"}`} data-task-who="">{agent}</span> : null;
    if (part === "{project}") return targets.project ? <span className={`inline-flex min-w-0 ${fit ? "shrink" : "max-w-[40%] shrink-0"}`} data-task-project=""><ProjectName hostId={hostId} projectId={targets.project} /></span> : null;
    if (part === "{name}") return targets.name ? <span className={`min-w-0 shrink truncate text-foreground ${fit ? "" : "max-w-[40%]"}`} data-task-name="">{targets.name}</span> : null;
    const words = part.trim();
    return words ? <span className="shrink-0">{words}</span> : null;
  };
  return <>{parts.map((part, i) => <Fragment key={i}>{slot(part)}</Fragment>)}</>;
}

/** A project by its display name; its id follows when that name is not unique on the host. */
function ProjectName({ hostId, projectId }: { hostId: string; projectId: string }) {
  const ambiguous = useApp((s) => {
    const projects = sidebarOf(s, hostId)?.projects?.projects ?? [];
    const own = projects.find((p) => p.project_id === projectId)?.presentation.display_name;
    return !!own && projects.filter((p) => p.presentation.display_name === own).length > 1;
  });
  return (
    <>
      <ProjectRef hostId={hostId} projectId={projectId} strong />
      {ambiguous && <span className="ml-1 shrink-0 font-mono text-caption/[inherit] font-normal text-subtle">{projectId}</span>}
    </>
  );
}
