// Layered defaults of 额度用完后自动继续 (cutex quota-auto-continue-layers-v1, delegation bf29a6): the global switch on
// 设置 › 新建默认 with a way to the accounts that set their own, and one row per account on its page (跟随全局 / 开 / 关).
// An agent's own choice (规则 › 额度, QuotaContinueSwitch) wins over both. Hidden on a host without the capability.
import { useState } from "react";
import { QUOTA_CONTINUE_FEATURE, NATIVE_QUOTA_CONTINUE_FEATURE, accountEffective, ownAccountSettings, type QuotaSetting } from "../../../../shared/quotaContinue";
import { useI18n } from "../../i18n";
import { quotaLayersSupported, setQuotaAccount, setQuotaGlobal, useQuotaDefaults } from "../../lib/quotaContinue";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useApp } from "../../store";
import { Section, Segmented, SettingRow, SubPageRow, Toggle } from "./Form";

/** Accounts named in 「N 个账号单独设置 ›」 before 「等 N 个」. */
const NAMED_ACCOUNTS = 3;

/**
 * 新建默认 → 额度用完后自动继续: the global switch, and 「N 个账号单独设置 ›」 naming the accounts that do not follow it
 * (claude：开、gamma：关, the first three, then 等 N 个). Unlike the rest of the page it applies to existing agents at once.
 */
export function QuotaContinueGlobalSection() {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const supported = quotaLayersSupported(useTargetFeatures());
  const defaults = useQuotaDefaults(hostId, supported);
  const [busy, setBusy] = useState<boolean | null>(null);
  if (!supported || !defaults) return null;
  const own = ownAccountSettings(defaults);
  const named = own.slice(0, NAMED_ACCOUNTS)
    .map((a) => t("quotaContinue.defaults.ownAccount", { name: a.name || a.accountId, state: t(a.setting === "on" ? "quotaContinue.state.on" : "quotaContinue.state.off") }))
    .join(t("quotaContinue.defaults.listSep"));
  const summary = own.length > NAMED_ACCOUNTS ? t("quotaContinue.defaults.ownAccountsMore", { list: named, n: own.length, more: own.length - NAMED_ACCOUNTS }) : named;
  const change = async (on: boolean) => {
    setBusy(on);
    try { await setQuotaGlobal(hostId, on); } finally { setBusy(null); }
  };
  return (
    <Section id={settingsAnchorId("quotaContinue")} title={t("quotaContinue.defaults.title")} hint={t("quotaContinue.defaults.existingHint")}>
      <SettingRow agents="now" source="host" label={t("quotaContinue.menu")} info={t("quotaContinue.defaults.globalHint")}>
        <Toggle data-testid="quota-continue-global" checked={busy ?? defaults.global} disabled={busy !== null} onChange={(v) => void change(v)} />
      </SettingRow>
      {own.length > 0 && <SubPageRow title={t("quotaContinue.defaults.ownAccounts", { n: own.length })} summary={<span data-testid="quota-continue-own-accounts">{summary}</span>} onOpen={() => useApp.getState().openSettings("profiles")} />}
    </Section>
  );
}

/** The capability an account's agents need, by its CLI kind (null: they cannot continue after a limit). */
function accountFeature(cliKind: string): string | null {
  return cliKind === "claude" ? QUOTA_CONTINUE_FEATURE : cliKind === "codex" ? NATIVE_QUOTA_CONTINUE_FEATURE : null;
}

/** An account's page → 额度: its agents' default, 跟随全局（开）/ 开 / 关. */
export function QuotaContinueAccountRow({ accountId, cliKind }: { accountId: string; cliKind: string }) {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const features = useTargetFeatures();
  const feature = accountFeature(cliKind);
  const supported = quotaLayersSupported(features) && !!feature && features.has(feature);
  const defaults = useQuotaDefaults(hostId, supported);
  const [busy, setBusy] = useState<QuotaSetting | null>(null);
  if (!supported || !defaults) return null;
  const setting = defaults.accounts.find((a) => a.accountId === accountId)?.setting ?? "inherit";
  const global = t(defaults.global ? "quotaContinue.state.on" : "quotaContinue.state.off");
  const choose = async (next: QuotaSetting) => {
    setBusy(next);
    try { await setQuotaAccount(hostId, accountId, next); } finally { setBusy(null); }
  };
  return (
    <SettingRow agents="now" source="host" label={t("quotaContinue.menu")} info={t("quotaContinue.defaults.accountHint")}>
      <span data-testid="quota-continue-account" data-effective={String(accountEffective(defaults, accountId))}>
        <Segmented<QuotaSetting>
          label={t("quotaContinue.menu")}
          value={busy ?? setting}
          disabled={busy !== null}
          onChange={(v) => void choose(v)}
          options={[
            { value: "inherit", label: t("quotaContinue.setting.inheritGlobalState", { state: global }) },
            { value: "on", label: t("quotaContinue.state.on") },
            { value: "off", label: t("quotaContinue.state.off") },
          ]}
        />
      </span>
    </SettingRow>
  );
}
