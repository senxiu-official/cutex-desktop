import { useState } from "react";
import { PA_PARITY_KEYS, type PaAssistant, type PaParityKey } from "../../../../shared/personalAssistants";
import { Section, SettingRow, Toggle } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { refreshAssistant, updateAssistant } from "../../lib/personalAssistantStore";
import { paErrorText } from "./paHooks";

const PARITY_LABELS: Record<PaParityKey, MessageKey> = {
  memberContact: "personal-assistants.parity.memberContact",
  memberRuntime: "personal-assistants.parity.memberRuntime",
  memberPause: "personal-assistants.parity.memberPause",
  memberSettings: "personal-assistants.parity.memberSettings",
  memberRename: "personal-assistants.parity.memberRename",
  agendaRead: "personal-assistants.parity.agendaRead",
  agendaWrite: "personal-assistants.parity.agendaWrite",
  memoRead: "personal-assistants.parity.memoRead",
  memoWrite: "personal-assistants.parity.memoWrite",
  scheduleRead: "personal-assistants.parity.scheduleRead",
  scheduleWrite: "personal-assistants.parity.scheduleWrite",
  upgradeRead: "personal-assistants.parity.upgradeRead",
};

export function ParityCard({ hostId, assistant, supported, readOnly }: {
  hostId: string;
  assistant: PaAssistant;
  supported?: boolean;
  readOnly: boolean;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ stale: boolean; text: string } | null>(null);
  const title = t("personal-assistants.parity.title");
  const { parity } = assistant;
  if (supported === false) return <Section title={title} hint={t("personal-assistants.parity.unsupported")} />;
  if (!parity || (!supported && !readOnly)) return <Section title={title} hint={t("personal-assistants.parity.unavailable")} />;

  async function save(key: PaParityKey, enabled: boolean) {
    if (!supported || readOnly || busy || !parity || parity[key] === enabled) return;
    setBusy(true);
    setNote(null);
    try {
      await updateAssistant(hostId, assistant, { kind: "parity", parity: { ...parity, [key]: enabled } });
    } catch (error) {
      if (STALE_CODES.has(paErrorCode(error) ?? "")) {
        await refreshAssistant(hostId, assistant.id).catch(() => {});
        setNote({ stale: true, text: t("personal-assistants.form.stale") });
      } else {
        setNote({ stale: false, text: paErrorText(error, t) });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={title} info={t("personal-assistants.parity.info")}>
      {note && <div role="status" className={note.stale ? "text-warn-text" : "text-danger-text"}>{note.text}</div>}
      <div aria-busy={busy}>
        {PA_PARITY_KEYS.map((key) => {
          const label = t(PARITY_LABELS[key]);
          return (
            <SettingRow key={key} label={label} agents="none" source="host" readOnly={readOnly}>
              <Toggle label={label} checked={parity[key]} disabled={readOnly || busy} onChange={(enabled) => void save(key, enabled)} />
            </SettingRow>
          );
        })}
      </div>
    </Section>
  );
}
