// 协作 › 跨主机 (owner 2026-12-16: 「协作：看起来比现在强」; multi-host study v2 + Astra review): which other hosts' agents
// can reach this host's, in two lists — 我的主机 (the other hosts this desktop manages) and 其他主机 (the rest of the
// target host's records). A row opens that record's details on the sub-page (lib/peerLinksNav openPeerLinks); pairing,
// the global switch and the full list are on the sub-page 跨主机设置 (PeersPage). Model: crossHostModel.
import { Icon } from "@cutex-desktop/ui-icons";
import { useMemo, useState } from "react";
import type { PeerView } from "../../../../shared/peers";
import { EmptyState, ErrorNote, ListRow, Loading, Notice, Section, SettingsGroup, SubPageRow } from "../../components/settings/Form";
import { ReasonButton } from "../../components/ReasonButton";
import { btn } from "../../components/Button";
import { useI18n } from "../../i18n";
import { hostAccessNow, useNonOwnerHosts } from "../../lib/hostAccess";
import { hostDaemonsOf } from "../../lib/hostDaemons";
import { hostDaemon } from "../../lib/hostScope";
import { openPeerLinks } from "../../lib/peerLinksNav";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetHostId } from "../../lib/targetHost";
import { useApp } from "../../store";
import { usePeers } from "./hooks";
import { CROSS_HOST_FIRST, crossHostGroups, type ConnectedHost } from "./crossHostModel";
import { MyHostAction } from "./MyHostAction";
import { StateBadge } from "./PeerParts";
import { PolicySummary } from "./PolicySummary";

/** The sub-page with pairing, the global settings and every record. */
export const CROSS_HOST_SUB = "peers";

const openSub = (anchor?: string) => useApp.getState().openSettings("collab", { sub: CROSS_HOST_SUB, ...(anchor ? { anchor } : {}) });

/** This desktop's connected hosts with their instance ids and whether it has full control there. */
function useConnectedHosts(): { hosts: ConnectedHost[]; instanceOf(hostId: string): string | null } {
  const hosts = useApp((s) => s.hosts);
  const daemon = useApp((s) => s.daemon);
  const rawByHost = useApp((s) => s.byHost);
  // Re-read when a host's access becomes known (owner vs member).
  const access = useNonOwnerHosts();
  return useMemo(() => {
    const source = { hosts, daemon, byHost: hostDaemonsOf(rawByHost) };
    const instanceOf = (hostId: string) => {
      const d = hostDaemon(source, hostId);
      return d?.kind === "connected" ? d.instanceId ?? null : null;
    };
    const list: ConnectedHost[] = [];
    for (const view of hosts?.hosts ?? []) {
      const d = hostDaemon(source, view.id);
      if (d?.kind !== "connected") continue;
      list.push({ hostId: view.id, label: view.label, instanceId: d.instanceId ?? null, owner: hostAccessNow(view.id).isOwner });
    }
    return { hosts: list, instanceOf };
    // `access` only triggers the re-read; hostAccessNow reads the same store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosts, daemon, rawByHost, access]);
}

/** The ›: the record's details; before pairing it stays in place and says why it cannot open yet. */
function OpenButton({ reason, onOpen }: { reason: string | null; onOpen(): void }) {
  const { t } = useI18n();
  return (
    <ReasonButton reason={reason} aria-label={t("peers.open")} onClick={onOpen} className={btn({ variant: "ghost", size: "sm", icon: true })} data-cross-host-open="">
      <Icon name="forward" size="md" className="text-foreground" />
    </ReasonButton>
  );
}

/** The record's state (the row's detail line, which truncates). */
function PeerState({ peer }: { peer: PeerView }) {
  return <span className="flex min-w-0 items-center gap-2"><StateBadge peer={peer} /></span>;
}

/** What that host may do here, under the row at full width so it wraps in a narrow window (each part opens its row). */
function PeerSummary({ hostId, peer }: { hostId: string; peer: PeerView }) {
  return <div className="mt-0.5 min-w-0"><PolicySummary peer={peer} onOpen={(row) => openPeerLinks(hostId, peer.id, row)} /></div>;
}

export function CrossHostSection() {
  const hostId = useTargetHostId();
  const peers = usePeers();
  const connected = useConnectedHosts();
  const groups = useMemo(() => crossHostGroups(hostId, connected.instanceOf(hostId), connected.hosts, peers.list ?? []), [hostId, connected, peers.list]);
  return <CrossHostLists hostId={hostId} groups={groups} read={{ loading: !peers.list && !peers.unsupported && !peers.error, error: peers.error ?? null, unsupported: !!peers.unsupported }} />;
}

/** The two lists, from the model and the records' read state (rendered alone by tests). */
export function CrossHostLists({ hostId, groups, read }: { hostId: string; groups: ReturnType<typeof crossHostGroups>; read: { loading: boolean; error: string | null; unsupported: boolean } }) {
  const { t } = useI18n();
  const { loading } = read;
  const peers = read;
  // 全部 N 台 shows the rest of that group in place (the sub-page's list has only paired records; Astra review §3).
  const [allMine, setAllMine] = useState(false);
  const [allOthers, setAllOthers] = useState(false);
  // Once 我的主机 has been expanded its rows stay mounted and 收起 only hides them (Astra review of 1cf90b351 §2): a row's
  // pairing run (这两台都是我的 → its result, 重试, 恢复原来的互联设置) lives in its action and must survive 收起.
  const [keptMine, setKeptMine] = useState(false);
  const mine = allMine || keptMine ? groups.mine : groups.mine.slice(0, CROSS_HOST_FIRST);
  const mineShown = allMine ? groups.mine.length : Math.min(CROSS_HOST_FIRST, groups.mine.length);
  const mineFrame = (i: number) => (i >= mineShown ? "hidden" : i === mineShown - 1 && mine.length > mineShown ? "border-b-0" : undefined);
  const others = allOthers ? groups.others : groups.others.slice(0, CROSS_HOST_FIRST);
  // Why a row of 我的主机 has no record yet: still reading, the read failed, the host cannot pair, or not paired.
  const why = (label: string) => (loading ? t("collab.crossHost.reading") : peers.error ? t("collab.crossHost.readFailed") : peers.unsupported ? t("peers.unsupported") : t("collab.crossHost.notPairedReason", { host: label }));
  const more = (n: number, open: boolean, toggle: () => void, group: string) => n > CROSS_HOST_FIRST && (
    <button type="button" className={`${btn({ variant: "ghost", size: "sm" })} mt-1`} aria-expanded={open} data-cross-host-all={group} onClick={toggle}>
      {open ? t("collab.crossHost.fewer") : t("collab.crossHost.all", { n })}
    </button>
  );
  return (
    <>
      <Section id={settingsAnchorId("peers-mine")} title={t("collab.crossHost.mine")} info={t("collab.crossHost.mineInfo")}>
        {peers.error && <ErrorNote>{peers.error}</ErrorNote>}
        {peers.unsupported && <Notice>{t("peers.unsupported")}</Notice>}
        {groups.mine.length === 0 ? (
          <EmptyState>{t("collab.crossHost.mineEmpty")}</EmptyState>
        ) : (
          <SettingsGroup agents="access" source="host">
            {mine.map((row, i) => (
              <ListRow
                key={row.hostId}
                onOpen={row.peer ? () => openPeerLinks(hostId, row.peer!.id) : undefined}
                frame={mineFrame(i)}
                title={<span className="font-medium" data-cross-host-mine={row.hostId}>{row.label}</span>}
                below={row.peer ? <PeerSummary hostId={hostId} peer={row.peer} /> : undefined}
                detail={row.peer ? <PeerState peer={row.peer} /> : loading ? t("settings.loading") : peers.error ? t("collab.crossHost.readFailedShort") : peers.unsupported ? t("peers.unsupported") : t("collab.crossHost.notPaired")}
                actions={
                  <>
                    <MyHostAction self={hostId} other={row.hostId} label={row.label} />
                    <OpenButton reason={row.peer ? null : why(row.label)} onOpen={() => row.peer && openPeerLinks(hostId, row.peer.id)} />
                  </>
                }
              />
            ))}
          </SettingsGroup>
        )}
        {more(groups.mine.length, allMine, () => (setAllMine(!allMine), setKeptMine(true)), "mine")}
      </Section>
      <Section id={settingsAnchorId("peers-others")} title={t("collab.crossHost.others")} info={t("collab.crossHost.othersInfo")}>
        {loading ? (
          <Loading rows={2} />
        ) : peers.error || peers.unsupported ? null : groups.others.length === 0 ? (
          <EmptyState action={<button type="button" className={btn({ size: "sm" })} onClick={() => openSub("peers-pair")} data-cross-host-invite="">{t("collab.crossHost.invite")}</button>}>{t("collab.crossHost.othersEmpty")}</EmptyState>
        ) : (
          <SettingsGroup agents="access" source="host">
            {others.map((p) => (
              <ListRow
                key={p.id}
                onOpen={() => openPeerLinks(hostId, p.id)}
                title={<span className="flex min-w-0 items-baseline gap-2" data-cross-host-other={p.id}><span className="font-medium">{p.label}</span><span className="truncate text-xs text-subtle">{p.hostId}</span></span>}
                detail={<PeerState peer={p} />}
                below={<PeerSummary hostId={hostId} peer={p} />}
                actions={<OpenButton reason={null} onOpen={() => openPeerLinks(hostId, p.id)} />}
              />
            ))}
          </SettingsGroup>
        )}
        {more(groups.others.length, allOthers, () => setAllOthers(!allOthers), "others")}
        <SubPageRow title={t("collab.crossHost.settings")} summary={t("collab.crossHost.settingsSummary")} onOpen={() => openSub()} />
      </Section>
    </>
  );
}
