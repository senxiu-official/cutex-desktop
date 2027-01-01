// Settings → 主机 → 在线的桌面 (cutex `client-remote-close`; lib/remoteClose.ts, shared/remoteClose.ts):
// the cutex desktops registered on the selected host (the owner sees all, other users their own),
// each with its version, system, user, last heartbeat and state, live through `cutex/client/stateChanged`.
// 「关闭」 asks that desktop to close (it shows a 15 s countdown and may cancel); only the desktop app
// quits, agents and services keep running. This desktop is labelled 这台电脑 and has no button; a
// desktop that turned remote close off, or one this connection may not close, has the button off with
// the reason.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { DESKTOP_APP_NAME, OWNER_USER_ID, shownUserName } from "@cutex-desktop/cutex-client";
import { clientPlatformLabel, isKnownRemoteCloseRefusal, type ClientState, type RemoteCloseRefusal } from "../../../../shared/remoteClose";
import { deviceScopeOf, USERS_FEATURE } from "../../../../shared/users";
import { apiFor } from "../../bridge";
import { useI18n, type MessageKey } from "../../i18n";
import { confirmDialog } from "../../lib/contextMenu";
import { useHostAccess } from "../../lib/hostAccess";
import { ONLINE_DESKTOPS_ANCHOR, useOnlineClients, type CloseOutcome, type OnlineClientRowView } from "../../lib/remoteClose";
import { showShelfToast } from "../../lib/shelves";
import { messageWithCode } from "../../lib/unknownCode";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { formatAbsolute, formatWhen, useClock } from "../../lib/time";
import { Button, EmptyState, ErrorNote, ListRow, Loading, Notice, Section, SettingsGroup } from "./Form";
import { Tag } from "../../components/Tag";
import { byName } from "../../lib/longList";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { useApp } from "../../store";
import { ListCard } from "../ListCard";
import { useRowFailures } from "../../lib/failedAway";

type T = ReturnType<typeof useI18n>["t"];

/** A refusal of the clients routes as one sentence. */
function remoteCloseRefusalText(t: T, refusal: RemoteCloseRefusal): string {
  if (["remote_close_timeout", "remote_close_cancelled", "remote_close_disconnected"].includes(refusal.code)) return t(`remoteClose.refusal.${refusal.code}` as MessageKey);
  if (isKnownRemoteCloseRefusal(refusal.code)) return t(`remoteClose.refusal.${refusal.code}` as MessageKey);
  return t("remoteClose.refusal.other", { message: messageWithCode(t, refusal.message, refusal.code) });
}

/** A confirmed close says what was seen: the exit started, the exit, or only the row leaving the list. */
const CLOSE_OUTCOME_KEYS: Record<CloseOutcome, MessageKey> = {
  started: "remoteClose.closeStarted",
  exited: "remoteClose.closed",
  gone: "remoteClose.closeGone",
};

const STATE_KEYS: Record<Exclude<ClientState, "online">, MessageKey> = {
  closeRequested: "remoteClose.state.closeRequested",
  closing: "remoteClose.state.closing",
  cancelled: "remoteClose.state.cancelled",
};

/** user id → shown name (owner connections read `/v2/users`; others know only themselves). */
function useUserNames(hostId: string, read: boolean): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    setNames({});
    if (!read) return;
    let live = true;
    apiFor(hostId).users().then(
      (list) => {
        if (live && list) setNames(Object.fromEntries(list.users.map((u) => [u.id, shownUserName(u)])));
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [hostId, read]);
  return names;
}

/** 长列表 B (docs/ui/long-list.md): this computer first, the others by name (the host's order was its own). */
function desktopOrder(locale: string, unnamed: string): (a: OnlineClientRowView, b: OnlineClientRowView) => number {
  const named = byName((row: OnlineClientRowView) => row.deviceName || unnamed, locale);
  return (a, b) => Number(b.self) - Number(a.self) || named(a, b);
}

/** 在线的桌面 on the host's page: this computer first and four more, 「全部（M）›」 to its sub-page (`all`, paged; long
 *  lists batch 1). */
export function OnlineDesktopsSection({ all = false }: { all?: boolean }) {
  const { t, locale } = useI18n();
  const hostId = useTargetHostId();
  const view = useOnlineClients(hostId);
  const access = useHostAccess(hostId);
  const features = useTargetFeatures();
  const names = useUserNames(hostId, view.available && access.isOwner && features.has(USERS_FEATURE));
  // 关闭's refusal belongs to its row (review e4eedff49 P2): under it while readable, in the card's or the sub-page's
  // bar with the desktop's name otherwise (lib/failedAway).
  const fails = useRowFailures("data-desktop-close-failed");
  const [busy, setBusy] = useState<string | null>(null);
  const context = useRef(0);
  const clearFails = fails.clear;
  useEffect(() => {
    ++context.current;
    clearFails();
    setBusy(null);
    return () => { ++context.current; };
  }, [hostId, clearFails]);
  // Whose desktop it is: 你名下 / <name> 名下 (the owner's name for a member is the {{owner}} term).
  const userName = (userId: string | null): string | null => {
    if (!userId) return null;
    if (userId === access.userId) return t("remoteClose.userYou");
    return t("remoteClose.user", { name: userId === OWNER_USER_ID && !names[userId] ? t("remoteClose.userOwner") : (names[userId] ?? userId) });
  };
  const text = (row: OnlineClientRowView) => [row.deviceName || t("remoteClose.unnamed"), row.self ? t("remoteClose.thisComputer") : null, row.state !== "online" ? t(STATE_KEYS[row.state]) : null, row.appName, row.appVersion, row.platform ? clientPlatformLabel(row.platform) : null, userName(row.userId), row.instanceId];
  if (!view.available) return null;
  const narrowed = (deviceScopeOf(access) ?? "full") !== "full";
  const close = async (row: OnlineClientRowView) => {
    const started = context.current;
    const device = row.deviceName || t("remoteClose.unnamed");
    if (!(await confirmDialog(t("remoteClose.confirm", { device }), true, { ok: t("remoteClose.close"), cancel: t("remoteClose.cancel") }))) return;
    if (context.current !== started) return;
    setBusy(row.instanceId);
    fails.set(row.instanceId, null);
    const r = await view.close(row.instanceId);
    if (context.current === started) setBusy(null);
    if (r.ok) showShelfToast(t(CLOSE_OUTCOME_KEYS[r.value.outcome ?? "started"], { device }));
    else {
      // Said at the row (or the list's note, which stays in view), not in a toast too: the toast sat over the pager
      // for its 7 s (review 1803b20c1 P3).
      const reason = remoteCloseRefusalText(t, r.error);
      if (context.current === started) fails.set(row.instanceId, { name: device, text: reason });
    }
  };
  // Launches of one computer read alike: only then does each row spell out which launch it is.
  const sameComputerTwice = new Set(view.rows.map((row) => row.deviceName)).size < view.rows.length;
  const notes = <>
    {view.error && !view.rows.length && <ErrorNote>{remoteCloseRefusalText(t, view.error)}</ErrorNote>}
    {!view.read && view.loading && <Loading rows={1} />}
    {sameComputerTwice && <Notice tone="info">{t("remoteClose.instancesHint")}</Notice>}
  </>;
  const rows = (view.read && view.rows.length > 0) || all ? (
    <ListCard all={all} items={view.rows} id="access.onlineDesktops" anchor={settingsAnchorId("online-desktops-all")} text={text} compare={desktopOrder(locale, t("remoteClose.unnamed"))}
      row={(row) => <div key={row.instanceId} data-online-desktop-row={row.instanceId}><DesktopRow row={row} user={userName(row.userId)} busy={busy === row.instanceId} narrowed={narrowed} tellApart={sameComputerTwice} onClose={() => void close(row)} />
        {fails.line(row.instanceId)}</div>}
      away={{ attr: "data-desktop-failed-away", notes: (shown) => fails.notes(shown.map((row) => row.instanceId)) }}
      basis={t("list.order.thisComputerFirst")} order={t("list.order.thisComputerFirst")} empty={t("remoteClose.none")}
      effect={{ agents: "none", source: "host" }} onAll={() => useApp.getState().openSettings("access", { sub: "desktops" })} />
  ) : null;
  if (all) return <div data-online-desktops-all="">{notes}{rows}</div>;
  return (
    <Section id={settingsAnchorId(ONLINE_DESKTOPS_ANCHOR)} title={t("remoteClose.list")} hint={t("remoteClose.listHint")}>
      {notes}
      {view.read && !view.error && view.rows.length === 0 && <EmptyState>{t("remoteClose.none")}</EmptyState>}
      {rows}
    </Section>
  );
}

/** The anchor of 在线的桌面's sub-page (settings search lands there). */

/** 主机 › 在线的桌面: every desktop registered on the host, paged. */
export function OnlineDesktopsSubPage() {
  useScrollToSettingsAnchor();
  return <OnlineDesktopsSection all />;
}

function DesktopRow({ row, user, busy, narrowed, tellApart, onClose }: { row: OnlineClientRowView; user: string | null; busy: boolean; narrowed: boolean; tellApart: boolean; onClose(): void }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const seen = row.lastSeen ? Date.parse(row.lastSeen) : NaN;
  const app = row.appName === DESKTOP_APP_NAME || !row.appName ? t("remoteClose.appName", { version: row.appVersion || "?" }) : `${row.appName} ${row.appVersion}`.trim();
  const connected = row.connectedSince ? Date.parse(row.connectedSince) : NaN;
  const instance = t("remoteClose.instance", { id: row.instanceId.slice(0, 8) });
  const launch = Number.isFinite(connected) ? `${instance} · ${t("remoteClose.connectedSince", { when: formatAbsolute(connected / 1000) })}` : instance;
  const parts = [app, row.platform ? clientPlatformLabel(row.platform) : null, user, Number.isFinite(seen) ? t("remoteClose.lastSeen", { when: formatWhen(seen / 1000, now, locale) }) : null].filter((p): p is string => !!p);
  const hint =
    row.gate === "disabled" ? t("remoteClose.gate.disabled") : row.gate === "forbidden" ? t(narrowed ? "remoteClose.gate.scope" : "remoteClose.gate.otherUser") : row.gate === "busy" ? t("remoteClose.gate.busy") : t("remoteClose.closeHint");
  return (
    <SettingsGroup agents="none" source="host"><ListRow
      leading={<Icon name="computer" size="md" className="shrink-0 text-muted" />}
      title={
        <span className="flex min-w-0 items-center gap-1.5" data-testid="online-desktop" data-instance={row.instanceId}>
          <span className="truncate">{row.deviceName || t("remoteClose.unnamed")}</span>
          {row.self && <Tag tone="accent">{t("remoteClose.thisComputer")}</Tag>}
          {row.state !== "online" && (
            <Tag tone={row.state === "cancelled" ? "neutral" : "attention"} data-testid="online-desktop-state">
              {t(STATE_KEYS[row.state])}
            </Tag>
          )}
          {!row.allowRemoteClose && !row.self && <Tag>{t("remoteClose.offChip")}</Tag>}
        </span>
      }
      detail={<span className="block" title={tellApart ? undefined : launch}>
        <span title={Number.isFinite(seen) ? formatAbsolute(seen / 1000) : undefined}>{parts.join(" · ")}</span>
        {tellApart && <span className="mt-0.5 block" title={row.instanceId}>{launch}</span>}
      </span>}
      actions={row.self ? undefined : <Button disabled={busy || row.gate !== "ok"} title={hint} onClick={onClose}>{t("remoteClose.close")}</Button>}
    /></SettingsGroup>
  );
}
