// The new Director's rows in 新建项目 (modules/projects/newDirector): account, model, name — on the same page as the
// project (owner 2026-12-09), so creating a team never leaves the form. The first task (NewDirectorTask) comes after the
// members (NewMemberRows).
import { useEffect } from "react";
import { useI18n } from "../../i18n";
import { Button, Select, SettingRow, TextArea, TextInput } from "../../components/settings/Form";
import { startModelOf, useProfileModels } from "../../lib/profileStartModel";
import { useModelName } from "../../lib/modelDisplay";
import { services } from "../app";
import { pickedAccount, type DirectorAccounts, type NewDirectorDraft } from "./newDirector";

/** `locked`: the Director already exists (an earlier attempt made it): its account, model and name no longer apply. */
export function NewDirectorFields({ hostId, accounts, draft, onChange, suggestedName, locked = false }: { hostId: string; accounts: DirectorAccounts | null; draft: NewDirectorDraft; onChange(next: NewDirectorDraft): void; suggestedName: string; locked?: boolean }) {
  const { t } = useI18n();
  const modelName = useModelName();
  const account = pickedAccount(accounts, draft.account);
  const own = account ? startModelOf(account) : null;
  const models = useProfileModels(hostId, account, !!account);
  // An account without a model of its own: the first listed one is picked (the owner can change it).
  useEffect(() => {
    if (!locked && account && !own && !draft.model && models?.length) onChange({ ...draft, model: models[0]! });
  }, [locked, account, own, models, draft, onChange]);
  if (!accounts) return <p className="py-1 pl-1 text-meta text-muted" data-new-director="loading">{t("projects.newDirector.loading")}</p>;
  if (!accounts.ready.length) {
    return (
      <div className="flex flex-wrap items-center gap-2 py-1 pl-1 text-meta text-muted" data-new-director="no-account">
        <span>{t("projects.newDirector.noAccount")}</span>
        <Button onClick={() => services.ui.openSettings("profiles")}>{t("projects.newDirector.openAccounts")}</Button>
      </div>
    );
  }
  const accountOptions = [
    ...accounts.ready.map((p) => ({ value: p.name, label: p.name })),
    ...accounts.blocked.map(({ profile, why }) => ({ value: profile.name, label: `${profile.name} · ${t(why === "login" ? "projects.newDirector.needsLogin" : why === "key" ? "projects.newDirector.needsKey" : why === "runtime" ? "projects.newDirector.runtimeMissing" : "projects.newDirector.claudeUnsupported")}`, disabled: true })),
  ];
  const listed = models ?? [];
  const modelOptions = [
    ...(own ? [{ value: "", label: t("projects.newDirector.accountModel", { model: modelName(own) || own }) }] : []),
    ...listed.filter((id) => id !== own).map((id) => ({ value: id, label: modelName(id) || id })),
  ];
  return (
    <div data-new-director="" className="contents">
      <SettingRow agents="none" source="host" label={t("projects.newDirector.account")} info={t("projects.newDirector.accountInfo")}>
        <Select value={account?.name ?? ""} options={accountOptions} onChange={(v) => onChange({ ...draft, account: v, model: "" })} label={t("projects.newDirector.account")} disabled={locked} />
      </SettingRow>
      <SettingRow agents="none" source="host" label={t("projects.newDirector.model")} hint={models === null ? t("projects.newDirector.modelsLoading") : undefined}>
        {models !== null && !modelOptions.length
          ? <TextInput value={draft.model} onChange={(v) => onChange({ ...draft, model: v })} placeholder={t("projects.newDirector.modelPlaceholder")} label={t("projects.newDirector.model")} disabled={locked} />
          : <Select value={draft.model} options={modelOptions.length ? modelOptions : [{ value: "", label: "—" }]} onChange={(v) => onChange({ ...draft, model: v })} label={t("projects.newDirector.model")} disabled={locked} />}
      </SettingRow>
      <SettingRow agents="none" source="host" label={t("projects.newDirector.name")} info={t("projects.newDirector.nameInfo")}>
        <TextInput value={draft.name} onChange={(v) => onChange({ ...draft, name: v })} placeholder={suggestedName} label={t("projects.newDirector.name")} disabled={locked} />
      </SettingRow>
    </div>
  );
}

/** 第一项任务: the new Director's first message, after the members (NewMemberRows) so it can hand work to them. */
export function NewDirectorTask({ draft, onChange, disabled }: { disabled: boolean; draft: NewDirectorDraft; onChange(next: NewDirectorDraft): void }) {
  const { t } = useI18n();
  return (
    <SettingRow agents="none" source="host" label={t("projects.newDirector.task")} hint={t("projects.newDirector.taskHint")}>
      <div className="w-full max-w-xl" data-new-director-task="">
        <TextArea disabled={disabled} value={draft.task} onChange={(v) => onChange({ ...draft, task: v })} width="w-full" rows={3} placeholder={t("projects.newDirector.taskPlaceholder")} label={t("projects.newDirector.task")} />
      </div>
    </SettingRow>
  );
}
