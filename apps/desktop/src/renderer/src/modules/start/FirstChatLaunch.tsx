import { useEffect, useRef, useState } from "react";
import type { ProfileItem } from "../../../../shared/ipc";
import { FirstAgentNotice } from "../../components/FirstAgentNotice";
import { Button, TextInput } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { canRetryRetained, firstAgentIssue, unresolvedFor, useRetainedCreate, useUnresolvedCreate, type FirstAgentIssue } from "../../lib/firstAgent";
import { useFirstChatSessions } from "../../lib/firstChatSession";
import { startModelOf, useProfileModels } from "../../lib/profileStartModel";
import { folderPickBlockedOn, pickDirectory } from "../../lib/remoteMode";
import { featuresOf, useApp } from "../../store";
import { accessDenied, availableName, launchFirstChat } from "./firstChatCreate";

interface Props {
  hostId: string;
  profile: ProfileItem;
  model: string;
  onBack: () => void;
}

export function FirstChatLaunch(props: Props) {
  return <Launch key={JSON.stringify([props.hostId, props.profile.id])} {...props} />;
}

function Launch({ hostId, profile, model, onBack }: Props) {
  const { t } = useI18n();
  const pending = useUnresolvedCreate(unresolvedFor(hostId, ""));
  const supported = useApp(s => featuresOf(s, hostId).has("human-create-agent"));
  const retained = useRetainedCreate(rows => Object.values(rows).find(row => row.host === hostId && row.chat?.profile === profile.name));
  // A pending Help request can also be dismissed here. Never let clearing its
  // guard immediately launch a different request under the selected account.
  const dismissed = useRetainedCreate(rows => Object.values(rows).some(row => row.host === hostId && !row.newAgent));
  const manual = !!retained;
  const unsafeRetry = retained && (!supported || !canRetryRetained(retained));
  const scratch = useApp(s => featuresOf(s, hostId).has("human-agent-scratch-cwd"));
  const [failure, setFailure] = useState<FirstAgentIssue>();
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [typed, setTyped] = useState("");
  const ids = useRef(new Map<string, string>());
  const started = useRef(!!pending);
  const lastChoice = useRef("");
  const retriedModel = useRef(false);
  const preferred = retained?.chat?.model || model.trim() || startModelOf(profile);
  const unset = failure?.d.code === "profile_model_unset" && !failure.saved && !failure.unknown;
  const candidates = (failure?.d as { candidateModels?: unknown } | undefined)?.candidateModels;
  const suggestions = Array.isArray(candidates) ? candidates.filter((item): item is string => typeof item === "string" && !!item.trim()) : [];
  const needModel = !preferred || unset;
  const catalog = useProfileModels(hostId, profile, supported && !pending && needModel && !suggestions?.length);
  const options = suggestions?.length ? suggestions : catalog;
  const selected = needModel ? (options?.length === 1 ? options[0] : null) : preferred;
  const confirmed = useFirstChatSessions(s => s[hostId]);
  const needFolder = !scratch || !!failure && (accessDenied(failure) || failure.d.code === "cwd_not_found");

  async function launch(chosen: string) {
    if (!supported || busy) return;
    started.current = true;
    lastChoice.current = chosen.trim();
    setBusy(true);
    setFailure(undefined);
    try {
      await launchFirstChat({ hostId, profile, model: chosen.trim(), folder: retained?.chat?.folder ?? folder.trim(), base: t("firstChat.assistant"), name }, ids.current);
    } catch (e) {
      setFailure(firstAgentIssue(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    // Once S5 has taken over, only its original request can finish this launch.
    if (!supported || dismissed || pending || confirmed || needFolder || !selected || busy) return;
    if (started.current) {
      if (!unset || retriedModel.current || selected === lastChoice.current) return;
      retriedModel.current = true;
    }
    void launch(selected);
  }, [supported, dismissed, pending, confirmed, needFolder, selected, busy, unset]);

  const issue = pending ?? failure;
  const rename = supported && !pending && !!issue?.name;
  const showName = (suggestion?: string) => {
    const base = t("firstChat.assistant");
    const choice = { hostId, profile, model: lastChoice.current, folder, base };
    setName(suggestion || availableName(choice, name || availableName(choice)));
  };
  return <div className="mx-auto flex w-full max-w-md flex-col gap-3 p-4 text-sm" data-first-chat-launch="">
    {!supported && <p role="alert">{t("firstChat.upgrade")}</p>}
    {busy && !issue && <p role="status">{t("firstChat.opening")}</p>}
    {issue && (issue.d.code === "first_chat_changed" ? <p role="alert">{t("firstAgent.noReplay")}</p>
      : issue.d.code === "first_chat_permissions"
      ? <p role="alert">{t("firstChat.permissionsMissing")}</p>
      : <FirstAgentNotice host={hostId} issue={issue} busy={busy || pending?.busy} resume={supported ? pending?.resume : undefined}
          useName={rename ? showName : undefined} rename={rename ? () => showName() : undefined}
          abandon={pending?.abandon && (() => { setFailure(undefined); pending.abandon?.(); })}
          retry={supported && !pending && !needFolder && !unset && selected ? () => void launch(selected) : undefined} />)}
    {!busy && rename && <div className="flex flex-col gap-1">
      {t("firstAgent.rename")}
      <TextInput value={name} onChange={setName} width="w-full" label={t("firstAgent.rename")} />
      <Button primary disabled={!name.trim() || name.trim().toLowerCase() === profile.name.toLowerCase()}
        onClick={() => void launch(lastChoice.current)}>{t("firstAgent.retry")}</Button>
    </div>}
    {manual && !pending && !busy && !confirmed && <>
      {!issue && <p role="status">{t(unsafeRetry ? "firstAgent.noReplay" : "firstAgent.abandoned")}</p>}
      {!issue && !unsafeRetry && retained.chat && <Button primary onClick={() => void launch(retained.chat!.model)}>
        {t("firstAgent.recover")}
      </Button>}
      {supported && <Button onClick={() => useApp.getState().openPage("agent-config.newAgent", { host: hostId, profile: profile.id })}>
        {t("firstAgent.manual")}
      </Button>}
    </>}
    {supported && !manual && !busy && !pending && !confirmed && !rename && <>
      {needFolder && <>
        <label className="flex flex-col gap-1">
          {t("start.message.folder.required")}
          <TextInput value={folder} onChange={setFolder} width="w-full" label={t("start.message.folder")} />
        </label>
        {!folderPickBlockedOn(hostId) && <Button onClick={async () => {
          const dir = await pickDirectory(folder, hostId);
          if (dir) setFolder(dir);
        }}>{t("firstChat.changeFolder")}</Button>}
      </>}
      {needModel && (options === null ? <p role="status">{t("start.message.model.loading")}</p> :
        options?.length ? <>
          <p className="break-words font-medium">{t("start.message.model.needed", { name: profile.name })}</p>
          <p className="text-sm text-muted">{t(needFolder ? "firstChat.chooseAndOpen" : "firstChat.chooseAndOpenScratch")}</p>
          <div className="flex flex-wrap gap-2">
            {options.map(option => <Button key={option} disabled={needFolder && !folder.trim()}
              onClick={() => void launch(option)}>{option}</Button>)}
          </div>
        </> : <label className="flex flex-col gap-1">
          {t("start.message.model.typeHint")}
          <TextInput value={typed} onChange={setTyped} width="w-full" label={t("start.message.model")} />
        </label>)}
      {(((needFolder || (dismissed && !issue)) && !needModel) || (needModel && options?.length === 0)) &&
        <Button primary disabled={(needFolder && !folder.trim()) || !(selected || typed.trim())}
          onClick={() => void launch(selected || typed)}>{t("firstChat.open")}</Button>}
    </>}
    {confirmed && !busy && <Button primary onClick={() => void useApp.getState().openAgent(confirmed.id, hostId)}>{t("firstChat.open")}</Button>}
    {!busy && !pending?.busy && <Button onClick={onBack}>{t("firstChat.back")}</Button>}
  </div>;
}
