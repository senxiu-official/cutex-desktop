// Settings → 用户 for every connection (docs/research/identity-settings-review-20261015.md §4.2):
// 你在这台主机上 — your name and picture, your role there and what this desktop is on the host (lib/myHost) —
// and, on a connection that is not the owner's, 你的设备: your own devices on that host with 移除 (cutex
// `user-own-devices`, `GET|DELETE /v2/users/me/devices`); without it only this desktop's row from cutex
// C1 `user.token`, or nothing. The owner manages every device in the users module's 设备 list instead.
import { useCallback, useEffect, useState } from "react";
import { USER_OWN_DEVICES_FEATURE, USERS_SELF_PROFILE_FEATURE, type OwnDevice } from "../../../../shared/users";
import { bridge } from "../../bridge";
import { useI18n } from "../../i18n";
import { useHostAccess } from "../../lib/hostAccess";
import { identityInitials, identityName, NEUTRAL_INITIALS } from "../../lib/identity";
import { useAdoptedIdentity } from "../../lib/identityHosts";
import { useIdentityPrefs } from "../../lib/identityPrefs";
import { useMyHost } from "../../lib/myHost";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetApi, useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { ListPreview } from "../ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../ListSubPage";
import { ListPager } from "../ListPager";
import { useUserAvatar } from "../../lib/userAvatars";
import { useHostData } from "../../lib/useHostScope";
import { useApp } from "../../store";
import { Avatar } from "../Avatar";
import { ArmedRemove, EmptyState, ErrorNote, ListRow, Loading, Section, SettingsGroup } from "./Form";
import { DeviceLineText, RoleLine } from "./MyHostLines";
import { ThisComputerBadge, TokenDetail, TokenIcon, TokenTitle } from "./TokenName";
import { Tag } from "../../components/Tag";

let osUserName: string | null | undefined;
function useOsUserName(): string | null {
  const [name, setName] = useState(osUserName ?? null);
  useEffect(() => {
    if (osUserName !== undefined || !bridge.shell) return;
    bridge.shell.state().then((s) => setName((osUserName = s.osUserName ?? null)), () => {});
  }, []);
  return name;
}

/** 你在这台主机上. */
export function MeHereSection({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const me = useMyHost(hostId);
  const access = useHostAccess(hostId);
  const prefs = useIdentityPrefs();
  const os = useOsUserName();
  const selfProfile = useHostData(hostId)?.features.has(USERS_SELF_PROFILE_FEATURE) ?? false;
  const adopted = useAdoptedIdentity(hostId);
  const picture = useUserAvatar(adopted.picture?.hostId, prefs.picture ? null : adopted.picture?.userId, adopted.picture?.etag);
  const name = identityName(access, prefs.name, os, selfProfile, adopted.name) || t("identity.you");
  const owner = me.row.role === "owner" || me.row.role === "older";
  return (
    <Section id={settingsAnchorId("users-me")} title={t("users.me.title")}>
      <div className="flex items-center gap-3 py-2.5" data-testid="users-me">
        <Avatar name={name} initial={identityInitials(name)} color={NEUTRAL_INITIALS} picture={prefs.picture ?? picture} size={32} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate font-medium">{name}</span>
            {owner && <Tag tone="accent">{t("users.ownerBadge")}</Tag>}
          </div>
          {!owner && <RoleLine row={me.row} stale={me.stale} />}
          <DeviceLineText device={me.device} />
        </div>
      </div>
    </Section>
  );
}

/** 你的设备 (a non-owner, assigned connection). Long lists (owner 2026-12-19, docs/ui/long-list.md §0): the card shows
 *  five (this computer first, then the most recently used) and 「全部（M）›」; `all`: the sub-page, every device, paged. */
export function OwnDevicesSection({ hostId, all = false }: { hostId: string; all?: boolean }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const access = useHostAccess(hostId);
  const supported = useTargetFeatures().has(USER_OWN_DEVICES_FEATURE);
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const notify = useApp((s) => s.notify);
  const [devices, setDevices] = useState<OwnDevice[] | null>(null);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await api.usersMeDevices();
      if (r.ok && r.value) setDevices(r.value.devices);
      else setRefused(true); // older cutex (null) or user_pending / access_pending
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api]);
  useEffect(() => {
    setDevices(null);
    setRefused(false);
    setError(null);
    if (supported && connected) void load();
  }, [hostId, supported, connected, load]);
  const remove = async (device: OwnDevice) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.usersMeRemoveDevice(device.tokenId);
      if (!r.ok) setError(r.error.code === "client_token_not_found" ? t("users.own.notFound") : t("users.error.other", { message: r.error.message || r.error.code }));
      else if (r.value.current) notify(t("users.own.removedCurrent"));
      else void load();
    } catch (e) {
      setError(t("users.error.other", { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };
  const own = access.token;
  // Without C2 (or refused): this desktop's own row from C1, else nothing.
  if (!supported || refused) {
    if (!own) return null;
    return (
      <Section id={settingsAnchorId("users-own-devices")} title={t("users.own.title")} hint={t("users.own.hint")}>
        <SettingsGroup agents="access" source="host"><ListRow leading={<TokenIcon token={{ kind: "client" }} />} title={<TokenTitle token={{ tokenId: own.id, label: own.label, deviceName: own.deviceName, ownerName: own.ownerName }} editing={false} onSave={async () => false} onCancel={() => {}} extra={<ThisComputerBadge />} />} /></SettingsGroup>
      </Section>
    );
  }
  const sorted = [...(devices ?? [])].sort((a, b) => (a.current !== b.current ? (a.current ? -1 : 1) : (Date.parse(b.lastUsedAt ?? "") || 0) - (Date.parse(a.lastUsedAt ?? "") || 0)));
  const row = (device: OwnDevice) => (
          <SettingsGroup agents="access" source="host" key={device.tokenId}><ListRow
            key={device.tokenId}
            leading={<TokenIcon token={device} />}
            title={<TokenTitle token={device} editing={false} onSave={async () => false} onCancel={() => {}} extra={device.current ? <ThisComputerBadge /> : undefined} />}
            detail={<TokenDetail token={device} />}
            actions={<ArmedRemove label={t("users.revoke")} title={device.current ? t("remote.token.revokeOwn") : t("users.revokeHint")} armedLabel={t(device.current ? "users.own.removeCurrentArmed" : "users.revokeArmed")} disabled={busy} onRemove={() => void remove(device)} />}
          /></SettingsGroup>
  );
  if (all) return <OwnDevicesAll devices={sorted} loading={devices === null && !error} error={error} row={row} />;
  const shown = sorted.slice(0, ON_PAGE);
  return (
    <Section id={settingsAnchorId("users-own-devices")} title={t("users.own.title")} hint={t("users.own.hint")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {devices === null && !error && <Loading rows={2} />}
      {devices?.length === 0 && <EmptyState>{t("users.noDevices")}</EmptyState>}
      {sorted.length > 0 && (
        <ListPreview total={sorted.length} shown={shown.length} effect={{ agents: "access", source: "host" }} basis={t("list.basis.thisComputerRecent")} none={t("users.noDevices")}
          summary={t("users.own.summary", { n: sorted.length })} onAll={() => useApp.getState().openSettings("access", { sub: "own-devices" })}>
          {shown.map(row)}
        </ListPreview>
      )}
    </Section>
  );
}

function OwnDevicesAll({ devices, loading, error, row }: { devices: OwnDevice[]; loading: boolean; error: string | null; row(device: OwnDevice): React.ReactNode }) {
  const { t } = useI18n();
  const list = usePagedList(devices, { id: "access.ownDevices", text: (d) => [d.label, d.deviceName, d.current ? t("users.person.thisDesktop") : null] });
  return (
    <ListSubPage id={settingsAnchorId("users-own-devices-all")} query={list.query} onQuery={list.setQuery} placeholder={t("users.own.filter")}
      order={t("list.basis.thisComputerRecent")} view={list.view}
      notice={error ? <span>{error}</span> : undefined}
      empty={loading ? <Loading rows={3} /> : list.matched.length ? undefined : <ListSubPageEmpty filtered={!!list.query.trim()}>{t("users.noDevices")}</ListSubPageEmpty>}
      pager={<ListPager list={list} />}>
      {list.rows.map(row)}
    </ListSubPage>
  );
}

/** 访问 → 你的设备: every device of yours on this host (the Settings host). */
export function OwnDevicesSubPage() {
  useScrollToSettingsAnchor();
  const hostId = useTargetHostId();
  return <OwnDevicesSection hostId={hostId} all />;
}
