// 新会话的默认目录 (owner 2026-12-10: agents should not write to C: by default; cutex r329
// storage-default-directories-v1). Per host: the temporary, quick-chat and temporary-project roots of future sessions.
// A change applies at once with no confirm (only new sessions use it; nothing moves). Moving existing agents is a
// later stage and has no button here.
import { useState } from "react";
import { DEFAULT_DIRECTORY_KINDS, STORAGE_DEFAULT_DIRECTORIES_FEATURE, type DefaultDirectoryKind, type StorageLocationRefusal } from "../../../../shared/storageLocations";
import { Button, ErrorNote, Loading, Notice, ResetButton, Section, SettingRow, TextField } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import { folderPickBlockedOn, pickDirectory } from "../../lib/remoteMode";
import { useTargetFeatures } from "../../lib/targetHost";
import { useDefaultDirectories } from "./locationHooks";
import { TempRootRecovery } from "./TempRootRecovery";
import { DirectoryRootRecovery } from "./DirectoryRootRecovery";
import { directoryRowAnchor } from "../../../../shared/directoryRootBlock";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { directoryReasonText, isOwnerLocalRefusal, onSystemDrive, refusalText } from "./locationModel";

/** Each root's label and (i): fixed keys (the three kinds are the desktop's own list, not a backend value). */
const LABELS: Record<DefaultDirectoryKind, { label: MessageKey; info: MessageKey }> = {
  runtimeTempRoot: { label: "storage.dirs.runtimeTempRoot", info: "storage.dirs.runtimeTempRoot.info" },
  quickChatRoot: { label: "storage.dirs.quickChatRoot", info: "storage.dirs.quickChatRoot.info" },
  temporaryProjectRoot: { label: "storage.dirs.temporaryProjectRoot", info: "storage.dirs.temporaryProjectRoot.info" },
};

export function DefaultDirectoriesSection({ hostId, connected }: { hostId: string; connected: boolean }) {
  const supported = useTargetFeatures().has(STORAGE_DEFAULT_DIRECTORIES_FEATURE);
  const dirs = useDefaultDirectories(hostId, supported && connected);
  const { t } = useI18n();
  const tr = (key: string, vars?: Record<string, string | number>) => t(key as MessageKey, vars);
  // A conversation's start error links here (shared/directoryRootBlock): scroll to that directory's row.
  useScrollToSettingsAnchor();
  if (!supported) return null;
  return (
    <Section id={settingsAnchorId(directoryRowAnchor(null))} title={t("storage.dirs.title")} hint={t("storage.dirs.hint")} info={t("storage.dirs.info")}>
      {dirs.error && (isOwnerLocalRefusal(dirs.error) ? <Notice tone="info">{refusalText(tr, dirs.error)}</Notice> : (
        <ErrorNote>{refusalText(tr, dirs.error)}<button type="button" className="ml-2 underline" onClick={() => void dirs.load()}>{t("storage.retry")}</button></ErrorNote>
      ))}
      {dirs.conflict && <Notice tone="info">{t("storage.dirs.conflict")}</Notice>}
      {!dirs.data && !dirs.error && <Loading rows={3} />}
      {dirs.data && DEFAULT_DIRECTORY_KINDS.map((kind) => <DirectoryRow key={kind} kind={kind} hostId={hostId} dirs={dirs} />)}
    </Section>
  );
}

function DirectoryRow({ kind, hostId, dirs }: { kind: DefaultDirectoryKind; hostId: string; dirs: ReturnType<typeof useDefaultDirectories> }) {
  const { t } = useI18n();
  const tr = (key: string, vars?: Record<string, string | number>) => t(key as MessageKey, vars);
  const entry = dirs.data!.directories[kind];
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<StorageLocationRefusal | null>(null);
  const save = async (path: string | null) => {
    setError(null);
    const refused = await dirs.save({ [kind]: path });
    setError(refused);
    if (!refused) setTyping(false);
  };
  const pick = async () => {
    const path = await pickDirectory(entry.configuredPath ?? entry.effectivePath, hostId);
    if (path) await save(path);
  };
  const shown = entry.effectivePath ?? entry.configuredPath;
  const builtIn = entry.configuredPath === null;
  const unavailable = entry.status !== "available";
  const blocked = folderPickBlockedOn(hostId);
  return (
    <SettingRow
      agents="newAgents"
      source="host"
      anchorId={settingsAnchorId(directoryRowAnchor(kind))}
      label={t(LABELS[kind].label)}
      info={t(LABELS[kind].info)}
      hint={
        <span className="block space-y-0.5" data-testid={`default-dir-${kind}`}>
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="break-all font-mono">{shown ?? "—"}</span>
            {builtIn && <Tag>{t("storage.dirs.builtIn")}</Tag>}
          </span>
          {unavailable && <span className="block text-warn" data-testid="default-dir-unavailable">{t("storage.dirs.unavailable", { reason: directoryReasonText(tr, entry.reasonCode ?? "directory_unavailable") })}</span>}
          {!unavailable && onSystemDrive(shown) && <span className="block text-subtle" data-testid="default-dir-system-drive">{t("storage.dirs.systemDrive")}</span>}
          {typing && (
            <span className="block pt-1">
              <TextField mono width="w-80" label={t(LABELS[kind].label)} value={entry.configuredPath ?? ""} placeholder={t("storage.dirs.pathPlaceholder")} disabled={dirs.busy} onCommit={(value) => (value.trim() ? save(value.trim()) : undefined)} />
            </span>
          )}
          {error && <span className="block text-danger" role="alert">{refusalText(tr, error)}</span>}
          {unavailable && entry.rootId && <span className="block pt-1">{kind === "runtimeTempRoot"
            ? <TempRootRecovery hostId={hostId} rootId={entry.rootId} revision={dirs.data!.revision} reason={entry.reasonCode} onSettings={dirs.adopt} />
            : <DirectoryRootRecovery hostId={hostId} rootId={entry.rootId} revision={dirs.data!.revision} reason={entry.reasonCode} onSettings={dirs.adopt} />}</span>}
        </span>
      }
      reset={!builtIn ? <ResetButton title={t("storage.dirs.reset")} disabled={dirs.busy} onClick={() => void save(null)} /> : undefined}
    >
      <div className="flex flex-wrap justify-end gap-2">
        {!blocked && <Button disabled={dirs.busy} onClick={() => void pick()}>{t("storage.dirs.pick")}</Button>}
        <Button disabled={dirs.busy} onClick={() => setTyping((v) => !v)}>{t(typing ? "storage.dirs.typeClose" : "storage.dirs.type")}</Button>
      </div>
    </SettingRow>
  );
}
