// 新建个人助理's 「默认自动批准」: the host's default rule kinds as switches, with the icons and names of the 自动批准规则
// popover (components/CutexRulesChip); what they mean (until revoked, all its projects) is in the ⓘ.
import { useI18n, type MessageKey } from "../../i18n";
import { KindTile } from "../../components/CutexRulesChip";
import { SettingRow, Toggle } from "../../components/settings/Form";
import { PA_DEFAULT_RULE_KINDS } from "../../../../shared/personalAssistants";
import type { DefaultRules } from "./defaultRules";
import { useBrowserIdentitiesV1 } from "../../lib/browserIdentitiesV1";

export function DefaultRulesChoice({ hostId, value, onChange, disabled }: { hostId?: string; value: DefaultRules; onChange(next: DefaultRules): void; disabled?: boolean }) {
  const { t } = useI18n();
  // r308: with browser identities a claim needs no rule (main answers it from the identity's 谁可以用); hidden there.
  const identitiesV1 = useBrowserIdentitiesV1(hostId);
  const kinds = PA_DEFAULT_RULE_KINDS.filter((k) => !(identitiesV1 && k === "browser_claim"));
  const on = kinds.filter((k) => value[k]).length;
  return (
    <SettingRow agents="none" source="host" label={t("personal-assistants.form.defaultRules")} info={t("personal-assistants.form.defaultRulesInfo")}
      sample={
        <div className="mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-4 gap-y-1" data-pa-default-rules="">
          {kinds.map((kind) => {
            const label = t(`approvals.kind.${kind}` as MessageKey);
            return (
              <div key={kind} className="flex min-w-0 items-center gap-2 py-0.5" data-pa-default-rule={kind} data-tip={t(`approvals.rules.kindHint.${kind}` as MessageKey)}>
                <KindTile kind={kind} />
                <span className={`min-w-0 flex-1 truncate text-sm ${value[kind] ? "" : "text-subtle"}`}>{label}</span>
                <Toggle checked={value[kind]} disabled={disabled} label={label} onChange={(checked) => onChange({ ...value, [kind]: checked })} />
              </div>
            );
          })}
        </div>
      }>
      <span className="text-xs text-subtle tabular-nums" data-pa-default-rules-count="">{t("personal-assistants.form.defaultRulesCount", { n: on, total: kinds.length })}</span>
    </SettingRow>
  );
}
