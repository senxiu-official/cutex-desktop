// 跨主机同步 (owner 2026-11-26; cutex r297): Settings → 浏览器 → 浏览器身份 → one row per connected host with its
// state (已同步 / 同步中 / 达到上限 / 关闭 …), the last sync and its own switch; hosts without the feature say why
// instead. Above them: identities another host deleted whose logins / site data / passwords / history are still on
// this computer — 清除 (main checks the owner's click and the item) or 暂不 (folds the question for now).
// Long lists (owner 2026-12-19, docs/ui/long-list.md §0): the card shows five hosts (needing attention first, then by
// name) and 「全部（M）›」 to the sub-page, which lists them all, paged.
import { useState } from "react";
import { create } from "zustand";
import { useI18n, type MessageKey } from "../../i18n";
import { Banner, EmptyState, ListRow, Section, SettingsGroup, Toggle } from "../../components/settings/Form";
import { ListPreview } from "../../components/ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";
import { ListPager } from "../../components/ListPager";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { failedAway, useUnreadLines, type FailedAwayNote } from "../../lib/failedAway";
import { FailedAwayLines, FailedAwayNotes } from "../../components/FailedAwayNotes";
import { byName } from "../../lib/longList";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { useApp } from "../../store";
import { settingsAnchorId } from "../../lib/settingsNav";
import { hostLabel } from "../../lib/stopIdle";
import type { BrowserIdentityCleanup, BrowserIdentitySyncHost } from "../../../../shared/browserIdentity";
import { confirmIdentityCleanup, setHostSync, useBrowserIdentities, useCleanupLater } from "./identities";
import { IdentityBadge } from "./IdentityBadge";

/** Hosts whose switch failed (by host id), shared by the card and 全部 so a failure off screen is named above the list
 *  (lib/failedAway; review 5d2720432: every card with row writes). Cleared by the next switch or by closing the note. */
const useSyncFailures = create<{ failed: Readonly<Record<string, true>>; pending: Readonly<Record<string, number>> }>(() => ({ failed: {}, pending: {} }));
const setSyncFailed = (hostId: string, on: boolean) => useSyncFailures.setState((s) => {
  const failed = { ...s.failed };
  if (on) failed[hostId] = true;
  else delete failed[hostId];
  return { failed };
});

/** One switch request per host at a time, shared by the card and 全部 (review 9585655f1 P2-2): while it waits the host's
 *  switch stays disabled wherever it is drawn (leaving and coming back included); its result is written only while it is
 *  still the host's latest request (by number), so a late reply never puts a failure over a newer result. */
let syncRequests = 0;
function switchHostSync(hostId: string, on: boolean): void {
  if (useSyncFailures.getState().pending[hostId] !== undefined) return;
  const n = ++syncRequests;
  useSyncFailures.setState((s) => ({ pending: { ...s.pending, [hostId]: n } }));
  setSyncFailed(hostId, false);
  const settle = (failed: boolean) => {
    if (useSyncFailures.getState().pending[hostId] !== n) return; // a later request owns this host now
    useSyncFailures.setState((s) => {
      const pending = { ...s.pending };
      delete pending[hostId];
      return { pending };
    });
    if (failed) setSyncFailed(hostId, true);
  };
  void setHostSync(hostId, on).then(() => settle(false), () => settle(true));
}

/** The failures of `rows` (the hosts drawn) not readable where they are, as notes above the list. */
function useSyncNotes(rows: readonly BrowserIdentitySyncHost[]): FailedAwayNote[] {
  const { t } = useI18n();
  const failed = useSyncFailures((s) => s.failed);
  const unread = useUnreadLines(Object.keys(failed), "data-browser-sync-failed");
  return failedAway(Object.keys(failed).map((id) => [id, true] as const), new Set(rows.map((h) => h.hostId)), unread).map(([id]) => ({
    id, name: t("list.failedNamed", { name: hostLabel(id) }), text: t("browser.sync.failed"), dismiss: t("list.dismiss"), onDismiss: () => setSyncFailed(id, false),
  }));
}
const AWAY = "data-browser-sync-failed-away";

/** States with an on / off switch (the others have nothing to switch yet or cannot). */
const SWITCHABLE = new Set<BrowserIdentitySyncHost["state"]>(["synced", "syncing", "limit", "off", "error", "alone"]);

/** A host whose sync needs the owner (failed, at the limit). */
const needsAttention = (host: BrowserIdentitySyncHost) => host.state === "error" || host.state === "limit";
const byHostName = byName<BrowserIdentitySyncHost>((h) => hostLabel(h.hostId));
/** The translation key of a sync state (one place spells the template). */
const syncStateKey = (state: BrowserIdentitySyncHost["state"]) => `browser.sync.state.${state}` as MessageKey;

/** The card's five: hosts needing attention first, then by name. */
export function syncCardHosts(hosts: readonly BrowserIdentitySyncHost[]): BrowserIdentitySyncHost[] {
  return [...hosts].sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || byHostName(a, b)).slice(0, ON_PAGE);
}

export function BrowserIdentitySyncSection() {
  const { t } = useI18n();
  const sync = useBrowserIdentities((s) => s.sync);
  if (!sync) return null;
  const shown = syncCardHosts(sync.hosts);
  const attention = sync.hosts.filter(needsAttention).length;
  return <SyncCard hosts={sync.hosts} shown={shown} attention={attention} cleanups={sync.cleanups} />;
}

function SyncCard({ hosts, shown, attention, cleanups }: { hosts: readonly BrowserIdentitySyncHost[]; shown: BrowserIdentitySyncHost[]; attention: number; cleanups: readonly BrowserIdentityCleanup[] }) {
  const { t } = useI18n();
  const notes = useSyncNotes(shown);
  const sync = { hosts, cleanups };
  return (
    <Section id={settingsAnchorId("browser-identity-sync")} title={t("browser.sync.title")} hint={t("browser.sync.hint")}>
      {sync.cleanups.length > 0 && <div className="mb-2 flex flex-col gap-2" data-browser-sync-cleanups>{sync.cleanups.map((c) => <CleanupItem key={`${c.identityId}:${c.deletionRevision}`} item={c} />)}</div>}
      <SettingsGroup agents="none" source="local"><div data-browser-sync-hosts={sync.hosts.length}>
        {sync.hosts.length === 0 ? <EmptyState>{t("browser.sync.noHosts")}</EmptyState> : (
          <ListPreview total={sync.hosts.length} shown={shown.length} effect={{ agents: "none", source: "local" }} basis={t("list.basis.attentionThenName")} none={t("browser.sync.noHosts")}
            summary={attention ? t("browser.sync.summaryAttention", { n: sync.hosts.length, bad: attention }) : t("browser.sync.summary", { n: sync.hosts.length })}
            // The notes stick within the rows and stop above 「全部」 (review 1803b20c1 P3).
            head={<FailedAwayNotes notes={notes} attr={AWAY} />} onAll={() => useApp.getState().openSettings("browser", { sub: "sync" })}>
            {shown.map((host) => <SyncHostRow key={host.hostId} host={host} />)}
          </ListPreview>
        )}
      </div></SettingsGroup>
    </Section>
  );
}

/** 浏览器 → 跨主机同步: every connected host, by name, paged (owner 2026-12-19). */
export function BrowserSyncSubPage() {
  const { t } = useI18n();
  useScrollToSettingsAnchor();
  const sync = useBrowserIdentities((s) => s.sync);
  const hosts = sync?.hosts ?? [];
  const list = usePagedList(hosts, { id: "browser.syncHosts", compare: byHostName, text: (h) => [hostLabel(h.hostId), t(syncStateKey(h.state))] });
  const notes = useSyncNotes(list.rows);
  if (!sync) return null;
  return (
    <SettingsGroup agents="none" source="local">
      <ListSubPage id={settingsAnchorId("browser-identity-sync-all")} query={list.query} onQuery={list.setQuery} placeholder={t("browser.sync.filter")}
        order={t("list.order.name")} view={list.view} notice={notes.length ? <FailedAwayLines notes={notes} attr={AWAY} /> : undefined}
        empty={list.matched.length ? undefined : <ListSubPageEmpty filtered={!!list.query.trim()}>{t("browser.sync.noHosts")}</ListSubPageEmpty>}
        pager={<ListPager list={list} />}>
        <div data-browser-sync-hosts-all={list.matched.length}>{list.rows.map((host) => <SyncHostRow key={host.hostId} host={host} />)}</div>
      </ListSubPage>
    </SettingsGroup>
  );
}

function SyncHostRow({ host }: { host: BrowserIdentitySyncHost }) {
  const { t, locale } = useI18n();
  const busy = useSyncFailures((s) => s.pending[host.hostId] !== undefined);
  const error = useSyncFailures((s) => !!s.failed[host.hostId]);
  const status = t(syncStateKey(host.state));
  const last = host.lastSyncAt ? t("browser.sync.last", { time: new Date(host.lastSyncAt).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) }) : null;
  const detail = [status, last, error ? t("browser.sync.failed") : null].filter(Boolean).join(" · ");
  const toggle = (on: boolean) => switchHostSync(host.hostId, on);
  return (
    <div data-browser-sync-host={host.hostId} data-browser-sync-state={host.state} data-browser-sync-failed={error ? host.hostId : undefined}>
      <ListRow title={hostLabel(host.hostId)} detail={<span className={host.state === "error" || host.state === "limit" ? "text-warn" : undefined}>{detail}</span>}
        actions={SWITCHABLE.has(host.state) ? <Toggle checked={host.state !== "off"} disabled={busy} label={t("browser.sync.switch", { host: hostLabel(host.hostId) })} onChange={toggle} /> : undefined} />
    </div>
  );
}

function CleanupItem({ item }: { item: BrowserIdentityCleanup }) {
  const { t, locale } = useI18n();
  const later = useCleanupLater((s) => s.keys.has(`${item.identityId}:${item.deletionRevision}`));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clear = () => {
    setBusy(true); setError(null);
    void confirmIdentityCleanup(item.identityId, item.deletionRevision)
      .catch((e: unknown) => setError(String(e instanceof Error ? e.message : e).includes("owner_gesture_required") ? t("browser.sync.cleanup.again") : t("browser.sync.cleanup.failed")))
      .finally(() => setBusy(false));
  };
  const view = { id: item.identityId, name: item.name, color: item.color, initial: [...item.name][0] ?? "?", isDefault: false };
  const actions = (
    <span className="flex shrink-0 items-center gap-1.5">
      <button type="button" data-browser-sync-cleanup-clear disabled={busy} onClick={clear}
        className="rounded-md border border-danger/40 px-2.5 py-1 text-xs text-danger hover:bg-danger/10 disabled:opacity-50">{t("browser.sync.cleanup.clear")}</button>
      {!later && <button type="button" data-browser-sync-cleanup-later disabled={busy} onClick={() => useCleanupLater.getState().later(`${item.identityId}:${item.deletionRevision}`)}
        className="rounded-md px-2.5 py-1 text-xs text-muted hover:bg-hover hover:text-foreground disabled:opacity-50">{t("browser.sync.cleanup.later")}</button>}
    </span>
  );
  return (
    <Banner tone={later ? "info" : "warn"} icon={<IdentityBadge view={view} size={18} />} actions={actions} attrs={{ "data-browser-sync-cleanup": item.identityId, role: later ? undefined : "alert" }}>
      <span className="text-sm">{t(later ? "browser.sync.cleanup.pending" : "browser.sync.cleanup.ask", { name: item.name })}</span>
      {item.hosts.length > 0 && <span className="block text-xs text-subtle">{t("browser.sync.cleanup.hosts", { hosts: item.hosts.map(hostLabel).join(locale.startsWith("zh") ? "、" : ", ") })}</span>}
      {error && <span className="block text-xs text-danger">{error}</span>}
    </Banner>
  );
}
