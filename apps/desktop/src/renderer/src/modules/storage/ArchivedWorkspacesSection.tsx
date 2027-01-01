// Storage → 已归档项目的工作区 (cutex archived-workspace-stats, owner 2026-12-06): archived projects' folders still on
// disk, one row each (components/ArchivedWorkspaceRow). Kept apart from the totals above; the ⓘ says they are not
// counted there. Owner-only and capability-gated: hidden otherwise.
import { useEffect } from "react";
import { ArchivedWorkspaceRow } from "../../components/ArchivedWorkspaceRow";
import { ErrorNote, Loading, Section } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { STORAGE_ANCHOR } from "../../lib/storageLinks";
import { byNewest } from "../../lib/longList";
import { ON_PAGE } from "../../lib/listPages";
import { ListCard } from "../../components/ListCard";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { useTargetHostId } from "../../lib/targetHost";
import { useApp } from "../../store";
import type { ArchivedWorkspaceRow as Row } from "../../../../shared/archivedWorkspaces";
import { loadArchivedWorkspaces, openArchivedDetail, stateWords, useArchivedWorkspaces, useArchivedWorkspacesEnabled } from "../../lib/archivedWorkspaces";

/** Details (the breakdown) are read for the first rows with a summary (the card's, or a sub-page's first 50); more open on expand. */
const AUTO_DETAILS = 50;
/** 长列表 B (docs/ui/long-list.md): the most recently archived first; the host's order was its own. */
const byArchived = byNewest((row: Row) => row.archivedAt);

/** `all`: the whole list on its own sub-page (长列表 batch 1); the card shows the 5 most recently archived. */
export function ArchivedWorkspacesSection({ hostId, all = false }: { hostId: string; all?: boolean }) {
  const { t } = useI18n();
  const enabled = useArchivedWorkspacesEnabled(hostId);
  const state = useArchivedWorkspaces(hostId, enabled);
  const rows = state.rows;
  useEffect(() => {
    if (!enabled || !rows) return;
    // The first rows on screen: the same order as the list.
    for (const r of [...rows].sort(byArchived).filter((r) => r.summary).slice(0, all ? AUTO_DETAILS : ON_PAGE)) if (!state.details[r.projectId]) void openArchivedDetail(hostId, r.projectId);
  }, [enabled, rows, hostId, all]); // eslint-disable-line react-hooks/exhaustive-deps -- details: read once per list
  if (!enabled) return null;
  const list = rows && <ListCard all={all} items={rows} id="storage.archivedWorkspaces" anchor={settingsAnchorId("storage-archived-all")} compare={byArchived}
    text={(row) => [row.name, row.projectId, row.workspaceRoot, stateWords(t, row.state)]}
    basis={t("list.order.archived")} order={t("list.order.archived")} empty={t("archivedWs.empty")}
    onAll={() => useApp.getState().openSettings("storage", { sub: "archived" })}
    row={(row) => <ArchivedWorkspaceRow key={row.projectId} hostId={hostId} row={row} state={state} owner />} />;
  const notes = <>
    {state.error && <ErrorNote onRetry={() => void loadArchivedWorkspaces(hostId)} retryLabel={t("storage.retry")}>{state.error}</ErrorNote>}
    {!rows && state.loading && <Loading rows={2} />}
  </>;
  if (all) return <div data-archived-workspaces={hostId}>{notes}{list}</div>;
  return (
    <Section title={t("archivedWs.title")} info={t("archivedWs.info")} id={settingsAnchorId(STORAGE_ANCHOR.archivedWorkspaces)}>
      <div data-archived-workspaces={hostId}>
        {notes}
        {rows && !rows.length && <p className="py-3 text-xs text-subtle">{t("archivedWs.empty")}</p>}
        {list}
      </div>
    </Section>
  );
}

export function ArchivedWorkspacesSubPage() {
  useScrollToSettingsAnchor();
  const hostId = useTargetHostId();
  return <ArchivedWorkspacesSection key={hostId} hostId={hostId} all />;
}
