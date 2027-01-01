// In place of the composer while an archived agent is open: says it is archived and read-only, and
// restores it (its archived project first, lib/archivedAgent.ts). After the restore the store
// reloads the agent from a live bootstrap and the composer comes back.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { SessionResource } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { archiveWord } from "../lib/archiveWords";
import { archivedProjectOf } from "../lib/archivedAgent";
import { editAgentInfo, restoreArchived } from "../lib/menus";
import { RestoreNameError, sessionOf } from "../lib/agentRename";
import { btn } from "./Button";
import { restoreWithDirector } from "../lib/projectArchive";
import { useApp } from "../store";
import { convSidebarOf, useConvHost, useConvScope } from "../lib/conversationScope";
import { EntityMention } from "./EntityIcon";
import { tNodes } from "../lib/textNodes";

export function ArchivedBanner({ session }: { session: SessionResource }) {
  const { t } = useI18n();
  const conv = useConvScope();
  const projects = useApp((s) => convSidebarOf(conv, s)?.projects);
  const permanent = archiveWord(session) === "permanent";
  const project = permanent ? null : archivedProjectOf(session, projects);
  const hostId = useConvHost();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Its own name is someone else's now: say so and offer 改名… (it can be renamed while archived).
  const [nameBlocked, setNameBlocked] = useState<RestoreNameError | null>(null);
  const restore = async (withProject: boolean) => {
    setBusy(true);
    setError(null);
    setNameBlocked(null);
    try {
      // With its project: also offers 「同时恢复主管」 when that project's Director is archived too.
      if (withProject) await restoreWithDirector(session, t);
      else await restoreArchived(session, false);
    } catch (e) {
      if (e instanceof RestoreNameError && e.block.renameRequired !== false) setNameBlocked(e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="side-col px-6 pb-4" data-testid="archived-banner" data-gutter-anchor="banner">
      <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-2/60 px-4 py-3">
        <Icon name="archive" size="md" className="mt-0.5 shrink-0 text-subtle" />
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-medium">{t(permanent ? "agentLifecycle.permanentlyRetired" : "archive.banner.title")}</div>
          <div className="text-xs text-subtle">{t(permanent ? "agentLifecycle.permanentlyRetiredHint" : "archive.banner.body")}</div>
          {project && <div className="mt-1 text-xs text-warn">{tNodes(t, "archive.banner.projectArchived", { project: <EntityMention entity={{ kind: "project", id: project.id, hostId, badge: project.badge, color: project.color }}>{project.name}</EntityMention> })}</div>}
          {error && <div className="mt-1 text-xs text-danger" role="alert">{error}</div>}
          {nameBlocked && (
            <button type="button" data-testid="archived-banner-rename" onClick={() => { setNameBlocked(null); setError(null); void editAgentInfo(sessionOf(nameBlocked.host, session.cutexSessionId) ?? session, nameBlocked.host); }} className={`mt-1.5 ${btn({ size: "sm" })}`}>
              {t("rename.restoreRename")}
            </button>
          )}
        </div>
        {!permanent && <div className="flex shrink-0 flex-col items-end gap-1.5">
          <button
            disabled={busy}
            onClick={() => void restore(true)}
            className="flex items-center gap-1 rounded-md bg-accent px-3 py-1 text-xs font-medium text-on-accent hover:bg-accent/90 disabled:opacity-50"
          >
            <Icon name="unarchive" />
            {busy ? t("archive.banner.restoring") : t(project ? "archive.banner.restoreWithProject" : "archive.banner.restore")}
          </button>
          {project && (
            <button disabled={busy} onClick={() => void restore(false)} className="text-caption/[inherit] text-subtle hover:text-foreground hover:underline disabled:opacity-50">
              {t("archive.banner.restoreOnly")}
            </button>
          )}
        </div>}
      </div>
    </div>
  );
}
