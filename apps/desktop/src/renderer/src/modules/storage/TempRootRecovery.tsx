// 临时目录无法使用 (r49; cutex storage-temp-root-recovery-v1): under the 临时目录 row when its registered root is
// unavailable. Shows the directory, the reason with its code, the sessions that cannot start, and the two ways out:
// 重新绑定 (same path, e.g. after a reformat or a host name / home change) and 改回默认临时目录 for the stopped
// sessions. Neither copies nor removes files, so the click is the owner's choice and needs no second confirm.
import { STORAGE_TEMP_ROOT_RECOVERY_FEATURE, type DefaultDirectories } from "../../../../shared/storageLocations";
import { Button, InfoTip, SettingsGroup } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { useSidebarModel } from "../../lib/sidebarView";
import { useTargetFeatures } from "../../lib/targetHost";
import { directoryReasonText, offeredActions, refusalText } from "./locationModel";
import { useTempRootRecovery } from "./migrationHooks";
import { migrationReasonText } from "./migrationModel";

export function TempRootRecovery(props: { hostId: string; rootId: string; revision: number; reason: string | null; onSettings(value: DefaultDirectories): void }) {
  const supported = useTargetFeatures().has(STORAGE_TEMP_ROOT_RECOVERY_FEATURE);
  return supported ? <Panel {...props} /> : null;
}

function Panel({ hostId, rootId, revision, reason, onSettings }: { hostId: string; rootId: string; revision: number; reason: string | null; onSettings(value: DefaultDirectories): void }) {
  const rec = useTempRootRecovery(hostId, rootId);
  const { t } = useI18n();
  const tr = (key: string, vars?: Record<string, string | number>) => t(key as MessageKey, vars);
  const { groups, chats, archived } = useSidebarModel();
  const names = new Map([...groups.flatMap((g) => [...g.online, ...g.offline]), ...chats, ...archived].map((row) => [row.session.cutexSessionId, row.session.displayName || row.name]));
  const data = rec.data;
  if (!data && !rec.error) return null;
  const stopped = data?.sessions.filter((s) => s.resettable).length ?? 0;
  const running = (data?.sessions.length ?? 0) - stopped;
  // Only the actions cutex offers (e.g. no rebind once the directory no longer exists).
  const actions = offeredActions(data?.recoveryActions, ["rebind", "resetSessions"]);
  return (
    <div className="mb-2 rounded-md border border-warn/30 bg-warn/5 px-3 py-2 text-xs" data-testid="temp-root-recovery">
      {data && <>
        <p className="font-medium text-warn">{t("storage.recover.title")}</p>
        {/* The path and reason are on the 临时目录 row above; a newer reason from this read only when it differs. */}
        {data.reasonCode && data.reasonCode !== reason && <p className="mt-0.5 text-warn">{directoryReasonText(tr, data.reasonCode)}</p>}
        <p className="mt-1 text-muted">{t("storage.recover.sessions", { n: data.sessions.length })}</p>
        <ul className="mt-0.5 flex max-h-24 flex-wrap gap-x-3 gap-y-0.5 overflow-y-auto text-subtle">
          {data.sessions.map((s) => <li key={s.sessionId}>{names.get(s.sessionId) ?? s.sessionId}{!s.resettable && ` · ${t("storage.recover.running")}`}</li>)}
        </ul>
        {actions.size > 0 ? (
          <SettingsGroup agents="newAgents" source="host">
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {actions.has("rebind") && <>
                <Button primary disabled={rec.busy} onClick={() => void rec.rebind(revision).then((value) => value && onSettings(value))}>{t("storage.recover.rebind")}</Button>
                <InfoTip>{t("storage.recover.rebindInfo")}</InfoTip>
              </>}
              {actions.has("resetSessions") && <>
                <Button primary={!actions.has("rebind")} disabled={rec.busy || !stopped} title={!stopped ? t("storage.recover.resetNone") : undefined} onClick={() => void rec.resetStopped()}>{t("storage.recover.reset", { n: stopped })}</Button>
                <InfoTip>{t("storage.recover.resetInfo")}</InfoTip>
              </>}
            </div>
          </SettingsGroup>
        ) : <p className="mt-1 text-subtle">{t("storage.recover.noActions")}</p>}
        {actions.has("resetSessions") && running > 0 && <p className="mt-1 text-subtle">{t("storage.recover.runningHint", { n: running })}</p>}
        {rec.updated != null && <p className="mt-1 text-ok-text">{t("storage.recover.updated", { n: rec.updated })}</p>}
      </>}
      {/* A session in a workspace move refuses the reset with a workspace_* reason: its own words and code. */}
      {rec.error && <p role="alert" className="mt-1 text-danger">{/^(workspace_|migration_)/.test(rec.error.reasonCode ?? rec.error.code) ? migrationReasonText(tr, rec.error.reasonCode ?? rec.error.code) : refusalText(tr, rec.error, "rebind")}</p>}
    </div>
  );
}
