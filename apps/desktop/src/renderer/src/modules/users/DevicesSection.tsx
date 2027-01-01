// Settings → 用户 → 设备 (docs/research/identity-settings-review-20261015.md §4.2): every client / device
// token of the host in one flat list (it replaces the 待分配 section, each user's device sublist and
// 接入's second token list). Unassigned devices first (待分配 chip: 分配给…, 新建用户并分配, 以后认出这个人,
// 移除), then this desktop (这台电脑: hosts.json tokenId), then by last use. Each row: the name
// (cutex `client-token-rename` pencil, components/settings/TokenName), platform · last used · masked
// address, the user it belongs to (a select; 待分配 sends it back), 移除. A device that now uses another
// person's identity says so (知道了 with `person-identity-ack`). A user filter (also set from a user's
// counts), 添加设备 with the pairing requests (AddDevice.tsx), and the 新设备先待分配 switch at the bottom.
import { useSettingsCard } from "../../lib/settingsDrafts";
import { Icon } from "@cutex-desktop/ui-icons";
import { isImeComposing } from "../../lib/ime";
import { useState } from "react";
import { accessRefusalOf, DEVICE_SCOPE_FEATURE, PERSON_IDENTITY_ACK_FEATURE, shownUserName, type DeviceScope, type UsersList, type UsersResult, type UserTokenRecord } from "../../../../shared/users";
import { groupFingerprint } from "../../../../shared/personIdentity";
import { MaskedText } from "../../components/MaskedText";
import { ArmedRemove, Button, EmptyState, ErrorNote, ListRow, Section, Select, SettingRow, SettingsGroup, SubPageRow, TextInput, TextLink, Toggle } from "../../components/settings/Form";
import { accessRefusalText, DeviceScopeRow, scopeLabel, useOwnerLocalLock } from "../../components/settings/OwnerDevices";
import { useOwnerNewDevices } from "../../lib/ownerDevices";
import { useHostScope } from "../../lib/useHostScope";
import { RenameTokenButton, ThisComputerBadge, TokenDetail, TokenIcon, TokenTitle, tokenKindWord } from "../../components/settings/TokenName";
import { clientTokenName } from "../../lib/deviceNames";
import { useLongList } from "../../lib/longList";
import { FilterNone, LongListBar } from "../../components/LongListBar";
import { useI18n } from "../../i18n";
import { useApp } from "../../store";
import { useFingerprint } from "../../lib/personIdentity";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetSidebar } from "../../lib/targetHost";
import { createUserAndAssign, deviceRows, firstDevices, grantChoices, grantSummary, isUnassigned, newUserDefaultName, personKeyOwners, rememberKeyFor, tokenPerson, USER_NAME_MAX, withPersonKey, type DeviceFilter } from "./model";
import { DEVICES_ANCHOR, nameIn, openUser, PENDING, useOwnTokenId, useRename, useRevoke, userOptions, useT, type Write } from "./shared";
import { changePersonKeys } from "./personKeyWrites";
import { UserDot } from "./UserDot";
import { Tag } from "../../components/Tag";
import { DevicePairing, useAddDeviceSupport } from "./AddDevice";
import { RelayPairingRow } from "./RelayPairing";
import { RelayAddPanel, RelayEnrollmentPart, useRelayAddSupport } from "./RelayEnrollments";

/** A key's fingerprint (the host's, else computed here): masked by default (eye reveals, grouped by 4). */
export function KeyPrint({ publicKey, known }: { publicKey: string; known?: string | null }) {
  const fp = useFingerprint(publicKey, known);
  if (!fp) return <span className="font-mono text-xs">…</span>;
  return <MaskedText value={fp} shown={groupFingerprint(fp)} title={publicKey} copy testId="key-print" />;
}

export function DevicesSection({ list, write, filter, onFilter, limit }: { list: UsersList; write: Write; filter: DeviceFilter; onFilter(f: DeviceFilter): void; /** The host's page: waiting devices and this many others, then 全部 ›. */ limit?: number }) {
  const { t } = useI18n();
  const tt = useT();
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const revoke = useRevoke(write);
  const rename = useRename(write);
  const own = useOwnTokenId();
  const [error, setError] = useState<string | null>(null);
  const [forget, setForget] = useState<ReadonlySet<string>>(new Set());
  // 新建用户并分配: the token whose inline form is open, and its name draft.
  const [creating, setCreating] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  // 添加设备 (AddDevice.tsx): the panel opens in this card; pairing requests show on top of the list.
  const [adding, setAdding] = useState(false);
  const support = useAddDeviceSupport();
  const pairLock = useOwnerLocalLock(hostId);
  const reload = () => void write(async () => ({ ok: true as const, value: null }), setError);
  const addButton = support && <Button primary={!adding} disabled={adding || pairLock.locked} title={pairLock.hint ?? undefined} onClick={() => setAdding(true)}>{t("users.devices.pair")}</Button>;
  const all = deviceRows(list.tokens, filter, own);
  const openAll = () => useApp.getState().openSettings("access", { sub: "devices" });
  // device-scope: each device narrows its user's grant; set in the device's detail (owner 2026-10-19).
  const withScope = useTargetFeatures().has(DEVICE_SCOPE_FEATURE);
  const [detail, setDetail] = useState<string | null>(null);
  // 补开中继: the paired phone whose existing-device QR is open.
  const [relayAdd, setRelayAdd] = useState<string | null>(null);
  const canRelayAdd = useRelayAddSupport();
  const fresh = new Set(useOwnerNewDevices(hostId).devices.map((d) => d.tokenId));
  // 长列表 C (docs/ui/long-list.md): the full list (its sub-page) gets a filter once long, on the name, platform, whose it
  // is and the row's chips (待分配, 本机, 新设备, its scope; review baad8760d); the card's first few keep their 「全部 N 个」 row.
  const search = useLongList(all, { page: Infinity, text: (token) => [
    clientTokenName(token, (k, v) => t(k as never, v)), tokenKindWord(t, token),
    ((user) => (user ? shownUserName(user) : token.userId))(list.users.find((u) => u.id === token.userId)),
    isUnassigned(token) ? t("users.devices.pendingChip") : null,
    token.tokenId === own ? t("users.person.thisDesktop") : null,
    withScope && token.scope && !isUnassigned(token) ? scopeLabel(t, token.scope, ownerOf(list, token.userId)) : null,
    fresh.has(token.tokenId) ? t("ownerDev.newChip") : null,
  ] });
  const { rows, more } = limit === undefined ? { rows: search.matched, more: false } : firstDevices(all, limit);
  const host = useHostScope().host(hostId)?.view.label ?? hostId;
  const setScope = (tokenId: string, scope: DeviceScope) =>
    void write(async () => {
      const r = await api.updateClientToken(tokenId, { scope });
      if (!r.ok) setError(accessRefusalText(t, accessRefusalOf(r), host) ?? t("users.error.other", { message: r.error.message || r.error.code }));
      // A refusal is worded above (access rules); the list reloads either way.
      return { ok: true as const, value: null };
    }, setError);
  const users = userOptions(list.users);
  const owners = personKeyOwners(list.users);
  // Assign; with 「以后认出这个人」 (default on) an unknown presented key is added to that user too.
  const assign = async (token: UserTokenRecord, userId: string) => {
    const person = tokenPerson(list, token, owners);
    const bound = await write(() => api.bindUserToken(token.tokenId, userId), setError);
    const user = list.users.find((u) => u.id === userId);
    if (!bound || !user || person.kind !== "unknown" || forget.has(token.tokenId)) return;
    const publicKey = person.publicKey!;
    await write(() => changePersonKeys(api, hostId, userId, user, (latest) => withPersonKey(latest, { publicKey })), setError, undefined, nameIn(list));
  };
  const openCreate = (token: UserTokenRecord) => {
    setError(null);
    setNewName(newUserDefaultName(list, token, tt));
    setCreating((open) => (open === token.tokenId ? null : token.tokenId));
  };
  const createAndAssign = async (token: UserTokenRecord) => {
    if (busy || !newName.trim()) return;
    setBusy(true);
    setError(null);
    const step = <V,>(run: () => Promise<UsersResult<V>>) => write(run, setError, undefined, nameIn(list));
    const done = await createUserAndAssign(api, step, { name: newName, tokenId: token.tokenId, rememberKey: rememberKeyFor(list, token, !forget.has(token.tokenId)) });
    setBusy(false);
    if (done.bound) setCreating(null);
  };
  const filterValue = filter.kind === "all" ? "" : filter.kind === "pending" ? PENDING : filter.userId;
  const filterOptions = [{ value: "", label: t("users.devices.filterAll") }, ...users, { value: PENDING, label: t("users.pendingOption") }];
  return (
    <Section
      id={settingsAnchorId(DEVICES_ANCHOR)}
      title={t("users.devices")}
      hint={t("users.devices.hint")}
      actions={
        <>
          {/* A view filter of the list, not a setting. */}
          {limit === undefined && <div role="search" className="contents"><Select<string> width="w-36" label={t("users.devices.filter")} value={filterValue} options={filterOptions} onChange={(v) => onFilter(v === "" ? { kind: "all" } : v === PENDING ? { kind: "pending" } : { kind: "user", userId: v })} /></div>}
          {addButton}
        </>
      }
    >
      {!support && <p className="py-2 text-xs text-subtle" data-testid="add-device-unsupported">{t("users.pair.unsupported", { host })}</p>}
      <DevicePairing adding={adding} onClose={() => setAdding(false)} onChanged={reload} />
      {error && <ErrorNote>{error}</ErrorNote>}
      {limit === undefined && <LongListBar list={search} />}
      {limit === undefined && search.query && all.length > 0 && !rows.length && <FilterNone />}
      {all.length === 0 && <EmptyState action={filter.kind === "all" && !adding ? addButton || undefined : undefined}>{t(filter.kind === "all" ? "users.noDevices" : "users.devices.noneFiltered")}</EmptyState>}
      {rows.length > 0 && <SettingsGroup agents="access" source="host">{rows.map((token) => {
        const unassigned = isUnassigned(token);
        const mine = token.tokenId === own;
        const removeTitle = mine ? t("remote.token.revokeOwn") : t("users.revokeHint");
        return (
          <ListRow
            key={token.tokenId}
            frame={unassigned ? "bg-warn/5" : undefined}
            leading={<TokenIcon token={token} />}
            title={
              <TokenTitle
                token={token}
                editing={rename.editing === token.tokenId}
                onSave={(name) => rename.save(token.tokenId, name, setError)}
                onCancel={() => rename.setEditing(null)}
                extra={
                  <>
                    {unassigned && <Tag tone="attention">{t("users.devices.pendingChip")}</Tag>}
                    {mine && <ThisComputerBadge />}
                    {withScope && token.scope && !unassigned && <Tag title={t("ownerDev.scope")}>{scopeLabel(t, token.scope, ownerOf(list, token.userId))}</Tag>}
                    {fresh.has(token.tokenId) && <Tag tone="attention">{t("ownerDev.newChip")}</Tag>}
                  </>
                }
              />
            }
            detail={<TokenDetail token={token} />}
            below={
              unassigned ? (
                <>
                  <PendingPerson list={list} token={token} remember={!forget.has(token.tokenId)} onRemember={(on) => setForget((f) => { const next = new Set(f); if (on) next.delete(token.tokenId); else next.add(token.tokenId); return next; })} />
                  {creating === token.tokenId && (
                    <div className="mt-2 ml-7 flex flex-wrap items-center gap-2" data-testid="pending-new-user">
                      <TextInput value={newName} onChange={setNewName} label={t("users.pending.newUserName")} placeholder={t("users.addNamePlaceholder")} maxLength={USER_NAME_MAX} autoFocus onKeyDown={(e) => { if (isImeComposing(e)) return; if (e.key === "Enter") void createAndAssign(token); else if (e.key === "Escape") setCreating(null); }} />
                      <Button primary disabled={busy || !newName.trim()} onClick={() => void createAndAssign(token)}>{t("users.pending.newUserSubmit")}</Button>
                      <Button onClick={() => setCreating(null)}>{t("users.pending.newUserCancel")}</Button>
                      <span className="basis-full text-xs text-subtle">{t("users.pending.newUserHint")}</span>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <TokenPersonNote list={list} token={token} write={write} onError={setError} />
                  {detail === token.tokenId && <DeviceDetail list={list} token={token} own={mine} onScope={(scope) => setScope(token.tokenId, scope)} />}
                  {relayAdd === token.tokenId && <RelayAddPanel token={token} onClose={() => setRelayAdd(null)} />}
                </>
              )
            }
            actions={
              <>
                {rename.can && rename.editing !== token.tokenId && <RenameTokenButton onClick={() => rename.setEditing(token.tokenId)} />}
                {canRelayAdd && !unassigned && token.kind === "device" && relayAdd !== token.tokenId && <Button title={t("users.relayEnroll.add.hint")} onClick={() => setRelayAdd(token.tokenId)}>{t("users.relayEnroll.add.open")}</Button>}
                {withScope && !unassigned && token.scope && <Button onClick={() => setDetail((open) => (open === token.tokenId ? null : token.tokenId))}>{detail === token.tokenId ? t("ownerDev.detailClose") : t("ownerDev.detail")}</Button>}
                {unassigned ? (
                  <>
                    <Select<string> value="" width="w-36" options={[{ value: "", label: t("users.pending.assign"), disabled: true }, ...users]} label={t("users.pending.assign")} onChange={(userId) => void assign(token, userId)} />
                    <Button title={t("users.pending.newUserHint")} onClick={() => openCreate(token)}>{t("users.pending.newUser")}</Button>
                  </>
                ) : (
                  <Select<string> value={token.userId!} options={[...users, { value: PENDING, label: t("users.pendingOption") }]} label={t("users.rebind")} width="w-36" onChange={(to) => void write(() => api.bindUserToken(token.tokenId, to === PENDING ? null : to), setError)} />
                )}
                <ArmedRemove label={t("users.revoke")} title={removeTitle} armedLabel={t("users.revokeArmed")} onRemove={() => void revoke(token.tokenId, setError)} />
              </>
            }
          />
        );
      })}</SettingsGroup>}
      {more && <SubPageRow title={t("users.devices.all", { n: all.length })} onOpen={openAll} />}
      <RelayPairingRow />
      <RelayEnrollmentPart tokens={list.tokens} />
      {limit !== undefined && <ApprovalSetting list={list} write={write} />}
    </Section>
  );
}

/** The owner user owns this token (its first scope tier reads 完全控制, not 按用户授权). */
function ownerOf(list: UsersList, userId: string | null): boolean {
  return !!userId && !!list.users.find((u) => u.id === userId)?.isOwner;
}

/** A device's detail: its projects follow its user's grant (read-only here), its scope narrows that. */
function DeviceDetail({ list, token, own, onScope }: { list: UsersList; token: UserTokenRecord; own: boolean; onScope(scope: DeviceScope): void }) {
  const { t } = useI18n();
  const tt = useT();
  const sidebar = useTargetSidebar();
  const user = list.users.find((u) => u.id === token.userId);
  if (!user || !token.scope) return null;
  const projects = grantChoices(sidebar).projects;
  const owner = !!user.isOwner;
  return (
    <div className="mt-2 ml-7 rounded-lg border border-border/70 px-3" data-testid="device-detail">
      <SettingRow agents="access" source="host" label={t("ownerDev.projects")} info={t("ownerDev.projectsHint", { name: shownUserName(user) })}>
        <span className="flex items-center gap-2 text-xs text-muted">
          {owner ? t("users.ownerBadge") : grantSummary(user.grant, tt, projects)}
          <TextLink onClick={() => openUser(list.users, user.id)}>{t("ownerDev.openUser", { name: shownUserName(user) })}</TextLink>
        </span>
      </SettingRow>
      <DeviceScopeRow scope={token.scope} ownerDevice={owner} canSend={owner || !!user.grant?.send} own={own} onChange={onScope} />
    </div>
  );
}

/** 新设备先待分配 (`ownerRequiresApproval`), the list's footer row. */
function ApprovalSetting({ list, write }: { list: UsersList; write: Write }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Turning it off is a root-identity action (this machine or SSH only); turning it on is not.
  const lock = useOwnerLocalLock(useTargetHostId());
  const locked = lock.locked && list.settings.ownerRequiresApproval;
  return (
    <div className="-mx-4 border-t border-border px-4">
      {error && <ErrorNote>{error}</ErrorNote>}
      <SettingRow agents="access" source="host" label={t("users.ownerRequiresApproval")} hint={locked ? lock.hint! : t("users.ownerRequiresApprovalHint")}>
        <Toggle
          checked={list.settings.ownerRequiresApproval}
          disabled={busy || locked}
          label={t("users.ownerRequiresApproval")}
          onChange={(next) => {
            setBusy(true);
            void write(() => api.patchUsersSettings({ ownerRequiresApproval: next }), setError).finally(() => setBusy(false));
          }}
        />
      </SettingRow>
    </div>
  );
}

/** The identity an unassigned device brought: who it is when a user already has the key, else its fingerprint + 「以后认出这个人」. */
function PendingPerson({ list, token, remember, onRemember }: { list: UsersList; token: UserTokenRecord; remember: boolean; onRemember(on: boolean): void }) {
  // 「记住这个人」 is part of the pending device's assignment: unsaved until it is assigned (lib/settingsDrafts).
  const card = useSettingsCard();
  const { t } = useI18n();
  const person = tokenPerson(list, token);
  if (person.kind === "none") return null;
  const known = person.ownerId ? list.users.find((u) => u.id === person.ownerId) : undefined;
  return (
    <div ref={card.ref} className="mt-1 ml-7 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle" data-testid="pending-person">
      <span className="flex items-center gap-1.5">
        <Icon name="identityKey" className="shrink-0" />
        {known && <UserDot user={known} />}
        <span>{known ? t("users.person.claimedAs", { name: shownUserName(known) }) : person.displayName ? t("users.person.claimedName", { name: person.displayName }) : t("users.person.claimed")}</span>
        <KeyPrint publicKey={person.publicKey!} known={person.fingerprint} />
      </span>
      {person.kind === "unknown" && (
        <label className="flex cursor-pointer items-center gap-1.5" title={t("users.person.rememberHint")}>
          <Toggle size="sm" checked={remember} label={t("users.person.remember")} onChange={onRemember} />
          <span>{t("users.person.remember")}</span>
        </label>
      )}
    </div>
  );
}

/** Under an assigned device, only when it now uses another person's identity (its user stays); 知道了 clears a change. */
function TokenPersonNote({ list, token, write, onError }: { list: UsersList; token: UserTokenRecord; write: Write; onError(text: string): void }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const canAck = useTargetFeatures().has(PERSON_IDENTITY_ACK_FEATURE);
  const [acking, setAcking] = useState(false);
  const person = tokenPerson(list, token);
  if (person.kind === "none" || (!person.changed && person.kind !== "other")) return null;
  const other = person.kind === "other" ? list.users.find((u) => u.id === person.ownerId) : undefined;
  const text = person.changed ? (other ? t("users.person.changed", { name: shownUserName(other) }) : t("users.person.changedUnknown")) : t("users.person.presentedOther", { name: other ? shownUserName(other) : "?" });
  return (
    <div className="mt-0.5 ml-7 flex flex-wrap items-center gap-1.5 text-xs text-warn" data-testid="token-person">
      <Icon name="identityKey" size="xs" className="shrink-0" />
      <span>{text}</span>
      <KeyPrint publicKey={person.publicKey!} known={person.fingerprint} />
      {person.changed && canAck && (
        <Button
          title={t("users.person.ackHint")}
          disabled={acking}
          onClick={() => {
            setAcking(true);
            void write(() => api.ackTokenPersonChange(token.tokenId), onError).finally(() => setAcking(false));
          }}
        >
          {t("users.person.ack")}
        </Button>
      )}
    </div>
  );
}
