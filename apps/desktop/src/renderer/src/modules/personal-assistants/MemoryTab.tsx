// An assistant's 记忆 tab (owner 2026-12-31: 「看不到 PA 的记忆」): its own memory (cutex `pa_memory`, ./NotesList) and the
// memory of its home project — the hidden coordination project `<id>-home` every assistant works in, whose memory cutex
// injects like any project's. That one is the shared project memory card (versions, undo), on the assistant's host.
import { useI18n } from "../../i18n";
import { TargetHostContext } from "../../lib/targetHost";
import { ShellSection } from "../../components/settings/SettingsShell";
import { ProjectMemorySection } from "../../components/projectMemory/ProjectMemorySection";
import { PA_NOTES_DELETE_FEATURE, type PaAssistant } from "../../../../shared/personalAssistants";
import { NotesList } from "./NotesList";
import type { PaHost } from "./paHooks";

export function MemoryTab({ hostId, assistant, host, readOnly }: { hostId: string; assistant: PaAssistant; host: PaHost | undefined; readOnly: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <ShellSection id="own-memory" label={t("personal-assistants.notes.title")}>
        <NotesList hostId={hostId} assistantId={assistant.id} deletable={!!host?.featureSet?.has(PA_NOTES_DELETE_FEATURE)} readOnly={readOnly} />
      </ShellSection>
      {assistant.coordinationProjectId && (
        <ShellSection id="home-memory" label={t("personal-assistants.memory.home")}>
          <div data-pa-home-memory={assistant.coordinationProjectId}>
            <TargetHostContext value={hostId}>
              <ProjectMemorySection hostId={hostId} projectId={assistant.coordinationProjectId} title={t("personal-assistants.memory.home")} hint={t("personal-assistants.memory.homeHint")} />
            </TargetHostContext>
          </div>
        </ShellSection>
      )}
    </>
  );
}
