// 设置 → 项目角色 (r318, Alice 12-03): 「换主管、授权时不用我确认」. Off by default: a Director change or a 副主管 grant /
// revoke the assistant asks for waits for the owner's card (kind personal_assistant_project_roles). Independent of
// 建项目's 自动批准. Saved at once as `{kind:"projectRoles", autoConfirm}` at the shown revision; a host without
// `projectRoleAdministration` in the assistant's capabilities shows nothing.
import { useI18n } from "../../i18n";
import { Section, SettingRow, Toggle } from "../../components/settings/Form";
import type { PaView } from "../../../../shared/personalAssistants";
import { updateAssistant } from "../../lib/personalAssistantStore";
import { useAssistantSave } from "./useAssistantSave";

export function ProjectRolesPolicyCard({ hostId, view, readOnly }: { hostId: string; view: PaView; readOnly: boolean }) {
  const { t } = useI18n();
  const a = view.assistant;
  const { busy, run, note } = useAssistantSave(hostId, a.id);
  if (view.capabilities.projectRoleAdministration !== true) return null;
  const on = a.autoConfirmProjectRoleChanges === true;
  const save = (autoConfirm: boolean) => run(() => updateAssistant(hostId, a, { kind: "projectRoles", autoConfirm }));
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
