// Settings → 你 → 我的设备: the devices of you, the owner, on every connected host you own; 撤销 removes one
// from each of them and says per host what happened. A host that is not connected is named, never assumed.
// Long lists batch 1 (docs/ui/long-list.md §0): on 你 this computer first and four more, 「全部（M）›」 to 你 › 我的设备.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { confirmDialog } from "../../lib/contextMenu";
import { clientTokenName } from "../../lib/deviceNames";
import { useNonOwnerHosts } from "../../lib/hostAccess";
import { mergeMyDevices, type HostDevices, type MyDeviceRow } from "../../lib/myDevices";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { settingsAnchorId } from "../../lib/settingsNav";
import { daemonApiOf, useFocusHostId } from "../../lib/targetHost";
import { useHostScope } from "../../lib/useHostScope";
import { useApp } from "../../store";
import { Tag } from "../Tag";
import { ListCard } from "../ListCard";
import { useRowFailures } from "../../lib/failedAway";
import { Button, EmptyState, ListRow, Loading, Section, SettingsGroup } from "./Form";

type Outcome = { hostLabel: string; ok: boolean };

/** 我的设备 on 你; `all`: the 你 › 我的设备 sub-page, paged. */
export function MyDevicesSection({ all = false }: { all?: boolean }) {
  const { t, locale } = useI18n();
  const scope = useHostScope();
  const focus = useFocusHostId();
  const nonOwner = useNonOwnerHosts();
  const hosts = useMemo(() => scope.hosts.filter((look) => nonOwner[look.id]?.isOwner !== false), [scope.hosts, nonOwner]);
  const online = useMemo(() => hosts.filter((look) => look.indicator.status === "online"), [hosts]);
  const onlineKey = online.map((look) => look.id).join("\n");
  const [read, setRead] = useState<HostDevices[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ key: string; name: string; results: Outcome[] } | null>(null);
  // A revoke that did not go through everywhere belongs to its device's row (review e4eedff49 P2): under it while
  // readable, in the card's or the sub-page's bar with the device's name otherwise; the outcome above stays.
  const fails = useRowFailures("data-device-revoke-failed");
  // A reply from before a newer read is dropped.
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    const replies = await Promise.all(online.map(async (look) => {
      try {
        const list = await daemonApiOf(look.id, focus).users();
        const owner = list?.users.find((u) => u.isOwner);
        if (!list || !owner) return { look, devices: null };
        return { look, devices: { hostId: look.id, hostLabel: look.label, ownTokenId: look.view.tokenId ?? null, tokens: list.tokens.filter((token) => token.userId === owner.id) } };
      } catch {
        return { look, devices: null };
      }
    }));
    if (mine !== seq.current) return;
    setRead(replies.flatMap((r) => (r.devices ? [r.devices] : [])));
    setFailed(replies.flatMap((r) => (r.devices ? [] : [r.look.label])));
  }, [onlineKey, focus]); // eslint-disable-line react-hooks/exhaustive-deps -- `online` is compared by its ids
  useEffect(() => {
    void load();
  }, [load]);
  const rows = useMemo(() => mergeMyDevices(read ?? [], (token) => clientTokenName(token, t), locale), [read, t, locale]);
  const offline = hosts.filter((look) => look.indicator.status !== "online").map((look) => look.label);
  const notRead = [...offline, ...failed];

  const revoke = async (row: MyDeviceRow) => {
    const names = row.on.map((place) => place.hostLabel).join(t("users.summary.sep"));
    const message = [t("shell.me.devices.revokeConfirm", { name: row.name, hosts: names }), notRead.length ? t("shell.me.devices.notRead", { hosts: notRead.join(t("users.summary.sep")) }) : null].filter(Boolean).join("\n");
    if (!(await confirmDialog(message, true, { ok: t("shell.me.devices.revokeOk"), cancel: t("settings.cancel") }))) return;
    setBusy(row.key);
    const results = await Promise.all(row.on.map(async (place) => {
      try {
        await daemonApiOf(place.hostId, focus).revokeClientToken(place.tokenId);
        return { hostLabel: place.hostLabel, ok: true };
      } catch {
        return { hostLabel: place.hostLabel, ok: false };
      }
    }));
    setBusy(null);
    setOutcome({ key: row.key, name: row.name, results });
    const notDone = results.filter((r) => !r.ok).map((r) => r.hostLabel);
    fails.set(row.key, notDone.length ? { name: row.name, text: t("shell.me.devices.revokeFailedOn", { hosts: notDone.join(t("users.summary.sep")) }) } : null);
    await load();
  };

  const deviceRow = (row: MyDeviceRow) => (
    <SettingsGroup navigation agents="none" source="local" key={row.key}><ListRow
      leading={<Icon name="phone" size="md" className="text-muted" />}
      title={<span className="flex min-w-0 items-center gap-2"><span className="truncate">{row.name}</span>{row.own && <Tag tone="accent">{t("remoteClose.thisComputer")}</Tag>}</span>}
      detail={row.on.map((place) => place.hostLabel).join(t("users.summary.sep"))}
      actions={row.own ? undefined : <Button disabled={busy !== null} onClick={() => void revoke(row)}>{t(row.on.length > 1 ? "shell.me.devices.revokeAll" : "users.revoke")}</Button>}
      below={fails.line(row.key) ?? undefined}
    /></SettingsGroup>
  );
  const outcomeNote = outcome && (
    <div className="-mx-4 border-b border-border px-4 py-2.5 text-xs" role="status" data-testid="my-devices-outcome">
      <div className="mb-0.5 font-medium">{t("shell.me.devices.outcome", { name: outcome.name })}</div>
      {outcome.results.map((r) => (
        <div key={r.hostLabel} className={r.ok ? "text-ok-text" : "text-danger"}>{r.hostLabel}: {t(r.ok ? "shell.me.devices.revoked" : "shell.me.devices.revokeFailed")}</div>
      ))}
      {notRead.map((label) => <div key={label} className="text-warn">{label}: {t("shell.me.devices.notRevoked")}</div>)}
    </div>
  );
  const notReadNote = notRead.length > 0 && <p className="py-2.5 text-xs text-subtle" data-testid="my-devices-not-read">{t("shell.me.devices.notRead", { hosts: notRead.join(t("users.summary.sep")) })}</p>;
  const list = read !== null && (rows.length > 0 || all) && (
    <ListCard all={all} items={rows} id="me.devices" anchor={settingsAnchorId("my-devices-all")} row={deviceRow}
      text={(row) => [row.name, row.own ? t("remoteClose.thisComputer") : null, ...row.on.map((place) => place.hostLabel)]}
      basis={t("list.order.thisComputerFirst")} order={t("list.order.thisComputerFirst")} empty={t("shell.me.devices.none")}
      effect={{ agents: "none", source: "local" }} onAll={() => useApp.getState().openSettings("me", { sub: "devices" })}
      away={{ attr: "data-device-failed-away", notes: (shown) => fails.notes(shown.map((row) => row.key)) }} />
  );
  if (all) return <div data-my-devices-all="">{read === null && <Loading rows={3} />}{outcomeNote}{list}{notReadNote}</div>;
  return (
    <Section id="my-devices" title={t("shell.me.devices.label")} hint={t("shell.me.devices.hint")}>
      {read === null && <Loading rows={2} />}
      {/* "No devices" only when every host was read; otherwise the unread hosts are listed below. */}
      {read !== null && rows.length === 0 && notRead.length === 0 && <EmptyState>{t("shell.me.devices.none")}</EmptyState>}
      {outcomeNote}
      {list}
      {notReadNote}
    </Section>
  );
}

/** 你 › 我的设备: every device of yours across your hosts, paged. */
export function MyDevicesSubPage() {
  useScrollToSettingsAnchor();
  return <MyDevicesSection all />;
}
