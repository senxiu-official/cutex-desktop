import { FolderKanban } from "lucide-react";
import { useI18n } from "../i18n";
import type { ProjectMentionToken } from "@cutex-desktop/cutex-client/mentions";
import { openProjectViewPane, useProjectViewAvailable } from "../lib/sidebarProjectView";
import { useApp } from "../store";

/**
 * A project reference ([project: "…", name: "…", director: …]) as a chip: the project's current name from the host's
 * snapshot (the name written with it otherwise). `interactive` (a sent message): a click opens the project's view, as the
 * sidebar's project button does; in the editor it is an atom like the others. `hostId`: the conversation's host; a
 * reference naming another host's label resolves to that host.
 */
export function ProjectMentionChip({ token, hostId, interactive = false }: { token: ProjectMentionToken; hostId?: string | null; interactive?: boolean }) {
  const { t } = useI18n();
  const projectView = useProjectViewAvailable();
  const target = useApp((s) => (token.host ? s.hosts?.hosts.find((h) => h.label === token.host)?.id : hostId) ?? null);
  const current = useApp((s) => {
    if (!target) return null;
    const snap = target === (s.hosts?.active ?? "local") ? s.sidebar : s.byHost?.[target]?.sidebar;
    return snap?.projects?.projects.find((p) => p.project_id === token.project)?.presentation.display_name ?? null;
  });
  const name = current || token.name || token.project;
  const label = token.host ? `${name}@${token.host}` : name;
  const hover = [t("mention.projectChip", { name: label }), token.director ? t("mention.projectDirector", { name: token.director }) : t("mention.projectNoDirector")].join(" · ");
  const className = "inline-flex max-w-full items-baseline gap-1 rounded border border-border bg-surface-2 px-1 text-foreground";
  const body = <>
    <FolderKanban size={12} data-mention-subtle="" className="shrink-0 self-center text-subtle" aria-hidden />
    <span className="min-w-0 truncate">{label}</span>
  </>;
  if (interactive && target && projectView) {
    return <button type="button" data-mention-chip="boxed" data-project-mention-chip={token.project} aria-label={hover} data-tip={hover}
      onClick={() => openProjectViewPane(target, token.project)} className={`${className} hover:border-accent/40 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none`}>{body}</button>;
  }
  return <span data-mention-chip="boxed" data-project-mention-chip={token.project} role="img" aria-label={hover} title={hover} className={className}>{body}</span>;
}
