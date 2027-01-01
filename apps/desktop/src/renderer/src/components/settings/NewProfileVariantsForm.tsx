// Settings → Profiles → 添加 on a host with cutex `profile-runtime-variants` (docs/design/042): provider → credential
// (write-only key; Advanced: a named host variable, DSH only) → runtime variants (cutex's compatibility; 需要安装 differs
// from 不支持) → default model per variant → name / colour. Older hosts keep NewProfileForm. The create is
// `POST /v2/profiles` and then `POST …/variants` / `PATCH {defaultVariant, color}` (contract §9.2: no atomic create);
// a later step that fails leaves the profile and says what is left to do on its page.
import { useEffect, useMemo, useRef, useState } from "react";
import { claudeAccountRowShown } from "../../lib/claudeAccounts";
import { useApp } from "../../store";
import { DEFAULT_CLAUDE_ACCOUNT } from "../../../../shared/claudeAccounts";
import type { ProfileDetail } from "../../../../shared/ipc";
import type { RuntimeCompatibility, VariantRuntime } from "../../../../shared/profileVariants";
import { credentialEnvName } from "../../../../shared/profileVariants";
import { useI18n, type MessageKey } from "../../i18n";
import { credentialFailureText } from "../../lib/credentialFailure";
import { createRequestOf } from "../../lib/profileCreate";
import { maskBaseUrlDraft, presetById, validBaseUrl } from "../../lib/profilePresets";
import { initialRuntimes, newProfilePlan, plannedDefault, previewCompatibility, reasonKey, RUNTIME_LABEL, statusKey, variantStatus, type NewProfileDraft, type NewProfileProvider } from "../../lib/profileVariants";
import { CodexInfoTip } from "../CodexInfoTip";
import { useProfilePresets } from "../../lib/useProfilePresets";
import { Button, Checkbox, Details, ErrorNote, FormFields, Notice, Section, Select, SettingRow, SettingsGroup, TextInput, Toggle } from "./Form";
import { AddressRow } from "./newProfile/AddressRow";
import { AuthStep } from "./newProfile/AuthStep";
import { ProviderCards, ProviderHeader } from "./newProfile/ProviderCards";
import { NameStep } from "./newProfile/NameStep";
import { addressSpecOf, cardChoice, choiceFor, choiceForPreset, choiceForStart, createPlanOf, defaultChoice, needsClaudeAccount, providerCards, resolveChoice, type NewProfileChoice, type NewProfileStart } from "../../lib/newProfileModel";
import { NewClaudeAccountRow } from "./ProfileClaudeAccount";
import { useTargetApi, useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useSettingsCard } from "../../lib/settingsDrafts";
import { ANTIGRAVITY_RUNTIME_COMPONENT, CLAUDE_RUNTIME_COMPONENT, componentBlocks, DSH_RUNTIME_COMPONENT, KIMI_RUNTIME_COMPONENT } from "../../lib/componentCard";
import { useComponentState } from "../../lib/componentView";
import { ComponentNotice } from "../ComponentCard";
import { CreationRuntimeTag } from "../CreationRuntimeTag";
import { Tag } from "../Tag";
import { DSH_DEFAULT_MODEL, DSH_EFFORTS, dshModelIds, runtimeModelChoices } from "@cutex-desktop/cutex-client/models";
import { ACP_RUNTIME_INFO, isAcpRuntime } from "../../lib/acpRuntimes";
import { KIMI_ACCOUNTS_FEATURE, KIMI_EFFORTS, KIMI_RUNTIME_PROFILES_FEATURE } from "../../../../shared/kimiAccounts";
import { KimiAccountSelect } from "./KimiAccountSelect";
import { useKimiAccountList } from "../../lib/kimiAccounts";
import { modelEfforts } from "../../lib/runtimeChoices";import { ANTIGRAVITY_PROFILES_FEATURE } from "../../lib/newProfileModel";
import { geminiSetup, publicGeminiSetup } from "../../lib/geminiSetup";
import { GeminiSetup, GeminiStage } from "../GeminiSetup";
import { RUNTIME_SETUP_FEATURE, setupChoices } from "../../../../shared/runtimeSetup";
import { EMPTY_SETUP, useRuntimeSetupStore, watchRuntimeSetup } from "../../lib/runtimeSetupStore";
import { AntigravityStatusBlock } from "./AntigravityStatus";
import { useAntigravityStatus } from "../../lib/antigravityStatus";
import { optionLabel, providerName } from "../../lib/newProfileText";
import { addressState, relayHost } from "../../lib/newProfileModel";

function StepTitle({ children }: { children: string }) {
  return <h3 className="mt-4 mb-1 text-xs font-semibold text-muted first:mt-1">{children}</h3>;
}

/** One runtime row of step 3: a checkbox, the runtime, what it is, and cutex's status / reason. */
function RuntimeChoice({ row, checked, onChange, isDefault, experimentalAllowed, geminiHost }: { geminiHost?: string; row: RuntimeCompatibility; checked: boolean; onChange(v: boolean): void; isDefault: boolean; experimentalAllowed: boolean }) {
  const { t } = useI18n();
  const unsupported = row.status === "unsupported";
  const reason = reasonKey(row.reason);
  const why = unsupported ? (reason ? t(reason) : t("variants.reason.unknown", { reason: row.reason ?? "—" })) : null;
  return (
    <div className={`flex min-h-9 items-center gap-2.5 border-b border-border/60 py-1.5 last:border-b-0 ${unsupported ? "opacity-60" : ""}`} data-variant-choice={row.runtime} data-variant-status={row.status}>
      <Checkbox checked={checked} disabled={unsupported} label={RUNTIME_LABEL[row.runtime]} onChange={onChange} />
      <span className="inline-flex w-24 shrink-0 items-center text-sm">{RUNTIME_LABEL[row.runtime]}{row.runtime === "codex" && <CodexInfoTip />}</span>
      <CreationRuntimeTag runtime={row.runtime} enabled={experimentalAllowed && !unsupported} />
      <span className="min-w-0 flex-1 truncate text-xs text-subtle">{why ?? t(`variants.runtime.${row.runtime}.what` as MessageKey)}</span>
      {isAcpRuntime(row.runtime) && ACP_RUNTIME_INFO[row.runtime].notRecommended && !unsupported && <Tag tone="attention" data-dsh-not-recommended="" data-runtime-not-recommended={row.runtime} title={t(ACP_RUNTIME_INFO[row.runtime].notRecommendedText)}>{t("variants.notRecommendedShort")}</Tag>}
      {checked && isDefault && <Tag tone="accent">{t("variants.default")}</Tag>}
      {geminiHost ? <GeminiStage hostId={geminiHost} /> : <Tag tone={row.status === "supported" ? "ok" : row.status === "componentNotInstalled" ? "attention" : "neutral"}>{t(statusKey(row.status))}</Tag>}
    </div>
  );
}

/** The short form's name when none is typed: the provider's id, then -2, -3 … — the first one not taken. */
function freeName(base: string, existing: readonly string[]): string {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`.toLowerCase())) return `${base}-${i}`;
}

export function NewProfileVariantsForm({ existing, onCreated, onCancel, initialPreset, initialKimiAccount, initialKind, simple = false }: {
  existing: string[]; onCreated(detail: ProfileDetail): void; onCancel(): void; initialPreset?: string;
  /**
   * The short form (开始使用, owner 2026-12-09): only what a first Profile needs — runtimes the host cannot run, a
   * single runtime's list, reasoning efforts and the colour are left out (all changeable later in the Profile); an empty
   * name takes the provider's.
   */
  simple?: boolean;
  /** 引导's Profile card pick (ChatGPT / Claude open on that provider and sign-in). */
  initialKind?: NewProfileStart;
  /** Kimi accounts → 用这个账户新建 Profile: the form opens on the Kimi provider with this account chosen. */
  initialKimiAccount?: string;
}) {
  const api = useTargetApi();
  const { t } = useI18n();
  const features = useTargetFeatures();
  const hostId = useTargetHostId();
  const presets = useProfilePresets();
  const cards = useMemo(() => providerCards(presets, features), [presets, features]);
  const initialChoice = () => initialKimiAccount ? { card: "kimi" as const, option: "kimiAccount", group: "", preset: "" } : initialPreset ? choiceForPreset(cards, initialPreset) : initialKind ? choiceForStart(cards, initialKind) : null;
  const [choice, setChoice] = useState<NewProfileChoice | null>(initialChoice);
  const resolved = choice ? resolveChoice(cards, choice) : null;
  const provider: NewProfileProvider = resolved?.option.auth === "kimiAccount" ? "kimi" : resolved?.option.auth === "antigravitySubscription" ? "antigravity" : resolved?.option.auth === "chatgpt" ? "chatgpt" : resolved?.option.runtime === "claude" ? "claude" : "apiKey";
  const [url, setUrl] = useState<string | null>(null);
  // The key lives only here until the create sends it; cleared right after (never in a draft / notice / error).
  const [apiKey, setApiKey] = useState("");
  const [envName, setEnvName] = useState<string | null>(null);
  const [claudeAccount, setClaudeAccount] = useState(DEFAULT_CLAUDE_ACCOUNT);
  const kimiProfiles = features.has(KIMI_RUNTIME_PROFILES_FEATURE);
  const kimiAccountsOn = kimiProfiles && features.has(KIMI_ACCOUNTS_FEATURE);
  const kimiAccounts = useKimiAccountList(kimiAccountsOn && provider === "kimi");
  const [kimiAccount, setKimiAccount] = useState(initialKimiAccount ?? "");
  const [picked, setPicked] = useState<VariantRuntime[] | null>(null);
  const [defaults, setDefaults] = useState<NewProfileDraft["defaults"]>({});
  const [variantBaseUrls, setVariantBaseUrls] = useState<NonNullable<NewProfileDraft["variantBaseUrls"]>>({});
  const [typed, setName] = useState("");
  const name = typed;
  const [color, setColor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Unsaved from the first change (a runtime ticked, a colour, a provider) until it is created (lib/settingsDrafts).
  const card = useSettingsCard();
  const touched = useRef(false);
  useEffect(() => {
    if (touched.current || choice) return;
    if (initialPreset) setChoice(choiceForPreset(cards, initialPreset));
    else if (initialKind === "antigravity") setChoice(choiceForStart(cards, initialKind));
  }, [cards, initialPreset, initialKind, choice]);
  const accounts = claudeAccountRowShown(features, "claude");
  const presetId = resolved?.option.auth === "dshEnv" ? (presets.find((preset) => preset.providerId === "deepseek")?.id ?? "deepseek") : resolved?.preset?.id ?? "";
  const chosen = presetId ? presetById(presetId, presets) : null;
  const addressSpec = resolved && addressSpecOf(resolved);
  const baseUrl = url ?? addressSpec?.official ?? "";
  const baseUrlInvalid = !!addressSpec && addressState(addressSpec, url).invalid;
  const dshComponent = useComponentState(hostId, DSH_RUNTIME_COMPONENT, { active: provider === "apiKey" });
  const claudeComponent = useComponentState(hostId, CLAUDE_RUNTIME_COMPONENT, { active: provider === "claude" });
  const kimiComponent = useComponentState(hostId, KIMI_RUNTIME_COMPONENT, { active: kimiProfiles && (provider === "apiKey" || provider === "kimi") });
  const antigravityProfiles = features.has(ANTIGRAVITY_PROFILES_FEATURE);
  const antigravityComponent = useComponentState(hostId, ANTIGRAVITY_RUNTIME_COMPONENT, { active: provider === "antigravity" });
  const setup = useRuntimeSetupStore((s) => s.byHost[hostId] ?? EMPTY_SETUP);
  const agyList = antigravityComponent.entry?.list;
  const gemini = provider === "antigravity" && features.has(RUNTIME_SETUP_FEATURE) && setup.setup !== null
    && publicGeminiSetup(agyList);
  useEffect(() => gemini ? watchRuntimeSetup(hostId, setupChoices(), { autoRefresh: "gemini" }) : undefined, [hostId, gemini]);
  const agySetup = gemini ? setup.setup?.components.find((c) => c.name === ANTIGRAVITY_RUNTIME_COMPONENT) : null;
  const blocked = gemini && setup.byChoice.google?.canCreateProfile === false;
  // The host's Google sign-in (read only; 刷新 runs the official check on the host). Its models fill the default-model select.
  const agy = useAntigravityStatus(provider === "antigravity");
  const rows = previewCompatibility({ provider, envName, baseUrl }, provider === "apiKey" ? chosen : null, {
    dshInstalled: features.has("dsh-runtime") && !componentBlocks(dshComponent.state),
    claudeInstalled: !componentBlocks(claudeComponent.state),
    kimiProfiles,
    relayRuntimes: features.has("profile-relay-runtimes"),
    kimiInstalled: features.has(ACP_RUNTIME_INFO.kimi.capability) && !componentBlocks(kimiComponent.state),
    antigravityProfiles,
    antigravityInstalled: agySetup ? !!(agySetup.selectedVersion || agySetup.installed) : features.has(ACP_RUNTIME_INFO.antigravity.capability) && !componentBlocks(antigravityComponent.state),
  });
  const offered = (r: VariantRuntime) => rows.some((x) => x.runtime === r && x.status !== "unsupported");
  const runtimes = (picked ?? initialRuntimes(rows)).filter(offered);
  const shownDefault = plannedDefault(runtimes);
  // The short form lists only runtimes that run here now (plus any ticked), and none when there is nothing to choose.
  const listed = simple ? rows.filter((x) => x.status === "supported" || runtimes.includes(x.runtime)) : rows;
  const runtimesShown = !simple || listed.length > 1;
  const dshOffered = offered("dsh");
  const dshAddressShown = features.has("profile-relay-runtimes") && provider === "apiKey" && runtimes.includes("dsh");
  const dshAddress = variantBaseUrls.dsh ?? "";
  const dshAddressInvalid = dshAddressShown && !!dshAddress.trim() && !validBaseUrl(dshAddress);
  const envProblem = envName !== null && envName.trim() !== "" && !credentialEnvName(envName);

  const toggle = (r: VariantRuntime, on: boolean) => {
    setPicked(on ? [...new Set([...runtimes, r])] : runtimes.filter((x) => x !== r));
    setError(null);
  };
  const setDefault = (r: VariantRuntime, patch: Partial<{ model: string; reasoningEffort: string }>) =>
    setDefaults((d) => ({ ...d, [r]: { model: "", reasoningEffort: "", ...d[r], ...patch } }));
  const choose = (next: NewProfileChoice | null) => {
    touched.current = true;
    card.changed();
    setChoice(next); setUrl(null); setApiKey("");
    setPicked(next?.option === "dshEnv" ? ["dsh"] : null);
    setEnvName(next?.option === "dshEnv" ? "DEEPSEEK_API_KEY" : null);
    setDefaults({}); setVariantBaseUrls({}); setError(null);
  };
  const useEnv = (on: boolean) => {
    setEnvName(on ? "" : null);
    // A host variable is a DSH-profile source: DSH alone (contract §3).
    if (on) setPicked(["dsh"]);
    setError(null);
  };

  const create = async () => {
    if (!resolved || baseUrlInvalid || dshAddressInvalid) return;
    const upTo = card.revision();
    const name = simple && !typed.trim() ? freeName(resolved.card.id === "more" && resolved.group ? resolved.group.key : resolved.card.id, existing) : typed;
    const accountPlan = needsClaudeAccount(resolved.option.auth) ? createPlanOf(resolved, { name, address: url, apiKey, model: "", color, claudeAccount }, existing) : null;
    if (accountPlan && "error" in accountPlan) return setError(t((accountPlan.error === "accountLabelInvalid" || accountPlan.error === "baseUrlMissing" ? `newProfile.error.${accountPlan.error}` : `agent-config.profiles.new.error.${accountPlan.error}`) as MessageKey));
    const spec = addressSpec;
    // P1's official aliases (DeepSeek /v1) restore the preset default on the wire too.
    const createBaseUrl = spec && addressState(spec, url).official ? (spec.official ?? baseUrl) : baseUrl;
    const base = createRequestOf({ name, kind: provider, preset: presetId, baseUrl: createBaseUrl, ...(accounts ? { claudeAccount } : {}) }, existing, presets);
    if ("error" in base) return setError(t(`agent-config.profiles.new.error.${base.error}` as MessageKey));
    const draft: NewProfileDraft = { provider, preset: presetId, baseUrl, apiKey, envName, claudeAccount, kimiAccount, runtimes, defaults, variantBaseUrls, name, color };
    const r = newProfilePlan(draft, base.request, rows, { dshBaseUrlRequired: features.has("profile-relay-runtimes") && !!spec && addressState(spec, url).relay });
    if ("error" in r) return setError(t(`variants.error.${r.error}` as MessageKey));
    const { plan } = r;
    setSaving(true);
    setError(null);
    // Sent once: the field empties now, whatever happens next.
    setApiKey("");
    let detail: ProfileDetail;
    let createdAccountLabel: string | null = null;
    try {
      if (accountPlan && "plan" in accountPlan && accountPlan.plan.account) {
        const account = await api.createClaudeAccount(accountPlan.plan.account);
        if (!account.ok) throw new Error(credentialFailureText(account.error, t) ?? account.error.message);
        plan.create.claudeAccount = account.account.id;
        createdAccountLabel = accountPlan.plan.account.label;
      }
      if (provider === "claude" && defaults.claude?.model.trim()) plan.create.model = defaults.claude.model.trim();
      detail = await api.createProfile(plan.create);
    } catch (e) {
      setSaving(false);
      const message = credentialFailureText(e, t) ?? (e instanceof Error ? e.message : String(e));
      return setError(createdAccountLabel ? t("newProfile.error.accountKept", { label: createdAccountLabel, message }) : message);
    }
    // Later steps: the profile exists; a failure is reported and the profile opens anyway.
    const partial = (step: string, why: string) => useApp.getState().notify(t("variants.error.partial", { name: detail.name, step, error: why }), "error");
    for (const v of plan.addVariants) {
      const step = t("variants.error.step.variant", { runtime: RUNTIME_LABEL[v.runtime] });
      const status = variantStatus(detail, v.runtime);
      if (status && status.status === "unsupported") {
        partial(step, t("variants.error.mismatch", { runtime: RUNTIME_LABEL[v.runtime], reason: reasonKey(status.reason) ? t(reasonKey(status.reason)!) : (status.reason ?? "—") }));
        continue;
      }
      try {
        const added = await api.addProfileVariant(detail.id, v);
        if (added.ok) detail = added.profile;
        else partial(step, added.error.message);
      } catch (e) {
        partial(step, e instanceof Error ? e.message : String(e));
      }
    }
    // A Kimi-kind Profile's default model / effort live on its primary variant (no Profile model fields).
    if (plan.primaryDefaults) {
      try {
        const r = await api.patchProfileVariant(detail.id, plan.primaryDefaults.variantId, plan.primaryDefaults.defaults);
        if (r.ok) detail = r.profile;
        else partial(t("variants.error.step.defaults"), r.error.message);
      } catch (e) {
        partial(t("variants.error.step.defaults"), e instanceof Error ? e.message : String(e));
      }
    }
    if (plan.defaultVariant && detail.runtimeVariants?.some((v) => v.id === plan.defaultVariant)) {
      try { detail = await api.patchProfile(detail.id, { defaultVariant: plan.defaultVariant }); }
      catch (e) { partial(t("variants.error.step.default"), e instanceof Error ? e.message : String(e)); }
    }
    if (plan.color) {
      try { detail = await api.patchProfile(detail.id, { color: plan.color }); }
      catch (e) { partial(t("variants.error.step.color"), e instanceof Error ? e.message : String(e)); }
    }
    setSaving(false);
    card.saved(upTo);
    onCreated(detail);
  };

  const effortOptions = [{ value: "", label: t("agent-config.profile.effortDefault") }, ...DSH_EFFORTS.map((value) => ({ value, label: t(`composer.effort.${value}`) }))];
  const kimiEffortOptions = [{ value: "", label: t("agent-config.profile.effortDefault") }, ...KIMI_EFFORTS.map((value) => ({ value, label: t(`composer.effort.${value}`) }))];
  // A Kimi account's provisioned catalog (after its first login); API-key Kimi variants take free text.
  const kimiChoices = provider === "kimi" ? runtimeModelChoices("kimi", kimiAccounts.list?.find((a) => a.id === kimiAccount) ?? null, defaults.kimi?.model) : null;
  // The first ticked runtime whose component this host still needs (its install entry below step 3).
  const needsInstall = (["dsh", "kimi", "antigravity", "claude"] as const).filter((r) => runtimes.includes(r) && rows.some((x) => x.runtime === r && x.status === "componentNotInstalled")).map((r) => (r === "dsh" ? DSH_RUNTIME_COMPONENT : r === "kimi" ? KIMI_RUNTIME_COMPONENT : r === "antigravity" ? ANTIGRAVITY_RUNTIME_COMPONENT : CLAUDE_RUNTIME_COMPONENT))[0] ?? null;
  // Gemini: the models the host's official CLI reported (none before sign-in → free text); efforts verified per model.
  const agyCatalog = agy.status ? { models: agy.status.models } : null;
  const agyChoices = provider === "antigravity" ? runtimeModelChoices("antigravity", agyCatalog, defaults.antigravity?.model) : null;
  const agyEfforts = modelEfforts("antigravity", agyCatalog, defaults.antigravity?.model);
  const agyEffortOptions = [{ value: "", label: t("agent-config.profile.effortDefault") }, ...agyEfforts.map((value) => ({ value, label: t(`composer.effort.${value}` as MessageKey) }))];
  return (
    <div ref={card.ref} className="contents"><FormFields><Section
      title={t("settings.profiles.new.title")}
      hint={t("variants.new.hint")}

    >
      <div data-new-profile-variants="">
        <StepTitle>{t("newProfile.step.provider")}</StepTitle>
        {!resolved ? <>
          <SettingsGroup navigation agents="none" source="host"><div><ProviderCards cards={cards} disabled={saving} onPick={(card) => choose(cardChoice(card, initialKind))} /></div></SettingsGroup>
          <div className="flex justify-end pt-3"><Button onClick={onCancel}>{t("dialog.cancel")}</Button></div>
        </> : <>
        <SettingsGroup navigation agents="none" source="host"><div><ProviderHeader card={resolved.card} disabled={saving} onChange={() => choose(null)} /></div></SettingsGroup>
        <AuthStep variants resolved={resolved} disabled={saving}
          onOption={(option) => choose(choiceFor(resolved.card, option))}
          onGroup={(key) => choose(choiceFor(resolved.card, resolved.option, key))}
          onPreset={(id) => choose({ ...choice!, preset: id })} />
        {needsClaudeAccount(resolved.option.auth) && <SettingRow agents="newAgents" source="host" label={t("newProfile.key.label")} hint={t("newProfile.claudeAccount.note", { label: name.trim() || "…" })}>
          <TextInput mono type="password" label={t("newProfile.key.label")} value={apiKey} disabled={saving} onChange={setApiKey} />
        </SettingRow>}
        {provider === "chatgpt" && <p className="py-2 text-xs text-subtle">{t("variants.credential.chatgpt")}</p>}
        {provider === "claude" && (
          <>
            <p className="py-2 text-xs text-subtle">{t("variants.credential.claudeNote")}</p>
            {accounts && !needsClaudeAccount(resolved.option.auth) && <NewClaudeAccountRow value={claudeAccount} disabled={saving} onChange={(v) => (card.changed(), setClaudeAccount(v), setError(null))} />}
          </>
        )}
        {provider === "kimi" && (
          <>
            <p className="py-2 text-xs text-subtle">{t("variants.credential.kimiNote")}</p>
            <KimiAccountSelect list={kimiAccounts.list} value={kimiAccount} disabled={saving} onChange={(v) => (card.changed(), setKimiAccount(v), setError(null))} onReload={() => void kimiAccounts.load()} />
          </>
        )}
        {provider === "antigravity" && (
          <>
            {gemini ? <SettingsGroup agents="newAgents" source="host"><div>
              <GeminiSetup key={hostId} hostId={hostId} showStage onSignedIn={agy.load} />
              {!blocked && geminiSetup(setup).showCreateHint && <p className="text-xs text-subtle">{t("antigravity.setup.create")}</p>}
            </div></SettingsGroup> : <>
              <p className="py-2 text-xs text-subtle">{t("antigravity.create.note")}</p>
              <AntigravityStatusBlock state={agy} />
            </>}
          </>
        )}
        {provider === "apiKey" && (
          <>
            {envName === null && (
              <SettingRow agents="next" source="host" label={t("variants.credential.key")} hint={t("variants.credential.keyHint")}>
                <TextInput mono type="password" width="w-80" label={t("variants.credential.key")} value={apiKey} placeholder="sk-…" disabled={saving} onChange={(v) => (setApiKey(v), setError(null))} />
              </SettingRow>
            )}
            {dshOffered && (
              <Details label={t("variants.credential.advanced")}>
                <SettingRow agents="next" source="host" label={t("variants.credential.useEnv")}>
                  <Toggle checked={envName !== null} label={t("variants.credential.useEnv")} onChange={useEnv} />
                </SettingRow>
                {envName !== null && (
                  <SettingRow agents="next" source="host" label={t("variants.credential.envName")} hint={envProblem ? <span className="text-danger">{t("variants.credential.envInvalid")}</span> : t("variants.credential.envHint")}>
                    <TextInput mono width="w-64" label={t("variants.credential.envName")} value={envName} placeholder="DEEPSEEK_API_KEY" onChange={(v) => (setEnvName(v), setError(null))} />
                  </SettingRow>
                )}
              </Details>
            )}
          </>
        )}

        <AddressRow resolved={resolved} value={url} disabled={saving} onChange={(value) => (value === null && card.changed(), setUrl(value), setPicked(null), setError(null))} />
        {runtimesShown && <>
        <StepTitle>{t(simple ? "variants.simple.runtimes" : "variants.step.runtimes")}</StepTitle>
        {/* The effect marker sits on the hint line: inside the bordered list it took a row of its own above the first runtime. */}
        <SettingsGroup agents="none" source="host">{({ attributes, marker }) => (
          <div {...attributes}>
            <p className="flex items-center gap-1 pb-1 text-xs text-subtle">{t("variants.runtimes.hint")}{marker}</p>
            <div className="rounded-md border border-border px-3" role="group" aria-label={t("variants.step.runtimes")}>
              {listed.map((row) => <RuntimeChoice key={row.runtime} row={row} geminiHost={gemini && row.runtime === "antigravity" ? hostId : undefined} experimentalAllowed={row.runtime === "dsh" ? features.has("dsh-runtime") : row.runtime === "antigravity" ? antigravityProfiles : kimiProfiles} checked={runtimes.includes(row.runtime)} isDefault={runtimes.length > 1 && shownDefault === row.runtime} onChange={(v) => toggle(row.runtime, v)} />)}
            </div>
          </div>
        )}</SettingsGroup>
        {runtimes.length > 1 && shownDefault && <p className="pt-1 text-xs text-subtle">{t("variants.defaultNote", { runtime: RUNTIME_LABEL[shownDefault] })}</p>}
        </>}
        {needsInstall && !gemini && (
          <>
            <p className="pt-1 text-xs text-warn-text">{t("variants.needsInstallHint", { component: t(`modules.component.${needsInstall}.name` as MessageKey) })}</p>
            <ComponentNotice name={needsInstall} hostId={hostId} className="py-2" />
          </>
        )}
        {!simple && <p className="pt-1 text-caption/[inherit] text-subtle">{t("variants.runtimes.previewNote")}</p>}
        {dshAddressShown && (
          <SettingRow agents="newAgents" source="host" label={`DSH · ${t("agent-config.profiles.new.baseUrl")}`}
            hint={dshAddressInvalid ? <ErrorNote>{t("variants.error.variantBaseUrlInvalid")}</ErrorNote> : t("variants.error.variantBaseUrlMissing")}>
            <TextInput mono width="w-80" label={`DSH · ${t("agent-config.profiles.new.baseUrl")}`} type={maskBaseUrlDraft(dshAddress) ? "password" : "text"}
              invalid={dshAddressInvalid} value={dshAddress} placeholder="https://api.deepseek.com/anthropic" disabled={saving}
              onChange={(value) => (setVariantBaseUrls({ dsh: value }), setError(null))} />
          </SettingRow>
        )}

        <StepTitle>{t(simple ? "variants.simple.defaults" : "variants.step.defaults")}</StepTitle>
        {provider === "claude" && <SettingRow agents="newAgents" source="host" label={t("newProfile.model.label", { runtime: "Claude" })} hint={t("newProfile.model.hint")}>
          <TextInput mono value={defaults.claude?.model ?? ""} onChange={(model) => setDefault("claude", { model })} />
        </SettingRow>}
        {provider === "apiKey" && runtimes.includes("codex") && (
          <SettingRow agents="newAgents" source="host" label={t("variants.defaults.model", { runtime: RUNTIME_LABEL.codex })} hint={t(chosen?.defaultModel ? "variants.defaults.hint" : "variants.defaults.hintNone")}>
            {/* No preset default: an empty model is not 「服务商默认」 — cutex refuses the agent (profile_model_unset). */}
            <TextInput mono width="w-64" value={defaults.codex?.model ?? ""} placeholder={chosen?.defaultModel ?? t("variants.defaults.modelPlaceholderNone")} onChange={(model) => setDefault("codex", { model })} />
          </SettingRow>
        )}
        {runtimes.includes("dsh") && (
          <>
            <SettingRow agents="newAgents" source="host" label={t("variants.defaults.model", { runtime: RUNTIME_LABEL.dsh })}>
              <Select value={defaults.dsh?.model || DSH_DEFAULT_MODEL} options={dshModelIds(null, defaults.dsh?.model).map((m) => ({ value: m, label: m }))} onChange={(model) => setDefault("dsh", { model })} />
            </SettingRow>
            {!simple && <SettingRow agents="newAgents" source="host" label={t("variants.defaults.effort", { runtime: RUNTIME_LABEL.dsh })}>
              <Select value={defaults.dsh?.reasoningEffort ?? ""} options={effortOptions} onChange={(reasoningEffort) => setDefault("dsh", { reasoningEffort })} />
            </SettingRow>}
          </>
        )}
        {runtimes.includes("kimi") && (
          <>
            <SettingRow agents="newAgents" source="host" label={t("variants.defaults.model", { runtime: RUNTIME_LABEL.kimi })} hint={provider === "kimi" ? t("variants.defaults.kimiAccountModelHint") : undefined}>
              {kimiChoices ? (
                <Select value={defaults.kimi?.model ?? ""} options={[{ value: "", label: t("variants.defaults.modelRuntimeDefault") }, ...kimiChoices.map((m) => ({ value: m, label: m }))]} onChange={(model) => setDefault("kimi", { model })} />
              ) : (
                <TextInput mono width="w-64" value={defaults.kimi?.model ?? ""} placeholder={provider === "apiKey" ? (chosen?.defaultModel ?? t("variants.defaults.modelKimiPlaceholder")) : t("variants.defaults.modelRuntimeDefault")} onChange={(model) => setDefault("kimi", { model })} />
              )}
            </SettingRow>
            {!simple && <SettingRow agents="newAgents" source="host" label={t("variants.defaults.effort", { runtime: RUNTIME_LABEL.kimi })}>
              <Select value={defaults.kimi?.reasoningEffort ?? ""} options={kimiEffortOptions} onChange={(reasoningEffort) => setDefault("kimi", { reasoningEffort })} />
            </SettingRow>}
          </>
        )}
        {runtimes.includes("antigravity") && (
          <>
            <SettingRow agents="newAgents" source="host" label={t("variants.defaults.model", { runtime: RUNTIME_LABEL.antigravity })} info={t("variants.defaults.antigravityModelHint")}>
              {agyChoices ? (
                <Select value={defaults.antigravity?.model ?? ""} options={[{ value: "", label: t("variants.defaults.modelGeminiDefault") }, ...agyChoices.map((m) => ({ value: m, label: agy.status?.models.find((r) => r.id === m)?.displayName || m }))]} onChange={(model) => setDefault("antigravity", { model, reasoningEffort: "" })} />
              ) : (
                <TextInput mono width="w-64" value={defaults.antigravity?.model ?? ""} placeholder={t("variants.defaults.modelAntigravityPlaceholder")} onChange={(model) => setDefault("antigravity", { model })} />
              )}
            </SettingRow>
            {!simple && <SettingRow agents="newAgents" source="host" label={t("variants.defaults.effort", { runtime: RUNTIME_LABEL.antigravity })} info={agyEfforts.length ? undefined : t("antigravity.effortUnknown")}>
              <Select value={defaults.antigravity?.reasoningEffort ?? ""} options={agyEffortOptions} disabled={!agyEfforts.length} onChange={(reasoningEffort) => setDefault("antigravity", { reasoningEffort })} />
            </SettingRow>}
          </>
        )}
        {!(provider === "apiKey" && runtimes.includes("codex")) && !runtimes.includes("dsh") && !runtimes.includes("kimi") && !runtimes.includes("antigravity") && <p className="py-2 text-xs text-subtle">{t("variants.defaults.hint")}</p>}

        {!simple && <StepTitle>{t("variants.step.name")}</StepTitle>}
        <NameStep name={name} onName={(value) => (setName(value), setError(null))} color={color} onColor={(c) => (card.changed(), setColor(c))} placeholder={simple ? freeName(resolved.card.id === "more" && resolved.group ? resolved.group.key : resolved.card.id, existing) : resolved.card.id} showColor={!simple} />
        {provider === "claude" && <ComponentNotice name={CLAUDE_RUNTIME_COMPONENT} hostId={hostId} className="py-2" />}
        {saving && <Notice tone="info">{t("variants.creating")}</Notice>}
        <p className="h-6 truncate pt-1 text-xs text-danger" title={error ?? undefined}>{error}</p>
        <p className="pt-2 text-xs text-subtle" data-new-profile-summary="">{[providerName(t, resolved), optionLabel(t, resolved.option), relayHost(resolved, url) ? t("newProfile.summary.via", { host: relayHost(resolved, url)! }) : null, runtimes.map((runtime) => RUNTIME_LABEL[runtime]).join(" · ")].filter(Boolean).join(" · ")}</p>
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button onClick={onCancel}>{t("dialog.cancel")}</Button>
          <Button primary reason={blocked ? t("antigravity.setup.blocked") : null} disabled={saving || envProblem || baseUrlInvalid || dshAddressInvalid} onClick={() => void create()}>{saving ? t("variants.creating") : t("newProfile.create")}</Button>
        </div>
        </>}
      </div>
    </Section></FormFields></div>
  );
}
