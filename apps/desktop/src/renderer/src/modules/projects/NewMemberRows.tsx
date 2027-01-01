// 新建项目 › 成员 (modules/projects/newMembers): optional rows under the Director — a new member (name, account, model)
// or an agent in no project — made with the project, before the Director's first task. A row that already exists on
// the host (an earlier attempt made it) locks.
import { useEffect } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import { Button, Select, SettingRow, TextInput } from "../../components/settings/Form";
import { startModelOf, useProfileModels } from "../../lib/profileStartModel";
import { useModelName } from "../../lib/modelDisplay";
import { pickedAccount, type DirectorAccounts } from "./newDirector";
import { rowMade, type MemberDraft, type MembersMade } from "./newMembers";

type NewRow = Extract<MemberDraft, { kind: "new" }>;
/** One grid per row (number, name, account, model, ×), so the columns line up and fit a Shelf's width. */
const ROW = "grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_1.75rem] items-center gap-1.5";

function NewMemberRow({ hostId, n, row, accounts, suggested, locked, onChange, onRemove }: { hostId: string; n: number; row: NewRow; accounts: DirectorAccounts | null; suggested: string; locked: boolean; onChange(next: NewRow): void; onRemove(): void }) {
  const { t } = useI18n();
  const modelName = useModelName();
  const account = pickedAccount(accounts, row.account);
  const own = account ? startModelOf(account) : null;
  const models = useProfileModels(hostId, account, !!account && !locked);
  // An account without a model of its own: the first listed one is picked (the owner can change it).
  useEffect(() => {
    if (!locked && account && !own && !row.model && models?.length) onChange({ ...row, model: models[0]! });
  }, [locked, account, own, models, row, onChange]);
  const accountOptions = accounts
    ? [
        ...accounts.ready.map((p) => ({ value: p.name, label: p.name })),
        ...accounts.blocked.map(({ profile, why }) => ({ value: profile.name, label: `${profile.name} · ${t(why === "login" ? "projects.newDirector.needsLogin" : why === "key" ? "projects.newDirector.needsKey" : why === "runtime" ? "projects.newDirector.runtimeMissing" : "projects.newDirector.claudeUnsupported")}`, disabled: true })),
      ]
    : [];
  const listed = models ?? [];
  const modelOptions = [
    ...(own ? [{ value: "", label: t("projects.newDirector.accountModel", { model: modelName(own) || own }) }] : []),
    ...listed.filter((id) => id !== own).map((id) => ({ value: id, label: modelName(id) || id })),
  ];
  return (
    <div className={ROW} data-new-member={n}>
      <span className="truncate text-meta text-muted">{t("projects.newMember.label", { row: n })}</span>
      <TextInput width="w-full" value={row.name} onChange={(v) => onChange({ ...row, name: v })} placeholder={suggested} label={t("projects.newMember.name", { row: n })} disabled={locked} />
      <Select width="w-full" value={account?.name ?? ""} options={accountOptions.length ? accountOptions : [{ value: "", label: "—" }]} onChange={(v) => onChange({ ...row, account: v, model: "" })} label={t("projects.newMember.account", { row: n })} disabled={locked || !accounts} />
      {models !== null && !modelOptions.length
        ? <TextInput width="w-full" value={row.model} onChange={(v) => onChange({ ...row, model: v })} placeholder={t("projects.newDirector.modelPlaceholder")} label={t("projects.newMember.model", { row: n })} disabled={locked} />
        : <Select width="w-full" value={row.model} options={modelOptions.length ? modelOptions : [{ value: "", label: "—" }]} onChange={(v) => onChange({ ...row, model: v })} label={t("projects.newMember.model", { row: n })} disabled={locked || models === null} />}
      {locked
        ? <span className="flex justify-center text-ok-text" role="img" aria-label={t("projects.newMember.made")} data-tip={t("projects.newMember.made")} data-new-member-made=""><Icon name="checked" size="xs" /></span>
        : <button type="button" className={btn({ size: "sm", icon: true, variant: "ghost", danger: "hover" })} aria-label={t("projects.newMember.remove", { row: n })} data-tip={t("projects.newMember.remove", { row: n })} onClick={onRemove}><Icon name="close" size="xs" /></button>}
    </div>
  );
}

export function NewMemberRows({ hostId, rows, accounts, made, agents, agentLabel, suggested, fromStart, onChange }: {
  hostId: string;
  rows: readonly MemberDraft[];
  accounts: DirectorAccounts | null;
  made: MembersMade;
  /** Agents in no project that may still be added (the Director picked and rows already listed are left out). */
  agents: readonly { value: string; label: string }[];
  agentLabel(agent: string): string | null;
  suggested(n: number): string;
  fromStart: boolean;
  onChange(next: MemberDraft[]): void;
}) {
  const { t } = useI18n();
  const replace = (key: string, next: MemberDraft) => onChange(rows.map((r) => (r.key === key ? next : r)));
  const remove = (key: string) => onChange(rows.filter((r) => r.key !== key));
  const addNew = () => onChange([...rows, { key: crypto.randomUUID(), kind: "new", name: "", account: null, model: "" }]);
  const addExisting = (agent: string) => agent && onChange([...rows, { key: crypto.randomUUID(), kind: "existing", agent, label: agentLabel(agent) ?? undefined }]);
  return (
    <SettingRow agents="none" source="host" label={t("projects.newMember.title")} hint={t(fromStart ? "projects.newMember.hintStart" : "projects.newMember.hint")}>
      <div className="flex w-full min-w-0 flex-col gap-1.5" data-new-members="">
        {rows.map((row, index) => {
          const n = index + 1;
          const locked = rowMade(made[row.key]);
          if (row.kind === "new") return <NewMemberRow key={row.key} hostId={hostId} n={n} row={row} accounts={accounts} suggested={suggested(n)} locked={locked} onChange={(next) => replace(row.key, next)} onRemove={() => remove(row.key)} />;
          return (
            <div key={row.key} className={ROW} data-new-member={n} data-new-member-existing="">
              <span className="truncate text-meta text-muted">{t("projects.newMember.label", { row: n })}</span>
              <span className="col-span-3 min-w-0 truncate text-sm">{t("projects.newMember.existing", { name: agentLabel(row.agent) ?? row.label ?? "—" })}</span>
              {locked
                ? <span className="flex justify-center text-ok-text" role="img" aria-label={t("projects.newMember.added")} data-tip={t("projects.newMember.added")} data-new-member-made=""><Icon name="checked" size="xs" /></span>
                : <button type="button" className={btn({ size: "sm", icon: true, variant: "ghost", danger: "hover" })} aria-label={t("projects.newMember.remove", { row: n })} data-tip={t("projects.newMember.remove", { row: n })} onClick={() => remove(row.key)}><Icon name="close" size="xs" /></button>}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button onClick={addNew} data-new-member-add="">
            <Icon name="add" className="-ml-0.5 mr-1 inline" />
            {t(rows.length ? "projects.newMember.addAnother" : "projects.newMember.add")}
          </Button>
          {agents.length > 0 && (
            <Select<string> width="w-52" value="" options={[{ value: "", label: t("projects.newMember.addExisting") }, ...agents.map((a) => ({ ...a, entity: { kind: "agent" as const, id: a.value, name: a.label } }))]}
              onChange={addExisting} label={t("projects.newMember.addExisting")} />
          )}
        </div>
      </div>
    </SettingRow>
  );
}
