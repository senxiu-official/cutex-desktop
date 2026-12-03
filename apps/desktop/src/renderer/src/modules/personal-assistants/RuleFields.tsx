// The time rule's controls (ruleDraft): 每天 / 每周 / 每隔 n 小时, the weekday, the host-local time or the hours.
import type { MessageKey } from "../../i18n";
import { useI18n } from "../../i18n";
import { Segmented, Select, TextInput } from "../../components/settings/Form";
import type { RuleDraft } from "./ruleDraft";

export function RuleFields({ draft, disabled }: { draft: RuleDraft; disabled: boolean }) {
  const { t } = useI18n();
  const { kind, setKind, time, setTime, weekday, setWeekday, hours, setHours } = draft;
  return (
    <div className="flex flex-wrap items-center gap-2" data-pa-template-rule={kind}>
      <Segmented
        value={kind}
        onChange={setKind}
        label={t("personal-assistants.templates.form.rule")}
        disabled={disabled}
        options={[
          { value: "daily", label: t("personal-assistants.templates.form.daily") },
          { value: "weekly", label: t("personal-assistants.templates.form.weekly") },
          { value: "interval", label: t("personal-assistants.templates.form.interval") },
        ]}
      />
      {kind === "weekly" && (
        <Select value={weekday} onChange={setWeekday} width="w-24" label={t("personal-assistants.templates.form.weekly")} options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: t(`personal-assistants.templates.weekday.${d}` as MessageKey) }))} disabled={disabled} />
      )}
      {kind === "interval" ? (
        <span className="flex items-center gap-1">
          <TextInput value={hours} onChange={(v) => setHours(v.replace(/\D/g, "").slice(0, 4))} width="w-16" mono label={t("personal-assistants.templates.form.hours")} disabled={disabled} />
          <span className="text-caption/[inherit] text-subtle">{t("personal-assistants.templates.form.hours")}</span>
        </span>
      ) : (
        <TextInput value={time} onChange={(v) => setTime(v.slice(0, 5))} width="w-20" mono placeholder="09:00" label={t("personal-assistants.templates.form.timeHint")} disabled={disabled} />
      )}
    </div>
  );
}
