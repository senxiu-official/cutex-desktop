// Storage → 已归档项目的工作区 (cutex archived-workspace-stats, owner 2026-12-06): archived projects' folders still on
// disk, one row each (components/ArchivedWorkspaceRow). Kept apart from the totals above; the ⓘ says they are not
// counted there. Owner-only and capability-gated: hidden otherwise.
import { useEffect } from "react";
import { ArchivedWorkspaceRow } from "../../components/ArchivedWorkspaceRow";
import { ErrorNote, Loading, Section } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { loadArchivedWorkspaces, openArchivedDetail, useArchivedWorkspaces, useArchivedWorkspacesEnabled } from "../../lib/archivedWorkspaces";

/** Details (the breakdown) are read for the first rows with a summary; more open on expand. */
const AUTO_DETAILS = 50;

export function ArchivedWorkspacesSection({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const enabled = useArchivedWorkspacesEnabled(hostId);
  const state = useArchivedWorkspaces(hostId, enabled);
  const rows = state.rows;
  useEffect(() => {
    if (!enabled || !rows) return;
    for (const r of rows.filter((r) => r.summary).slice(0, AUTO_DETAILS)) if (!state.details[r.projectId]) void openArchivedDetail(hostId, r.projectId);
  }, [enabled, rows, hostId]); // eslint-disable-line react-hooks/exhaustive-deps -- details: read once per list
  if (!enabled) return null;
  return (
    <Section title={t("archivedWs.title")} info={t("archivedWs.info")} id="storage-archived-workspaces">
      <div data-archived-workspaces={hostId}>
        {state.error && <ErrorNote>{state.error}<button type="button" className="ml-2 underline" onClick={() => void loadArchivedWorkspaces(hostId)}>{t("storage.retry")}</button></ErrorNote>}
        {!rows && state.loading && <Loading rows={2} />}
        {rows && !rows.length && <p className="py-3 text-xs text-subtle">{t("archivedWs.empty")}</p>}
        {rows?.map((row) => <ArchivedWorkspaceRow key={row.projectId} hostId={hostId} row={row} state={state} owner />)}
      </div>
    </Section>
  );
}
