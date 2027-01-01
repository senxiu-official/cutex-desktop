import { useEffect, useLayoutEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { CHECK_KEY, LOGIN_HINTS, type DomesticPreset, type LoginHints } from "../../../../shared/firstChat";
import type { ProfileItem, ProfilePreset } from "../../../../shared/ipc";
import { deviceScopeOf } from "../../../../shared/users";
import { api, apiFor } from "../../bridge";
import { btn } from "../../components/Button";
import { ProviderIcon } from "../../components/ProviderIcon";
import { useI18n, type MessageKey } from "../../i18n";
import { useFirstChatActive } from "../../lib/firstChatActive";
import { INSTALL_GUIDE_URL } from "../../lib/firstRun";
import { useHostAccess } from "../../lib/hostAccess";
import { hasNoHost } from "../../lib/hosts";
import { orderProfiles } from "../../lib/profileCards";
import { FALLBACK_PRESETS, presetsOf } from "../../lib/profilePresets";
import { rememberProfileList } from "../../lib/profileSnapshot";
import { featuresOf, useApp } from "../../store";
import { DesktopInstallPanel } from "../DesktopInstallPanel";
import { FirstChatLaunch } from "./FirstChatLaunch";
import { FirstChatKey } from "./FirstChatKey";
import { FirstChatLogin } from "./FirstChatLogin";
import { cards, domesticHint, domesticIcons, offeredDomestic, usable, type Card } from "./firstChatModel";
import { hostStage, startModelOf } from "./model";
import { noteFreshStart } from "./state";

const cardMessages = {
  chatgpt: { title: "firstChat.chatgpt", hint: "firstChat.chatgptHint" },
  claude: { title: "firstChat.claude", hint: "firstChat.claudeHint" },
  api: { title: "firstChat.api", hint: "firstChat.apiHint" },
  // Its hint names the providers this host offers.
  domestic: { title: "firstChat.domestic", hint: null },
} satisfies Record<Card, { title: MessageKey; hint: MessageKey | null }>;

type Accounts = { profiles: ProfileItem[]; presets: ProfilePreset[]; hints: LoginHints | null };

export function FirstChat() {
  const { t } = useI18n();
  const hosts = useApp(s => s.hosts);
  const id = hosts?.active ?? "local";
  const epoch = hosts?.hosts.find(h => h.id === id)?.conn?.epoch;
  const access = useHostAccess(id);
  const stage = hostStage(useApp(s => s.daemon), hasNoHost(hosts));
  const missing = stage === "notInstalled" || stage === "noHost";
  const ready = stage === "connected";
  const owner = access.isOwner && (deviceScopeOf(access) ?? "full") === "full";
  return <div className="flex min-h-0 flex-1 flex-col overflow-auto px-5 py-8 text-foreground" data-first-chat="">
    <div className="mx-auto my-auto w-full max-w-[560px]">
      {ready && owner ? <Chooser key={JSON.stringify([id, epoch])} hostId={id} /> : <div className="space-y-4 text-center">
        <p role="status">{t(ready ? "firstChat.owner" : missing ? "firstChat.missing" : stage === "unauthorized" ?
          "firstChat.refused" : stage === "connecting" ? "firstChat.setup" : "firstChat.offline")}</p>
        {stage !== "connecting" && <div className="flex flex-wrap justify-center gap-2">
          {!ready && <button className={btn({variant:"primary"})} onClick={() => void api.reconnectHost(id).catch(() => {})}>{t("firstChat.retry")}</button>}
          <button className={btn()} onClick={() => missing ? void api.openExternal(INSTALL_GUIDE_URL) : useApp.getState().openSettings("hosts")}>{t("firstChat.details")}</button>
        </div>}
      </div>}
    </div>
  </div>;
}

function Mark({ card, domestic }: { card: Card; domestic: DomesticPreset[] }) {
  return <span aria-hidden className="inline-flex items-center gap-1">
    {card === "api" ? <Icon name="credential" size="xl" className="text-accent" /> :
      card === "domestic" ? domestic.map(id =>
        <ProviderIcon key={id} name={domesticIcons[id]} provider={domesticIcons[id]} size={20} />) :
        <ProviderIcon provider={card === "chatgpt" ? "codex" : "claude"} name={card} size={24} />}
  </span>;
}

function Chooser({ hostId }: { hostId: string }) {
  const { t, locale } = useI18n();
  const host = apiFor(hostId);
  const features = useApp(s => featuresOf(s, hostId));
  const hintsSupported = features.has(LOGIN_HINTS);
  const [accounts, setAccounts] = useState<Accounts | "error" | null>(null);
  const [revision, reload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [card, select] = useState<Card | null>(null);
  const [launch, start] = useState<{profile: ProfileItem; model: string} | null>(null);
  useEffect(() => {
    let current = true;
    noteFreshStart();
    void Promise.all([host.listProfiles(), host.profilePresets().catch(() => null),
      hintsSupported ? host.profileLoginHints().catch(() => null) : null]).then(([list, presets, hints]) => {
      if (!current) return;
      rememberProfileList(list, hostId);
      setAccounts(list ? { profiles: orderProfiles(list), presets: presetsOf(presets) ?? [...FALLBACK_PRESETS], hints } : "error");
    }).catch(() => { if (current) setAccounts("error"); });
    return () => { current = false; };
  }, [host, hostId, hintsSupported, revision]);
  useLayoutEffect(() => {
    if (!launch) return;
    useFirstChatActive.setState({ host: hostId });
    return () => useFirstChatActive.setState({ host: null });
  }, [hostId, launch]);

  function back() {
    setSaving(false);
    start(null);
    select(null);
    setAccounts(null);
    reload(n => n + 1);
  }
  function done(profile: ProfileItem, model = "") {
    start({ profile, model: startModelOf(profile) || model });
  }

  if (launch) return <FirstChatLaunch {...launch} hostId={hostId} onBack={back} />;
  if (!accounts) return <p role="status" className="flex items-center justify-center gap-2 text-muted"><Icon name="loading" size="md" className="animate-spin"/>{t("firstChat.setup")}</p>;
  if (accounts === "error") return <div className="space-y-4 text-center">
    <p role="alert">{t("firstChat.loadFailed")}</p><button className={btn()} onClick={back}>{t("firstChat.retry")}</button>
  </div>;
  const { profiles, hints } = accounts;
  const domestic = offeredDomestic(accounts.presets);
  const saved = profiles.find(usable);
  const found = hints?.codexAuthPresent ? "chatgpt" : hints?.claudeCredentialsPresent ? "claude" : null;
  const props = { ...accounts, host, features, done, back };
  if (card) return <div className="mx-auto max-w-[430px] space-y-4">
    <button className={btn({ variant: "ghost" })} disabled={saving} onClick={back}><Icon name="back" size="md" />{t("firstChat.changeMethod")}</button>
    <section className="space-y-5 rounded-2xl border border-border bg-surface p-5">
      <h2 className="flex items-center gap-3 text-lg font-semibold"><Mark card={card} domestic={domestic} />{t(cardMessages[card].title)}</h2>
      {!features.has("profile-create") ? <p role="alert">{t("firstChat.upgrade")}</p> :
        card === "api" || card === "domestic" ? <FirstChatKey {...props} domestic={card === "domestic"} canCheck={features.has(CHECK_KEY)} saving={setSaving} />
          : <FirstChatLogin {...props} card={card}/>}
    </section>
  </div>;
  return <div className="space-y-5">
    {(saved || found) && <div className="flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/5 px-4 py-3">
      <Icon name="ok" size="md" className="shrink-0 text-accent"/>
      <span className="min-w-0 flex-1 break-words">{saved ? t("firstChat.saved", {name: saved.name}) :
        t("firstChat.found", {provider: found === "chatgpt" ? "ChatGPT" : "Claude"})}</span>
      <button className={btn({variant:"primary"})} onClick={() => saved ? done(saved) : select(found)}>{t("firstChat.continue")}<Icon name="go" /></button>
    </div>}
    <h1 className="text-center text-2xl font-semibold tracking-tight">{t("firstChat.title")}</h1>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,212px),1fr))] gap-3">
      {cards.filter(key => key !== "domestic" || domestic.length).map(key => <button key={key} onClick={() => select(key)} data-first-card={key}
        className="group flex min-h-[130px] flex-col last:odd:col-span-full rounded-2xl border border-border bg-surface p-4 text-left transition-colors hover:border-accent hover:bg-accent/5 focus-visible:outline-accent">
        <span className="mb-3 flex h-7 w-full items-center justify-between"><Mark card={key} domestic={domestic}/><Icon name="go" size="md" className="text-subtle group-hover:text-accent"/></span>
        <span className="text-base font-semibold">{t(cardMessages[key].title)}</span>
        <span className="mt-1 text-sm text-muted">{cardMessages[key].hint ? t(cardMessages[key].hint) :
          domesticHint(domestic, locale, t)}</span>
      </button>)}
    </div>
    <DesktopInstallPanel firstChat />
  </div>;
}
