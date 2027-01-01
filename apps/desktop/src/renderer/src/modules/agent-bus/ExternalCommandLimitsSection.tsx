// 外部命令上限 (cutex r357 A, lib/externalCommandLimits) in 协作 → 高级: three numbers, each saved when committed as a
// one-key PATCH and applied at once (running commands keep their old deadline). Hidden on a host whose settings carry
// no limits. A field is disabled while its save is in flight; a refused save shows the error and reads the host again.
import { useState } from "react";
import { ErrorNote, Loading, NumberField, ResetButton, Section, SettingRow } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { useGlobalSettings } from "../../lib/globalSettings";
import { settingsAnchorId } from "../../lib/settingsNav";
import {
  EXTERNAL_COMMAND_LIMIT_DEFAULTS, EXTERNAL_COMMAND_LIMIT_KEYS, EXTERNAL_COMMAND_LIMIT_RANGE, externalCommandLimitPatch, readExternalCommandLimits,
  type ExternalCommandLimitKey,
} from "../../lib/externalCommandLimits";

export const EXTERNAL_COMMAND_LIMITS_ANCHOR = "agent-bus.externalCommandLimits";

const LABEL: Readonly<Record<ExternalCommandLimitKey, MessageKey>> = {
  perAgent: "agent-bus.externalCommandLimits.perAgent",
  perHost: "agent-bus.externalCommandLimits.perHost",
  timeoutSeconds: "agent-bus.externalCommandLimits.timeoutSeconds",
};
const INFO: Readonly<Record<ExternalCommandLimitKey, MessageKey>> = {
  perAgent: "agent-bus.externalCommandLimits.perAgentInfo",
  perHost: "agent-bus.externalCommandLimits.perHostInfo",
  timeoutSeconds: "agent-bus.externalCommandLimits.timeoutSecondsInfo",
};
const UNIT: Readonly<Record<ExternalCommandLimitKey, MessageKey>> = {
  perAgent: "agent-bus.externalCommandLimits.unit",
  perHost: "agent-bus.externalCommandLimits.unit",
  timeoutSeconds: "agent-bus.seconds",
};

export function ExternalCommandLimitsSection() {
  const { t } = useI18n();
  const { settings, error, patch, reload } = useGlobalSettings();
  const [saving, setSaving] = useState<ExternalCommandLimitKey | null>(null);
  const value = readExternalCommandLimits(settings);
  if (settings && !value) return null;
  const save = async (key: ExternalCommandLimitKey, next: number | null) => {
    const body = externalCommandLimitPatch(key, next);
    // Emptied or not a number: nothing is sent, the field shows the host's value again.
    if (!body || next === value?.[key]) return;
    setSaving(key);
    if (!(await patch(body))) await reload();
    setSaving(null);
  };
  return (
    <Section id={settingsAnchorId(EXTERNAL_COMMAND_LIMITS_ANCHOR)} title={t("agent-bus.externalCommandLimits")} info={t("agent-bus.externalCommandLimitsInfo")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {value ? (
        EXTERNAL_COMMAND_LIMIT_KEYS.map((key) => {
          const [min, max] = EXTERNAL_COMMAND_LIMIT_RANGE[key];
          const def = EXTERNAL_COMMAND_LIMIT_DEFAULTS[key];
          return (
            <SettingRow
              key={key}
              agents="now"
              source="host"
              label={t(LABEL[key])}
              info={t(INFO[key], { min, max, def })}
              reset={<ResetButton disabled={saving === key || value[key] === def} onClick={() => void save(key, def)} />}
            >
              <span className="flex items-center" data-external-command-limit={key}>
                <NumberField value={value[key]} range={EXTERNAL_COMMAND_LIMIT_RANGE[key]} unit={t(UNIT[key])} disabled={saving === key} label={t(LABEL[key])} onCommit={(v) => void save(key, v)} />
              </span>
            </SettingRow>
          );
        })
      ) : !error && <Loading rows={3} />}
    </Section>
  );
}
