import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProfileItem } from "../../../../shared/ipc";
import { validSwitchGroupName, type SwitchGroup, type SwitchGroups, type SwitchGroupWrite, type SwitchIssue } from "../../../../shared/sameService";
import { useI18n } from "../../i18n";
import { dialogNative } from "../../lib/dialogShell";
import { captureHostAction, onHostReset } from "../../lib/hostSwitch";
import { usePagedList } from "../../lib/listPages";
import { useTrackOverlay } from "../../lib/openOverlays";
import { useOwnerDocument } from "../../lib/ownerContext";
import { switchCall, switchProblem, uncertainSwitch } from "../../lib/sameService";
import { hostLabel } from "../../lib/stopIdle";
import { hostApi } from "../../store";
import { InfoMark } from "../InfoMark";
import { ListPager } from "../ListPager";
import { ProfileAvatar } from "../ProfileAvatar";
import { Tag } from "../Tag";
import { Button, Checkbox, ListFilter, SettingsGroup, TextInput } from "./Form";

interface Props { hostId: string; profiles: ProfileItem[]; stale?: boolean; refresh(): Promise<unknown> }

export function SwitchGroupsButton(props: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <SettingsGroup agents="now" source="host">
      <Button wrap onClick={() => setOpen(true)} data-switch-groups="">{t("sameService.title")}</Button>
      {open && <GroupsDialog {...props} close={() => setOpen(false)} />}
    </SettingsGroup>
  );
}

function GroupsDialog({ hostId, profiles, stale, refresh, close }: Props & { close(): void }) {
  const { t } = useI18n();
  const doc = useOwnerDocument();
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [snapshot, setSnapshot] = useState<SwitchGroups | null>(null);
  const [draft, setDraft] = useState<(SwitchGroup & { revision: number }) | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [readError, setReadError] = useState<SwitchIssue | null>(null);
  const [writeError, setWriteError] = useState<SwitchIssue | null>(null);
  const error = readError ?? writeError;
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [reading, setReading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [conflict, setConflict] = useState<SwitchIssue | null>(null);
  const pending = useRef<SwitchGroupWrite | null>(null);
  const sequence = useRef(0);
  const byId = new Map(profiles.map(item => [item.id, item]));
  const names = (group: SwitchGroup) => group.profileIds.map(id => byId.get(id)?.name ?? id).join(", ") || t("sameService.noMembers");
  const groups = snapshot?.groups ?? [];
  const list = usePagedList(groups, { id: "sameService.groups", text: group => [group.name, names(group)] });
  const accounts = usePagedList(profiles.filter(item => item.cliKind === "codex"), {
    id: "sameService.accounts", scope: draft?.id ?? "", text: item => [item.name, item.model, item.providerFamilyLabel],
  });
  const latest = groups.find(group => group.id === draft?.id);
  const membership = new Map(groups.filter(group => group.id !== draft?.id).flatMap(group => group.profileIds.map(id => [id, group.name] as const)));
  const missing = draft?.profileIds.filter(id => byId.get(id)?.cliKind !== "codex") ?? [];
  const changed = draft && snapshot && draft.revision !== snapshot.revision;
  const lockReason = saving ? t("sameService.saving") : reading ? t("sameService.loading")
    : refreshing ? t("sameService.refreshing") : stale ? t("sameService.directoryStale")
    : readError ? switchProblem(t, readError) : undefined;
  useTrackOverlay(true);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const off = onHostReset(host => { if (host === hostId) close(); });
    return () => { sequence.current++; off(); node.close(); };
  }, [hostId]);
  useEffect(() => {
    const current = captureHostAction(hostId);
    const request = ++sequence.current;
    setReading(true);
    void switchCall(() => hostApi(hostId).profileSwitchGroups()).then(result => {
      if (!current() || sequence.current !== request) return;
      setReading(false);
      if (result.ok) {
        setSnapshot(result.value);
        setReadError(null);
      } else setReadError(result);
    });
  }, [hostId, reload]);

  function reloadGroups() {
    setDeleting(false);
    setWriteError(null);
    setReading(true);
    setReload(value => value + 1);
  }
  async function refreshDirectory() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }
  function edit(value: SwitchGroup | null) {
    setDraft(value && snapshot ? { ...value, revision: snapshot.revision } : null);
    setDeleting(false);
    setConflict(null);
    setWriteError(null);
    pending.current = null;
    accounts.setQuery("");
    accounts.setPage(1);
  }
  function cancel() {
    if (saving) return;
    if (deleting) setDeleting(false);
    else if (draft) edit(null);
    else close();
  }
  async function save() {
    if (!snapshot || !draft || reason) return;
    const operation: SwitchGroupWrite["operation"] = deleting ? { kind: "delete", id: draft.id }
      : { ...(draft.id ? { kind: "update", id: draft.id } as const : { kind: "create" } as const), name: draft.name.trim(), profileIds: draft.profileIds };
    const previous = pending.current;
    const write = previous && previous.expectedRevision === snapshot.revision && JSON.stringify(previous.operation) === JSON.stringify(operation)
      ? previous : { operation, expectedRevision: snapshot.revision, actionId: crypto.randomUUID() };
    const current = captureHostAction(hostId);
    const request = ++sequence.current;
    pending.current = write;
    setSaving(true);
    setWriteError(null);
    const result = await switchCall(() => hostApi(hostId).changeProfileSwitchGroup(write));
    if (!current() || sequence.current !== request) return;
    setSaving(false);
    if (result.ok) {
      setSnapshot(result.value);
      edit(null);
      return;
    }
    if (!uncertainSwitch(result)) pending.current = null;
    if (["revision_conflict", "profile_switch_group_member_conflict", "profile_not_found", "profile_switch_group_not_found"].includes(result.code)) {
      setConflict(result);
      reloadGroups();
      void refreshDirectory();
    } else setWriteError(result);
  }

  const reason = lockReason ?? (draft?.id && !latest ? t("sameService.error.profile_switch_group_not_found")
    : deleting || !draft ? null : !validSwitchGroupName(draft.name) ? t("sameService.nameRule")
    : missing.length ? t("sameService.error.profile_not_found")
    : draft.profileIds.some(id => membership.has(id)) ? t("sameService.error.profile_switch_group_member_conflict") : null);
  const toggle = (id: string, checked: boolean) => {
    if (draft && !lockReason) setDraft({ ...draft, profileIds: checked ? [...draft.profileIds, id] : draft.profileIds.filter(item => item !== id) });
  };
  return createPortal(<dialog ref={dialog} aria-labelledby={title} data-switch-groups-dialog=""
    className={dialogNative({ width: "lg", scroll: false, className: "flex flex-col overflow-hidden p-0" })}
    onCancel={event => { event.preventDefault(); cancel(); }}>
    <header className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
      <h2 id={title} className="text-title">{t(!draft ? "sameService.title" : deleting ? "sameService.delete" : draft.id ? "sameService.edit" : "sameService.new")}</h2>
      <InfoMark text={t("sameService.hint")} />
      <Tag tone="neutral">{hostLabel(hostId)}</Tag>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [overflow-wrap:anywhere]" key={deleting ? "delete" : draft ? `edit-${snapshot?.revision}` : "list"}>
      {error && <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 text-danger-text">
        {switchProblem(t, error)}
        {!reading && !refreshing && !stale && <Button reason={uncertainSwitch(error) && writeError ? reason : null} onClick={() => pending.current ? void save() : reloadGroups()}>{t("hostAction.retry")}</Button>}
      </div>}
      {reading && <p role="status">{t("sameService.loading")}</p>}
      {refreshing ? <p role="status">{t("sameService.refreshing")}</p> : stale && <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 text-danger-text">
        {t("sameService.directoryStale")}
        <Button onClick={() => void refreshDirectory()}>{t("hostAction.retry")}</Button>
      </div>}
      {(changed || conflict) && !reading && !readError && <div role="alert" className="mb-3 rounded-ctl bg-warn/10 p-2 text-warn-text">
        {!conflict || conflict.code === "revision_conflict" ? t("sameService.changed") : switchProblem(t, conflict)}
        {draft?.id && <p>{latest ? t("sameService.latest", { name: latest.name, members: names(latest) }) : t("sameService.error.profile_switch_group_not_found")}</p>}
      </div>}
      {!draft ? <>
        <ListFilter value={list.query} onChange={list.setQuery} count={list.total} />
        {snapshot && !list.rows.length && <p className="text-muted">{t(list.total ? "sameService.noResults" : "sameService.empty")}</p>}
        {list.rows.map(group => <div key={group.id} className="flex items-center gap-3 border-b border-border py-2 last:border-0">
          <div className="min-w-0 flex-1"><div className="font-medium">{group.name}</div><div className="truncate text-meta text-muted" title={names(group)}>{names(group)}</div></div>
          <Button onClick={() => edit(group)}>{t("sameService.edit")}</Button>
        </div>)}
        <ListPager list={list} />
      </> : deleting ? <p>{t("sameService.deleteHint", { name: latest?.name ?? draft.name })}</p> : <>
        <div className="mb-1 text-meta text-muted">{t("sameService.name")}</div>
        <div data-tip={saving ? lockReason : undefined}>
          <TextInput autoFocus width="w-full" value={draft.name} disabled={saving} label={t("sameService.name")} onChange={name => setDraft({ ...draft, name })} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-1 text-meta text-muted">
          {t("sameService.members", { count: draft.profileIds.length })}
          <ListFilter count={accounts.total} value={accounts.query} onChange={accounts.setQuery} />
        </div>
        {missing.map(id => <Button key={id} wrap reason={lockReason} onClick={() => toggle(id, false)}>{t("sameService.missing", { name: id })}</Button>)}
        {!accounts.rows.length && <p className="py-3 text-muted">{t(accounts.total ? "sameService.noResults" : "sameService.noAccounts")}</p>}
        {accounts.rows.map(item => {
          const other = membership.get(item.id);
          const selected = draft.profileIds.includes(item.id);
          const blocked = other && !selected ? t("sameService.inGroup", { name: other }) : lockReason;
          return <label key={item.id} className={`flex items-center gap-2 border-b border-border py-2 last:border-0 ${blocked ? "cursor-default" : "cursor-pointer hover:bg-hover"}`} data-tip={blocked} tabIndex={blocked ? 0 : undefined}>
            <Checkbox checked={selected} disabled={!!blocked} label={item.name} onChange={checked => toggle(item.id, checked)} />
            <ProfileAvatar profile={item} size={20} host={hostId} />
            <span className="min-w-0 flex-1 truncate" title={item.name}>{item.name}</span>
            <span className="max-w-1/2 truncate text-meta text-muted">{other ?? (!item.allowSessionSwitch ? t("sameService.locked") : item.model)}</span>
          </label>;
        })}
        <ListPager list={accounts} />
      </>}
    </div>
    <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
      {draft?.id && latest && !deleting && <Button danger className="mr-auto" reason={lockReason} onClick={() => setDeleting(true)}>{t("sameService.delete")}</Button>}
      <Button reason={saving ? lockReason : null} onClick={cancel}>{t(draft ? "dialog.cancel" : "common.close")}</Button>
      {draft ? <Button primary danger={deleting} reason={reason} onClick={() => void save()}>{t(saving ? "sameService.saving" : deleting ? "sameService.delete" : "sameService.save")}</Button>
        : snapshot && <Button primary onClick={() => edit({ id: "", name: "", profileIds: [] })}>{t("sameService.new")}</Button>}
    </footer>
  </dialog>, doc.body);
}
