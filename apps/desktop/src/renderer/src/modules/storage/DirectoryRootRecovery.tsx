// 快速对话目录 / 临时项目目录无法使用 (cutex b6c60bed, storage-directory-root-recovery-v1): under the row when its
// registered root is unavailable. Only 重新绑定 (the same path, e.g. after a reformat or a host name / home change):
// its sessions keep their own workspaces, so there is nothing to reset. Nothing is copied or removed, so the click
// needs no second confirm. A copy of this Cutex home is refused with directory_in_use and the original home's path.
import { STORAGE_DIRECTORY_ROOT_RECOVERY_FEATURE, type DefaultDirectories } from "../../../../shared/storageLocations";
import { Button, InfoTip, SettingsGroup } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { useTargetFeatures } from "../../lib/targetHost";
import { directoryReasonText, offeredActions, refusalText } from "./locationModel";
import { useDirectoryRootRecovery } from "./migrationHooks";

type Props = { hostId: string; rootId: string; revision: number; reason: string | null; onSettings(value: DefaultDirectories): void };

export function DirectoryRootRecovery(props: Props) {
  const supported = useTargetFeatures().has(STORAGE_DIRECTORY_ROOT_RECOVERY_FEATURE);
  return supported ? <Panel {...props} /> : null;
}

function Panel({ hostId, rootId, revision, reason, onSettings }: Props) {
  const rec = useDirectoryRootRecovery(hostId, rootId);
  const { t } = useI18n();
  const tr = (key: string, vars?: Record<string, string | number>) => t(key as MessageKey, vars);
  const data = rec.data;
  if (!data && !rec.error) return null;
  // Only the actions cutex offers (e.g. no rebind once the directory no longer exists).
  const actions = offeredActions(data?.recoveryActions, ["rebind"]);
  return (
    <div className="mb-2 rounded-md border border-warn/30 bg-warn/5 px-3 py-2 text-xs" data-testid="directory-root-recovery">
      {data && !data.available && <>
        <p className="font-medium text-warn">{t("storage.recover.rootTitle")}</p>
        {/* The path and reason are on the row above; a newer reason from this read only when it differs. */}
        {data.reasonCode && data.reasonCode !== reason && <p className="mt-0.5 text-warn">{directoryReasonText(tr, data.reasonCode)}</p>}
        {actions.has("rebind") ? (
          <SettingsGroup agents="newAgents" source="host">
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button primary disabled={rec.busy} onClick={() => void rec.rebind(revision).then((value) => value && onSettings(value))}>{t("storage.recover.rebind")}</Button>
              <InfoTip>{t("storage.recover.rootRebindInfo")}</InfoTip>
            </div>
          </SettingsGroup>
        ) : <p className="mt-1 text-subtle">{t("storage.recover.noActions")}</p>}
      </>}
      {rec.error && <p role="alert" className="mt-1 text-danger">{refusalText(tr, rec.error, "rebind")}</p>}
    </div>
  );
}
