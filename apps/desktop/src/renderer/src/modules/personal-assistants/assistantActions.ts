// What the 个人助理 surface's ⋯ does to the assistant shown (the former page header's 停用 / 恢复, 重命名…, 头像…, 归档 /
// 恢复), with its busy flag and the last error. Hooks only (the header in ./TodayShelf draws them).
import { useState } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { useI18n } from "../../i18n";
import { promptDialog } from "../../lib/contextMenu";
import { renameAssistant, setAssistantArchived, updateAssistant } from "../../lib/personalAssistantStore";
import { PA_NAME_MAX, type PaAssistant } from "../../../../shared/personalAssistants";
import { useRetryId } from "./retryId";
import { paErrorText } from "./paHooks";

export function useAssistantActions(hostId: string, a: PaAssistant, session: SessionResource | null) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archiveId = useRetryId("archive");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(paErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  /** 重命名…: the PA record and its agent's display name, both in cutex (r299 keeps them apart). */
  const rename = async () => {
    const next = (await promptDialog(t("personal-assistants.rename.title"), a.config.name, { maxLength: PA_NAME_MAX, hint: t("personal-assistants.rename.hint") }))?.trim();
    if (!next || next === a.config.name) return;
    // r301 renames the agent with the record; r299: the agent first (renameAgent renames the record too).
    await run(async () => {
      if (session && a.lifecycle === undefined) await (await import("../../lib/menus")).renameAgent(session, t, next, hostId);
      else await renameAssistant(hostId, a, next);
    });
  };
  const avatar = () => {
    if (session) void run(async () => (await import("../../lib/menus")).editAgentInfo(session, hostId));
  };
  const setEnabled = (enabled: boolean) => void run(() => updateAssistant(hostId, a, { kind: "enabled", enabled }));
  /** r301 归档 / 恢复 of the whole assistant; the id is kept for a retry after a lost reply. */
  const setArchived = (archived: boolean) =>
    void run(async () => {
      try {
        await setAssistantArchived(hostId, a, archived, archiveId.next({ id: a.id, revision: a.revision, archived }));
        archiveId.settle();
      } catch (e) {
        archiveId.settle(e);
        throw e;
      }
    });
  return { busy, error, rename, avatar, setEnabled, setArchived };
}
