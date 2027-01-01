// Settings → 用户 → 对端主机 (docs/research/identity-settings-review-20261015.md §4.2): every cutex host
// paired through 互联 (cutex `peers-v2`), flat, with the user it belongs to — its delegations run with
// that user's grant (a select rebinds it: `PUT /v2/users/peer-bindings/{id}`). Pairing, policy and
// removal stay on 互联 (linked). Only on a host with `peers-v2`. A user's 「1 个对端主机」 narrows it to
// that user (显示全部 widens it again).
import { useState } from "react";
import { Network } from "lucide-react";
import type { UsersList } from "../../../../shared/users";
import { ListPreview } from "../../components/ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";
import { ListPager } from "../../components/ListPager";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { byName } from "../../lib/longList";
import { EmptyState, ErrorNote, ListRow, Section, Select, SettingsGroup, TextLink } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetApi } from "../../lib/targetHost";
import { useApp } from "../../store";
import { PEERS_ANCHOR, userOptions, type Write } from "./shared";

/** cutex peer states with words (the 互联 module's `peers.state.*`). */
const PEER_STATES: ReadonlySet<string> = new Set(["pending", "online", "unreachable", "credentialRejected", "identityChanged", "versionMismatch", "disabled", "removedByPeer"]);

type UserPeerBinding = UsersList["peers"][number];
const peerByName = byName<UserPeerBinding>((p) => p.label);

/** Long lists batch 2 (owner 2026-12-19, docs/ui/long-list.md §0): five hosts by name and 「全部（M）›」, which shows them
 *  all in place (filter + pages, 返回) — this card is already on a sub-page. */
export function PeersSection({ list, write, userId, onAll }: { list: UsersList; write: Write; userId: string | null; onAll(): void }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const [error, setError] = useState<string | null>(null);
  const users = userOptions(list.users);
  const openPeers = () => useApp.getState().openSettings("collab", { sub: "peers", anchor: "peers-list" });
  const peers = [...(userId ? list.peers.filter((p) => p.userId === userId) : list.peers)].sort(peerByName);
  const [all, setAll] = useState(false);
  const stateText = (status: string) => (PEER_STATES.has(status) ? t(`peers.state.${status}` as MessageKey) : status);
  const userName = (id: string) => users.find((u) => u.value === id)?.label;
  const paged = usePagedList(peers, { id: "users.peers", text: (peer) => [peer.label, peer.hostId, stateText(peer.status), userName(peer.userId)] });
  const row = (peer: UserPeerBinding) => (
    <SettingsGroup agents="access" source="host" key={peer.peerId}><ListRow
      leading={<Network size={15} className="shrink-0 text-subtle" />}
      title={peer.label}
      detail={`${peer.hostId} · ${stateText(peer.status)}`}
      actions={<Select<string> value={peer.userId} options={users} label={t("users.rebind")} width="w-36" onChange={(to) => void write(() => api.bindUserPeer(peer.peerId, to), setError)} />}
    /></SettingsGroup>
  );
  return (
    <Section id={settingsAnchorId(PEERS_ANCHOR)} title={t("users.peers")} hint={t("users.peers.hint")} actions={
        <>
          {all && <TextLink onClick={() => setAll(false)}>{t("settings.back")}</TextLink>}
          {userId && (
            <button type="button" className="text-xs text-accent hover:underline" onClick={onAll}>
              {t("users.peers.showAll")}
            </button>
          )}
          <TextLink onClick={openPeers}>{t("users.peers.manage")}</TextLink>
        </>
      }
    >
      {error && <ErrorNote>{error}</ErrorNote>}
      {peers.length === 0 && <EmptyState>{t("users.noPeers")}</EmptyState>}
      {peers.length > 0 && all && (
          <ListSubPage id={settingsAnchorId("users-peers-all")} query={paged.query} onQuery={paged.setQuery} placeholder={t("users.peers.filter")}
            order={t("list.order.name")} view={paged.view}
            empty={paged.matched.length ? undefined : <ListSubPageEmpty filtered={!!paged.query.trim()}>{t("users.peers")}</ListSubPageEmpty>}
            pager={<ListPager list={paged} />}>
            {paged.rows.map(row)}
          </ListSubPage>
      )}
      {peers.length > 0 && !all && (
        <ListPreview total={peers.length} shown={Math.min(peers.length, ON_PAGE)} effect={{ agents: "access", source: "host" }} basis={t("list.basis.name")} none={t("users.noPeers")}
          summary={t("users.peers.summary", { n: peers.length })} onAll={() => setAll(true)}>
          {peers.slice(0, ON_PAGE).map(row)}
        </ListPreview>
      )}
    </Section>
  );
}
