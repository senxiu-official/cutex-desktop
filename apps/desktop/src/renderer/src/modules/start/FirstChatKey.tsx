import { useLayoutEffect, useRef, useState } from "react";
import { type DomesticPreset, type KeyCheck, type KeyFailure, type LoginHints } from "../../../../shared/firstChat";
import type { DaemonApi, ProfileItem, ProfilePreset } from "../../../../shared/ipc";
import { btn } from "../../components/Button";
import { useApp } from "../../store";
import { ProviderIcon } from "../../components/ProviderIcon";
import { useI18n, type MessageKey } from "../../i18n";
import { checked, destination, domesticIcons, domesticName, freeName, offeredDomestic, providers } from "./firstChatModel";

const failureMessages = {
  key_invalid: "firstChat.failure.key_invalid",
  permission_denied: "firstChat.failure.permission_denied",
  insufficient_balance: "firstChat.failure.insufficient_balance",
  quota_exceeded: "firstChat.failure.quota_exceeded",
  region_blocked: "firstChat.failure.region_blocked",
  rate_limited: "firstChat.failure.rate_limited",
  provider_busy: "firstChat.failure.provider_busy",
  network_unreachable: "firstChat.failure.network_unreachable",
  timeout: "firstChat.failure.timeout",
  gateway_not_responses_compatible: "firstChat.failure.gateway_not_responses_compatible",
  unknown: "firstChat.failure.unknown",
} satisfies Record<KeyFailure, MessageKey>;

type Props = {
  domestic: boolean; host: DaemonApi; profiles: ProfileItem[]; presets: ProfilePreset[];
  hints: LoginHints | null; canCheck: boolean; features: ReadonlySet<string>;
  saving: (busy: boolean) => void; done: (profile: ProfileItem, model?: string) => void; back: () => void;
};
const field = "mt-1.5 block w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground focus:border-accent";

export function FirstChatKey(props: Props) {
  const { t } = useI18n();
  const [choice, select] = useState<DomesticPreset>();
  const [locked, lock] = useState(false);
  return <>
    {props.domestic && <div className="grid grid-cols-2 gap-2">
      {offeredDomestic(props.presets).map(id => <button key={id} aria-pressed={choice === id} disabled={locked}
        className="flex items-center gap-2 rounded-lg border border-border p-2 hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent/5"
        onClick={() => select(id)}>
        <span aria-hidden><ProviderIcon provider={domesticIcons[id]} name={providers[id]} size={20} /></span>
        {domesticName(id, t)}
      </button>)}
    </div>}
    {(!props.domestic || choice) && <KeyEntry key={choice ?? "api"} {...props} choice={choice} lock={lock}/>}
  </>;
}

function KeyEntry({ host, profiles, hints, features, presets, canCheck, choice, lock, done, back, saving }: Props & {
  choice?: DomesticPreset; lock: (value: boolean) => void;
}) {
  const { t } = useI18n();
  const key = useRef<HTMLInputElement>(null);
  const [filled, fill] = useState(false);
  const [anthropic, detect] = useState(false);
  const [address, setAddress] = useState("");
  const [model, setModel] = useState("");
  const [automatic, auto] = useState(false);
  const [legacy, unsupported] = useState(!canCheck);
  const [busy, setBusy] = useState<"checking" | "saving" | null>(null);
  const [result, show] = useState<KeyCheck | "error" | null>(null);
  const [saveFailed, failed] = useState(false);
  const [partial, saved] = useState<string>();
  const active = useRef(true);
  const running = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    const input = key.current;
    return () => { active.current = false; if (input) input.value = ""; };
  }, []);
  const target = destination(choice, address, anthropic, presets);
  const { preset, url } = target;
  const ok = result && result !== "error" && checked(result, preset);
  const amount = result && result !== "error" ? result.balance : null;
  const provider = providers[preset];
  const gatewayResult = result === "error" ? null : result;
  const gatewayUpgrade = legacy || gatewayResult?.gatewayUpgradeRequired;
  const restricted = preset === "custom" && (!url || gatewayUpgrade || gatewayResult?.gatewayRestricted);
  const enabled = url && !restricted && (preset !== "anthropic" || features.has("claude-accounts"));
  const env = hints?.openaiApiKeyPresent ? "OpenAI" : hints?.anthropicApiKeyPresent ? "Anthropic" : null;

  function reset() {
    if (key.current) key.current.value = "";
    fill(false);
    detect(false);
    show(null);
    auto(false);
  }

  async function submit(save: boolean) {
    const input = key.current;
    const apiKey = input?.value.trim() ?? "";
    if (running.current || !active.current || !enabled || !url || (!apiKey && !partial)) return;
    if (!partial && destination(choice, address, apiKey.startsWith("sk-ant-"), presets).url !== url) return;
    if (save && !partial && ((!legacy && !ok) || (preset === "custom" && !model.trim()))) return;
    running.current = true;
    lock(true);
    if (save) saving(true);
    setBusy(save ? "saving" : "checking");
    try {
      if (!save) {
        show(null);
        const reply = await host.checkProfileKey({ preset, apiKey, confirmSend: true, ...(preset === "custom" ? {baseUrl:url} : {}) });
        if (!active.current) return;
        if (reply === null) unsupported(true);
        else show(reply);
        return;
      }
      const name = freeName(provider, profiles.map(p => p.name));
      const chosen = preset === "custom" ? model.trim() : target.model;
      let account = partial;
      if (preset === "anthropic" && !account) {
        const accounts = await host.claudeAccounts();
        if (!active.current) return;
        const label = freeName(name, accounts?.accounts.map(a => a.label ?? "") ?? []);
        const response = await host.createClaudeAccount({ label, kind: "api", keyEnv: "ANTHROPIC_API_KEY", apiKey });
        if (!active.current) return;
        if (!response.ok) throw new Error("account unavailable");
        account = response.account.id;
        saved(account);
        if (input) input.value = "";
      }
      if (account) {
        // A lost create reply must not bind another profile to the saved credential.
        if (partial) {
          const list = await host.listProfiles();
          if (!active.current) return;
          if (!list) throw new Error("account unavailable");
          const existing = list.profiles.find(p => p.claudeAccount === partial);
          if (existing) return done(existing);
        }
        const profile = await host.createProfile({kind:"claude", name, claudeAccount:account});
        if (active.current) done(profile);
      } else {
        const profile = await host.createProfile({kind:"apiKey", name, apiKey,
          ...(preset === "custom" ? {baseUrl:url} : {preset}), ...(chosen ? {model:chosen} : {})});
        if (active.current) done(profile, chosen);
      }
    } catch {
      if (active.current) {
        if (save) { if (input) input.value = ""; failed(true); }
        else show("error");
      }
    } finally {
      if (active.current) { running.current = false; setBusy(null); lock(false); if (save) saving(false); }
    }
  }

  if (saveFailed) return <div className="space-y-3">
    <p role="alert">{t(partial ? "firstChat.partial" : "firstChat.saveFailed")}</p>
    <button className={btn({variant:"primary"})} disabled={!!busy} onClick={() => partial ? void submit(true) : back()}>
      {t(partial ? "firstChat.finish" : "firstChat.refresh")}
    </button>
  </div>;
  return <div className="space-y-3 text-sm" onKeyDown={event => event.stopPropagation()}>
    {!choice && <>
      {env && <p className="text-muted">{t("firstChat.env",{provider:env})}</p>}
      <label className="block">{t("firstChat.address")}
        <input className={field} value={address} spellCheck={false} autoComplete="off" placeholder="https://…/v1" disabled={!!busy}
          onChange={event => { reset(); setAddress(event.target.value); }}/>
      </label>
    </>}
    {restricted ? <div className="space-y-2">
      <p role="alert">{t(!url ? "firstChat.badURL" : gatewayUpgrade ? "firstChat.gatewayUpgrade" : "firstChat.gatewayRestricted")}</p>
      <button type="button" className={btn()} onClick={() => {
        reset();
        useApp.getState().openSettings("profiles", { create: true, createKind: "custom" });
      }}>{t("firstChat.gatewaySettings")}</button>
    </div> : !enabled ? <p role="alert">{t("firstChat.upgrade")}</p> :
      legacy ? <p>{t("firstChat.legacy")}</p> : <>
        <p className="break-all text-muted">{t("firstChat.target",{address:url!})}</p>
        {!filled && <label className="flex items-center gap-2"><input type="checkbox" checked={automatic}
          onChange={event => auto(event.target.checked)}/>{t("firstChat.auto")}</label>}
      </>}
    <label className="block">{t("firstChat.paste")} · {preset === "custom" ? t("firstChat.custom") : provider}
      <input className={field} type="password" ref={key} autoComplete="off" spellCheck={false} readOnly={!!busy || !!ok}
        onChange={event => {
          show(null);
          const value = event.target.value.trim();
          const ant = value.startsWith("sk-ant-");
          detect(ant);
          fill(!!value);
          const pasted = (event.nativeEvent as InputEvent).inputType === "insertFromPaste";
          if (automatic && pasted && destination(choice, address, ant, presets).url === url) void submit(false);
          auto(false);
        }} onKeyDown={event => { if (event.key === "Enter" && !legacy && !ok && !event.nativeEvent.isComposing) void submit(false); }}/>
    </label>
    {!restricted && result && <div role="status" className="space-y-1">
      {ok ? <p className="text-ok">{t("firstChat.valid")}</p> :
        <p role="alert">{t(failureMessages[result === "error" ? "unknown" : result.failureKind ?? "unknown"])}</p>}
      {amount?.status === "available" ? <p>{t("firstChat.balance",{amount:amount.amount ?? "", currency:amount.currency ?? ""})}</p> :
        ok && <p className="text-muted">{t("firstChat.noBalance")}</p>}
    </div>}
    {preset === "custom" && ok && <label className="block">{t("firstChat.model")}
      <input className={field} disabled={!!busy} value={model} onChange={event => setModel(event.target.value)}/>
    </label>}
    <div className="flex flex-wrap gap-2">
      <button className={btn({variant:"primary"})} disabled={!filled || !enabled || !!busy || (!!(ok || legacy) && preset === "custom" && !model.trim())}
        onClick={() => void submit(!!ok || legacy)}>
        {t(busy === "saving" ? "firstChat.saving" : busy ? "firstChat.checking" : legacy ? "firstChat.legacySave" : ok ? "firstChat.save" : "firstChat.checkKey")}
      </button>
      {ok && <button className={btn()} disabled={!!busy} onClick={reset}>{t("firstChat.reset")}</button>}
    </div>
  </div>;
}
