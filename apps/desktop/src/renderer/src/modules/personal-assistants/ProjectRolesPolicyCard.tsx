// 设置 → 项目角色 (r318, Alice 12-03): 「换主管、授权时不用我确认」. Off by default: a Director change or a 副主管 grant /
// revoke the assistant asks for waits for the owner's card (kind personal_assistant_project_roles). Independent of
// 建项目's 自动批准. Saved at once as `{kind:"projectRoles", autoConfirm}` at the shown revision; a host without
// `projectRoleAdministration` in the assistant's capabilities shows nothing.
import { useState } from "react";
import { useI18n } from "../../i18n";
import { Section, SettingRow, Toggle } from "../../components/settings/Form";
import type { PaView } from "../../../../shared/personalAssistants";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { refreshAssistant, updateAssistant } from "../../lib/personalAssistantStore";
import { paErrorText } from "./paHooks";

export function ProjectRolesPolicyCard({ hostId, view, readOnly }: { hostId: string; view: PaView; readOnly: boolean }) {
  const { t } = useI18n();
  const a = view.assistant;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  if (view.capabilities.projectRoleAdministration !== true) return null;
  const on = a.autoConfirmProjectRoleChanges === true;
  const save = async (autoConfirm: boolean) => {
    setBusy(true);
    setNote(null);
    try {
      await updateAssistant(hostId, a, { kind: "projectRoles", autoConfirm });
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) {
        await refreshAssistant(hostId, a.id).catch(() => {});
        setNote({ tone: "warn", text: t("personal-assistants.form.stale") });
      } else setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-pa-project-roles={on ? "auto" : "confirm"}>
      <Section title={t("personal-assistants.projectRoles.title")}>
        {note && <div className={`mb-2 text-caption/[inherit] ${note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status">{note.text}</div>}
        <SettingRow agents="none" source="host" label={t("personal-assistants.projectRoles.auto")} info={t("personal-assistants.projectRoles.autoInfo")}>
          <Toggle checked={on} disabled={readOnly || busy} label={t("personal-assistants.projectRoles.auto")} onChange={(v) => void save(v)} />
        </SettingRow>
      </Section>
    </div>
  );
}
