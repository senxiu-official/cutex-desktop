// Settings → 协作 → 共享的访问 (mention grants v1, owner 2026-11-28): a card in the security area with an entry to its
// own page (settings rule 8: a list that grows lives on a sub-page; the entry says how many are active). The page lists
// the owner's shares (roots) with a Director's / deputy's re-shares under each, who got what, who shared it, when, and
// 撤销 (medium risk: in-place armed confirm, design 013). A revoke ends it on this host at once; a peer that has not
// synced yet reads 「已在这里撤销 · 对方主机同步中」. A timeline line opens this page on its record (`grant-<id>` anchor).
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ArmedRemove, Button, EmptyState, ErrorNote, ListRow, Loading, Section, Segmented, SettingsGroup, SubPageRow } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { hostApi } from "../../lib/hostLists";
import { agentIndex } from "../../lib/agentLook";
import { localDateTime } from "../../lib/profileKind";
import { useApp } from "../../store";
import { MENTION_GRANTS_FEATURE, type Grant, type GrantPage } from "@cutex-desktop/cutex-client/mentions";
import { useMentionGrants } from "../../lib/mentionGrantStore";
import { GRANTS_ANCHOR, GRANTS_PAGE, grantAnchor } from "../../lib/mentionGrantNav";

/** The card on 协作: how many shares are active; the list is on its page. */
export function GrantsEntry() {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const supported = useTargetFeatures().has(MENTION_GRANTS_FEATURE);
  const [count, setCount] = useState<{ host: string; n: number; more: boolean } | null>(null);
  useEffect(() => {
    if (!supported) return;
    let alive = true;
    hostApi(hostId).mentionGrantList({ state: "active" }).then(answer => {
      if (alive && answer.ok) setCount({ host: hostId, n: answer.value.items.length, more: !!answer.value.nextCursor });
    }, () => {});
    return () => { alive = false; };
  }, [hostId, supported]);
  if (!supported) return null;
  const shown = count?.host === hostId ? count : null;
  return (
    <Section id={settingsAnchorId(GRANTS_ANCHOR)} title={t("mention-grants.settings.section")} hint={t("mention-grants.settings.hint")}>
      <SubPageRow effect={{ agents: "now", source: "host" }} title={t("mention-grants.settings.page")}
        summary={shown ? (shown.n ? t("mention-grants.settings.entry", { n: shown.more ? `${shown.n}+` : shown.n }) : t("mention-grants.settings.entryNone")) : undefined}
        onOpen={() => useApp.getState().openSettings(GRANTS_PAGE)} />
    </Section>
  );
}

type Filter = "active" | "all";

/** The page: roots, newest first as the host lists them, 100 a page; each root's re-shares fold out under it. */
export function GrantsPage() {
  const { t } = useI18n();
  useScrollToSettingsAnchor();
  const hostId = useTargetHostId();
  const supported = useTargetFeatures().has(MENTION_GRANTS_FEATURE);
  const [filter, setFilter] = useState<Filter>("active");
  const [page, setPage] = useState<{ host: string; filter: Filter; items: Grant[]; next: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (cursor?: string) => {
    setLoading(true); setError(null);
    try {
      const answer = await hostApi(hostId).mentionGrantList({ ...(filter === "active" ? { state: "active" as const } : {}), ...(cursor ? { cursor } : {}) });
      if (!answer.ok) { setError(answer.error.code); return; }
      setPage(old => ({ host: hostId, filter, items: cursor && old?.host === hostId && old.filter === filter ? [...old.items, ...answer.value.items] : answer.value.items, next: answer.value.nextCursor }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [hostId, filter]);
  useEffect(() => { if (supported) void load(); }, [supported, load]);
  if (!supported) return <Section><p className="py-2 text-sm text-subtle">{t("mention-grants.settings.unsupported")}</p></Section>;
  const shown = page?.host === hostId && page.filter === filter ? page : null;
  const replace = (grant: Grant) => setPage(old => old ? { ...old, items: old.items.map(g => (g.grantId === grant.grantId ? grant : g)) } : old);
  return (
    <Section id={settingsAnchorId(GRANTS_ANCHOR)} title={shown ? t(filter === "active" ? "mention-grants.settings.entry" : "mention-grants.settings.countAll", { n: shown.next ? `${shown.items.length}+` : shown.items.length }) : undefined}
      actions={<SettingsGroup navigation agents="none" source="host"><Segmented<Filter> value={filter} label={t("mention-grants.settings.page")} options={[{ value: "active", label: t("mention-grants.settings.filter.active") }, { value: "all", label: t("mention-grants.settings.filter.all") }]} onChange={setFilter} /></SettingsGroup>}>
      {error && <ErrorNote>{t("mention-grants.settings.loadFailed", { error })}</ErrorNote>}
      {!shown ? (!error && <Loading rows={3} />) : shown.items.length === 0 ? <EmptyState>{t("mention-grants.settings.empty")}</EmptyState> : (
        <div data-mention-grants-list="">
          {shown.items.map(grant => <GrantRow key={grant.grantId} hostId={hostId} grant={grant} onUpdate={replace} />)}
        </div>
      )}
      {shown?.next && <div className="py-2"><Button disabled={loading} onClick={() => void load(shown.next!)}>{t("mention-grants.settings.loadMore")}</Button></div>}
    </Section>
  );
}

/** A grant's names: the recipient agent, the resource (an agent, or an artifact's name and version). */
function useGrantNames(grant: Grant): { recipient: string; resource: string; issuer: string | null } {
  const index = useApp(agentIndex);
  const labels = useMentionGrants(s => s.labels);
  const name = (sessionId: string) => {
    const entry = index.get(sessionId);
    return entry?.session.displayName || entry?.session.formalAgentName || sessionId;
  };
  const artifact = useArtifactName(grant.resource.kind === "artifact" ? grant.resource.hostId : null, grant.resource.kind === "artifact" ? grant.resource.artifactId : null);
  const resource = grant.resource.kind === "agent" ? name(grant.resource.agent.sessionId)
    : artifact ? `${artifact} v${grant.resource.version}` : labels[`artifact:${grant.resource.hostId}/${grant.resource.artifactId}@${grant.resource.version}`] ?? `${grant.resource.artifactId.slice(0, 11)}… v${grant.resource.version}`;
  return { recipient: name(grant.recipient.sessionId), resource, issuer: grant.issuer.kind === "agent" ? name(grant.issuer.agent.sessionId) : null };
}

/** An artifact's name on its host (read once per artifact). */
const artifactNames = new Map<string, Promise<string | null>>();
function useArtifactName(hostId: string | null, artifactId: string | null): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!hostId || !artifactId) return;
    const key = `${hostId}\n${artifactId}`;
    let read = artifactNames.get(key);
    if (!read) { read = hostApi(hostId).artifactStoreGet(artifactId).then(d => d?.artifact.name ?? null, () => null); artifactNames.set(key, read); }
    let alive = true;
    void read.then(n => { if (alive) setName(n); });
    return () => { alive = false; };
  }, [hostId, artifactId]);
  return name;
}

function levelKey(grant: Grant): MessageKey {
  if (grant.resource.kind === "artifact") return "mention-grants.level.view";
  return grant.rights.includes("delegate") ? "mention-grants.level.delegate" : grant.rights.includes("message") ? "mention-grants.level.message" : "mention-grants.level.view";
}

function GrantRow({ hostId, grant, onUpdate, child = false }: { hostId: string; grant: Grant; onUpdate(grant: Grant): void; child?: boolean }) {
  const { t } = useI18n();
  const names = useGrantNames(grant);
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<GrantPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingPeers, setPendingPeers] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || children) return;
    hostApi(hostId).mentionGrantList({ parentId: grant.grantId }).then(answer => { if (answer.ok) setChildren(answer.value); else setError(answer.error.code); }, e => setError(String(e)));
  }, [open, children, hostId, grant.grantId]);
  const revoke = async () => {
    setBusy(true); setError(null);
    try {
      const answer = await hostApi(hostId).mentionGrantRevoke(grant.grantId, { actionId: `revoke:${grant.grantId}:${grant.revision}`, expectedRevision: grant.revision });
      if (answer.ok) { setPendingPeers(answer.value.pendingPeers); onUpdate(answer.value.grant); setChildren(null); }
      else if (answer.error.code === "staleRevision") {
        setError(t("mention-grants.settings.revokeStale"));
        const fresh = await hostApi(hostId).mentionGrantGet(grant.grantId);
        if (fresh.ok) onUpdate(fresh.value);
      } else setError(t("mention-grants.settings.revokeFailed", { error: answer.error.code }));
    } catch (e) {
      setError(t("mention-grants.settings.revokeFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally { setBusy(false); }
  };
  const ended = grant.state === "revoked" || grant.state === "expired";
  const when = [
    t("mention-grants.settings.created", { time: localDateTime(grant.createdAt) }),
    grant.revokedAt ? t("mention-grants.settings.revokedAt", { time: localDateTime(grant.revokedAt) })
      : grant.expiresAt ? t("mention-grants.settings.expires", { time: localDateTime(grant.expiresAt) }) : t("mention-grants.settings.untilRevoked"),
  ].join(" · ");
  const syncing = grant.state === "revoked" && (grant.sync === "pending" || pendingPeers > 0);
  return (
    <div id={settingsAnchorId(grantAnchor(grant.grantId))} data-grant-row={grant.grantId} className={child ? "ml-6" : ""}>
      <ListRow
        leading={!child && grant.childCount > 0 ? (
          <button type="button" aria-expanded={open} aria-label={t("mention-grants.settings.children", { n: grant.childCount })} onClick={() => setOpen(v => !v)} className="text-subtle hover:text-foreground">
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : undefined}
        title={<span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate">{names.resource}</span>
          <span className="shrink-0 rounded bg-surface-2 px-1.5 py-px text-xs text-muted">{t(levelKey(grant))}</span>
          <span className="truncate text-xs text-subtle">{t("mention-grants.settings.to", { recipient: names.recipient })}</span>
        </span>}
        detail={<>
          {names.issuer ? t("mention-grants.settings.byAgent", { name: names.issuer }) : t("mention-grants.settings.byOwner")}
          {" · "}{when}
          {" · "}<span className={ended ? "text-subtle" : grant.state === "pending" ? "text-warn" : ""}>{syncing ? t("mention-grants.settings.revokedSyncPending") : t(`mention-grants.settings.state.${grant.state}` as MessageKey)}</span>
          {!child && grant.childCount > 0 && <>{" · "}{t("mention-grants.settings.children", { n: grant.childCount })}</>}
        </>}
        // Rule 5: every row has 撤销 in the same place; an ended grant keeps it, disabled with why.
        actions={<SettingsGroup agents="now" source="host"><ArmedRemove label={t("mention-grants.settings.revoke")} armedLabel={t("mention-grants.settings.revokeArmed")}
          title={ended ? t(`mention-grants.settings.state.${grant.state}` as MessageKey) : t(child ? "mention-grants.settings.revokeChildTitle" : "mention-grants.settings.revokeTitle")}
          disabled={ended || busy} onRemove={() => void revoke()} /></SettingsGroup>}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {open && (children ? children.items.map(c => <GrantRow key={c.grantId} hostId={hostId} grant={c} child onUpdate={next => setChildren(old => old ? { ...old, items: old.items.map(g => (g.grantId === next.grantId ? next : g)) } : old)} />) : <div className="ml-6"><Loading rows={1} /></div>)}
    </div>
  );
}
