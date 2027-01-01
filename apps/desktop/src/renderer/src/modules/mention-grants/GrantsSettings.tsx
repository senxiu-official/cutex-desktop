// Settings → 协作 → 共享的访问 (mention grants v1, owner 2026-11-28): a card in the security area with an entry to its
// own page (settings rule 8: a list that grows lives on a sub-page; the entry says how many are active). The page lists
// the owner's shares (roots) with a Director's / deputy's re-shares under each, who got what, who shared it, when, and
// 撤销 (medium risk: in-place armed confirm, design 013). A revoke ends it on this host at once; a peer that has not
// synced yet reads 「已在这里撤销 · 对方主机同步中」. A timeline line opens this page on its record (`grant-<id>` anchor).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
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
import { changeGrantInConversation } from "../../lib/mentionGrantLongTerm";
import { inViewScope } from "../../lib/scopedAgentOpen";
import { byNewest } from "../../lib/longList";
import { usePagedList } from "../../lib/listPages";
import { GRANT_PAGE_MAX, useHostPager } from "../../lib/hostListPages";
import { useRowFailures, type RowFailure } from "../../lib/failedAway";
import { FailedAwayLines } from "../../components/FailedAwayNotes";
import { useOwnerDocument } from "../../lib/ownerContext";
import { FilterNone } from "../../components/LongListBar";
import { HostListPager } from "../../components/ListPager";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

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
/** The host's answers that say the record is not there (cutex-client mentions/grants: grantNotFound). */
const NOT_FOUND: ReadonlySet<string> = new Set(["grantNotFound", "notFound"]);
/**
 * A record a link opened, being found (`key`: this opening). `root`: a re-share's root; `missing`: not on this host;
 * `stopped`: a read failed (`failed`: why, when the bar says it; else the list's own error says it).
 */
type Target = { id: string; key: string; root?: string; missing?: boolean; stopped?: boolean; failed?: string };

/**
 * The page: roots, newest first as the host lists them; each root's re-shares fold out under it. The list is the page
 * (长列表 batch 1, docs/ui/long-list.md §3): the filter bar on top, the host's pages kept and paged at the bottom.
 */
export function GrantsPage() {
  const { t } = useI18n();
  useScrollToSettingsAnchor();
  const hostId = useTargetHostId();
  const supported = useTargetFeatures().has(MENTION_GRANTS_FEATURE);
  const [filter, setFilter] = useState<Filter>("active");
  const [page, setPage] = useState<{ host: string; filter: Filter; items: Grant[]; next: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Only the latest read answers (review 4157ce3b3 P2-4): a next page asked for under 有效 that comes back after 全部
  // was chosen (or another host) is dropped, as is its error and its end of loading.
  const reads = useRef(0);
  /** The page the last read asked for (重试 reads it again). */
  const lastCursor = useRef<string | undefined>(undefined);
  /** True when the read answered and added rows (lib/hostListPages: only then does 下一页 move). */
  const load = useCallback(async (cursor?: string): Promise<boolean> => {
    const mine = ++reads.current;
    lastCursor.current = cursor;
    setLoading(true); setError(null);
    try {
      const answer = await hostApi(hostId).mentionGrantList({ ...(filter === "active" ? { state: "active" as const } : {}), ...(cursor ? { cursor } : {}) });
      if (mine !== reads.current) return false;
      if (!answer.ok) { setError(answer.error.code); return false; }
      // A batch the host gives again adds nothing (review c04570503 P3): rows are kept once, by id.
      let added = answer.value.items.length;
      setPage(old => {
        if (!(cursor && old?.host === hostId && old.filter === filter)) return { host: hostId, filter, items: answer.value.items, next: answer.value.nextCursor };
        const seen = new Set(old.items.map(g => g.grantId));
        const fresh = answer.value.items.filter(g => !seen.has(g.grantId));
        added = fresh.length;
        return { ...old, items: [...old.items, ...fresh], next: answer.value.nextCursor };
      });
      return added > 0;
    } catch (e) {
      if (mine === reads.current) setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally { if (mine === reads.current) setLoading(false); }
  }, [hostId, filter]);
  useEffect(() => { if (supported) void load(); }, [supported, load]);
  const shown = page?.host === hostId && page.filter === filter ? page : null;
  // A record a link opened (the timeline's line: `grant-<id>`, review 4157ce3b3 P2-3), once per opening: found among the
  // rows read — under 全部 when 有效 does not hold it, reading the host's next pages while it is not read yet; a re-share
  // folds out under its root. Its page is shown (a filter hiding it is cleared) and it is scrolled to once its row is
  // drawn. A read that fails, a cursor the host gives again, or no such record ends it (review f9c359c46 P2-1, P2-2):
  // never the same cursor read again by itself; 重试 goes on.
  const focus = useApp(s => s.settingsFocus?.anchor);
  const opened = useRef(0);
  const [target, setTarget] = useState<Target | null>(null);
  /** The host cursors this finding has read (one finding = one key). */
  const tried = useRef<{ key: string; cursors: Set<string> }>({ key: "", cursors: new Set() });
  useEffect(() => {
    const id = focus?.startsWith("grant-") ? focus.slice("grant-".length) : null;
    if (!id) return;
    setTarget({ id, key: `${id}:${++opened.current}` });
    useApp.setState({ settingsFocus: null });
  }, [focus]);
  const rootId = target?.root ?? target?.id;
  const finding = !!target && !target.missing && !target.stopped;
  // 长列表 (docs/ui/long-list.md): shares are events — newest first; a filter over what is loaded (the host pages) on the
  // names a row shows: who got it, what, who shared it.
  const index = useApp(agentIndex);
  const labels = useMentionGrants(s => s.labels);
  const list = usePagedList(shown?.items ?? [], { id: "mention-grants.list", scope: filter, compare: byNewest(g => g.createdAt), text: g => grantText(t, g, index, labels),
    reveal: finding ? (g => g.grantId === rootId) : undefined, revealKey: finding ? target!.key : null });
  const pager = useHostPager(list, { more: !!shown?.next, loading, loadMore: () => load(shown?.next ?? undefined), max: GRANT_PAGE_MAX, source: hostId });
  useEffect(() => {
    if (!target || !finding || !shown || loading) return;
    if (shown.items.some(g => g.grantId === rootId)) return;
    if (filter === "active") { setFilter("all"); return; }
    // The last read failed (a refusal, a throw): stop here; the error and its 重试 stay.
    if (error) { setTarget({ ...target, stopped: true }); return; }
    if (shown.next) {
      if (tried.current.key !== target.key) tried.current = { key: target.key, cursors: new Set() };
      // The host gave back a cursor already read: no progress, so not found.
      if (tried.current.cursors.has(shown.next)) { setTarget({ ...target, missing: true }); return; }
      tried.current.cursors.add(shown.next);
      void load(shown.next);
      return;
    }
    if (target.root) { setTarget({ ...target, missing: true }); return; }
    // Not a root read here: a re-share names its root.
    let alive = true;
    void hostApi(hostId).mentionGrantGet(target.id).then(answer => {
      if (!alive) return;
      const parent = answer.ok ? answer.value.parentId : null;
      setTarget(now => now?.key !== target.key ? now
        : parent ? { ...now, root: parent, key: `${now.key}:root` }
        // The host's "no such grant" (grantNotFound; review c04570503 P2-2) is not found, not a failed read.
        : answer.ok || NOT_FOUND.has(answer.error.code) ? { ...now, missing: true }
        : { ...now, stopped: true, failed: answer.error.code });
    }, e => { if (alive) setTarget(now => (now?.key === target.key ? { ...now, stopped: true, failed: e instanceof Error ? e.message : String(e) } : now)); });
    return () => { alive = false; };
  }, [target, shown, loading, filter, error]); // eslint-disable-line react-hooks/exhaustive-deps -- follows the reads
  const doc = useOwnerDocument();
  const fails = useRowFailures("data-grant-failed");
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set());
  // Scrolled to once its row is drawn, however long its read took (no fixed wait).
  useEffect(() => {
    if (!target || !finding || !mounted.has(target.id)) return;
    doc.getElementById(settingsAnchorId(grantAnchor(target.id)))?.scrollIntoView?.({ block: "center" });
    setTarget(now => (now?.key === target.key ? null : now));
  }, [mounted, target]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A re-share's root says how its finding ended. */
  const located = useCallback((key: string, end: { missing: true } | { failed: string }) => setTarget(now => (now?.key !== key ? now : "missing" in end ? { ...now, missing: true } : { ...now, stopped: true, failed: end.failed })), []);
  /** 重试: the failed read again, and a finding it stopped goes on (a new key: its cursors and rows are read afresh). */
  const retry = () => {
    if (error) void load(lastCursor.current);
    setTarget(now => (now?.stopped ? { id: now.id, ...(now.root ? { root: now.root } : {}), key: `${now.id}:${++opened.current}` } : now));
  };
  const rowFails = { set: fails.set, line: fails.line, mounted: useCallback((id: string, on: boolean) => setMounted(now => (now.has(id) === on ? now : on ? new Set([...now, id]) : new Set([...now].filter(k => k !== id)))), []) };
  const resolving = useArtifactNamesFor(shown?.items ?? []) && !!list.query.trim();
  if (!supported) return <Section><p className="py-2 text-sm text-subtle">{t("mention-grants.settings.unsupported")}</p></Section>;
  const replace = (grant: Grant) => setPage(old => old ? { ...old, items: old.items.map(g => (g.grantId === grant.grantId ? grant : g)) } : old);
  const loadedOnly = !!shown?.next;
  const filtered = !!list.query.trim();
  // 「仅筛选已加载的条目」 while a filter covers only the pages read so far.
  const loadedNote = filtered && loadedOnly && <p className="py-1.5 text-xs text-subtle" data-list-loaded-only="">{t("list.loadedOnly")}</p>;
  // A row's 撤销 failure not readable where it is (another page, scrolled away): the bar's lines (lib/failedAway).
  const away = fails.notes(mounted);
  const dismiss = <button type="button" className="shrink-0 text-subtle hover:text-foreground" aria-label={t("list.dismiss")} title={t("list.dismiss")} onClick={() => setTarget(null)}><Icon name="close" size="xs" /></button>;
  const retryButton = <Button onClick={retry}>{t("hostAction.retry")}</Button>;
  // A read that failed while rows are shown is said in the list's bar (it stays in view), with 重试.
  const notice = (away.length || target?.missing || target?.failed || (error && shown)) ? <>
    {error && shown && <span className="flex items-center gap-1.5" data-grant-read-failed="">
      <span className="min-w-0 flex-1">{t("mention-grants.settings.loadFailed", { error })}</span>{retryButton}
    </span>}
    {target?.failed && <span className="flex items-center gap-1.5" data-grant-link-failed={target.id}>
      <span className="min-w-0 flex-1">{t("mention-grants.settings.linkFailed", { error: target.failed })}</span>{retryButton}{dismiss}
    </span>}
    {target?.missing && <span className="flex items-center gap-1.5" data-grant-link-missing={target.id}>
      <span className="min-w-0">{t("mention-grants.settings.linkMissing")}</span>{dismiss}
    </span>}
    {away.length > 0 && <FailedAwayLines notes={away} attr="data-grant-failed-away" />}
  </> : undefined;
  return (
    <div id={settingsAnchorId(GRANTS_ANCHOR)} data-mention-grants-page="">
      <div className="flex flex-wrap items-center gap-3 pb-1">
        <h2 className="min-w-0 flex-1 text-sm font-medium" data-mention-grants-count="">{shown ? t(filter === "active" ? "mention-grants.settings.entry" : "mention-grants.settings.countAll", { n: shown.next ? `${shown.items.length}+` : shown.items.length }) : null}</h2>
        <SettingsGroup navigation agents="none" source="host"><Segmented<Filter> value={filter} label={t("mention-grants.settings.page")} options={[{ value: "active", label: t("mention-grants.settings.filter.active") }, { value: "all", label: t("mention-grants.settings.filter.all") }]} onChange={setFilter} /></SettingsGroup>
      </div>
      {error && !shown && <div className="flex items-center gap-2" data-grant-read-failed=""><div className="min-w-0 flex-1"><ErrorNote>{t("mention-grants.settings.loadFailed", { error })}</ErrorNote></div>{retryButton}</div>}
      {!shown ? (!error && <Loading rows={3} />) : (
        <div data-mention-grants-list="">
          <ListSubPage query={list.query} onQuery={list.setQuery} order={t("list.order.newest")} view={list.view} notice={notice}
            placeholder={loadedOnly ? t("list.loadedOnly") : undefined}
            // Still reading names (review 71e1792b0): said while it lasts, beside the rows that already match.
            empty={list.matched.length ? undefined : <>{loadedNote}{resolving ? <FilterNone resolving /> : <ListSubPageEmpty filtered={filtered && shown.items.length > 0} loadedOnly={loadedOnly}>{t("mention-grants.settings.empty")}</ListSubPageEmpty>}</>}
            pager={<HostListPager {...pager} />}>
            {loadedNote}
            {resolving && <FilterNone resolving />}
            {list.rows.map(grant => <GrantRow key={grant.grantId} hostId={hostId} grant={grant} onUpdate={replace} fails={rowFails} openFor={finding && target!.root === grant.grantId ? { id: target!.id, key: target!.key } : null} onLocated={located}
              resume={target?.stopped && !target.missing && target.root === grant.grantId ? retry : undefined} />)}
          </ListSubPage>
        </div>
      )}
    </div>
  );
}

/**
 * A grant's state as its row says it (有效 / 确认中 / 已过期 / 已撤销, or 已撤销 still syncing to the other host). The row
 * passes what it heard back from its own 撤销; the filter has only the grant.
 */
function grantStateText(t: T, grant: Grant, pendingPeers = 0): string {
  if (grant.state === "revoked" && (grant.sync === "pending" || pendingPeers > 0)) return t("mention-grants.settings.revokedSyncPending");
  return stateWord(t, grant.state);
}
const stateWord = (t: T, state: Grant["state"]): string => t(`mention-grants.settings.state.${state}` as MessageKey);

/** What the filter matches on a grant: the names and words its row shows (an artifact by its known label, else its id). */
function grantText(t: T, grant: Grant, index: ReturnType<typeof agentIndex>, labels: Readonly<Record<string, string>>): string[] {
  const name = (sessionId: string) => {
    const entry = index.get(sessionId);
    return entry?.session.displayName || entry?.session.formalAgentName || sessionId;
  };
  const resource = grant.resource.kind === "agent" ? [name(grant.resource.agent.sessionId)]
    : [labels[`artifact:${grant.resource.hostId}/${grant.resource.artifactId}@${grant.resource.version}`] ?? "", grant.resource.artifactId, artifactNameCache.get(artifactKey(grant.resource.hostId, grant.resource.artifactId)) ?? ""];
  return [name(grant.recipient.sessionId), ...resource, grant.issuer.kind === "agent" ? name(grant.issuer.agent.sessionId) : "", grantStateText(t, grant), t(levelKey(grant))];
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
const artifactNameCache = new Map<string, string>();
/** Reads that finished (with a name or without one). */
const artifactNameSettled = new Set<string>();
// Keys are JSON (review 7d2b22e99 P2: no id is split on a separator it may hold).
const artifactKey = (hostId: string, artifactId: string) => JSON.stringify([hostId, artifactId]);
function readArtifactName(hostId: string, artifactId: string): Promise<string | null> {
  const key = artifactKey(hostId, artifactId);
  let read = artifactNames.get(key);
  if (!read) {
    read = hostApi(hostId).artifactStoreGet(artifactId).then(d => d?.artifact.name ?? null, () => null).then(n => { if (n) artifactNameCache.set(key, n); artifactNameSettled.add(key); return n; });
    artifactNames.set(key, read);
  }
  return read;
}
/**
 * The names of every loaded artifact share, read whether or not its row is on screen, so the filter can find them
 * (review 988db6ac8: a share on a later page was read only once its row showed, which the filter kept from showing).
 * True while any is still being read.
 */
function useArtifactNamesFor(items: readonly Grant[]): boolean {
  const [, setRead] = useState(0);
  const pending = [...new Set(items.flatMap(g => (g.resource.kind === "artifact" ? [artifactKey(g.resource.hostId, g.resource.artifactId)] : [])))].filter(k => !artifactNameSettled.has(k));
  const want = JSON.stringify(pending);
  useEffect(() => {
    let alive = true;
    for (const key of JSON.parse(want) as string[]) {
      const [hostId, artifactId] = JSON.parse(key) as [string, string];
      void readArtifactName(hostId, artifactId).then(() => { if (alive) setRead(n => n + 1); });
    }
    return () => { alive = false; };
  }, [want]);
  return pending.length > 0;
}
function useArtifactName(hostId: string | null, artifactId: string | null): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!hostId || !artifactId) return;
    const read = readArtifactName(hostId, artifactId);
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

/** The page's hold on the rows' 撤销 failures (lib/failedAway useRowFailures): kept while rows come and go with the pages. */
type RowFailures = { set(id: string, failure: RowFailure | null): void; line(id: string): ReactNode; mounted(id: string, on: boolean): void };

function GrantRow({ hostId, grant, onUpdate, fails, child = false, openFor = null, onLocated, resume }: { hostId: string; grant: Grant; onUpdate(grant: Grant): void; fails: RowFailures; child?: boolean;
  /** A re-share under this root a link opened: its re-shares fold out and are read until it is among them. */ openFor?: { id: string; key: string } | null;
  /** How that finding ended when the re-share is not found here or its read failed (found: the page sees its row). */ onLocated?(key: string, end: { missing: true } | { failed: string }): void;
  /** A finding of one of its re-shares stopped on a failed read: the row's 重试 goes on with it (review c04570503 P2-1). */ resume?: () => void }) {
  const { t } = useI18n();
  const names = useGrantNames(grant);
  const [open, setOpen] = useState(!!openFor);
  // On screen: a failure of this row is said under it, not (only) in the bar.
  useEffect(() => { fails.mounted(grant.grantId, true); return () => fails.mounted(grant.grantId, false); }, [grant.grantId]); // eslint-disable-line react-hooks/exhaustive-deps
  // The re-shares read so far, and the host's cursor for more (review f9c359c46 P2-2: a root can have more than one page).
  const [children, setChildren] = useState<{ items: Grant[]; next: string | null; /** the read that gave them */ read: number } | null>(null);
  // `read`: the read that failed — a finding looks only at failures of its own reads (review c04570503 P2-1).
  const [error, setError] = useState<{ text: string; read: number } | null>(null);
  const [childLoading, setChildLoading] = useState(false);
  const [pendingPeers, setPendingPeers] = useState(0);
  const [busy, setBusy] = useState(false);
  const childReads = useRef(0);
  const childCursor = useRef<string | undefined>(undefined);
  const readChildren = useCallback(async (cursor?: string) => {
    const mine = ++childReads.current;
    childCursor.current = cursor;
    setChildLoading(true); setError(null);
    try {
      const answer = await hostApi(hostId).mentionGrantList({ parentId: grant.grantId, ...(cursor ? { cursor } : {}) });
      if (mine !== childReads.current) return;
      if (!answer.ok) { setError({ text: answer.error.code, read: mine }); return; }
      setChildren(old => {
        const seen = new Set(cursor && old ? old.items.map(c => c.grantId) : []);
        return { items: cursor && old ? [...old.items, ...answer.value.items.filter(c => !seen.has(c.grantId))] : answer.value.items, next: answer.value.nextCursor, read: mine };
      });
    } catch (e) {
      if (mine === childReads.current) setError({ text: e instanceof Error ? e.message : String(e), read: mine });
    } finally { if (mine === childReads.current) setChildLoading(false); }
  }, [hostId, grant.grantId]);
  useEffect(() => { if (open && !children && !error && !childLoading) void readChildren(); }, [open, children, error]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link to one of its re-shares: fold out; re-shares read before it was made are read again; the host's next pages
  // are read until it is there. Found: its row is drawn and the page scrolls to it. Otherwise the page is told.
  // `since`: re-shares read before this finding (a cache it dropped) are not looked at.
  const finding = useRef<{ key: string; cursors: Set<string>; since: number } | null>(null);
  useEffect(() => {
    if (!openFor) { finding.current = null; return; }
    setOpen(true);
    const stale = !!error || (!!children && !children.items.some(c => c.grantId === openFor.id));
    if (stale) { childReads.current++; setChildLoading(false); setError(null); setChildren(null); }
    finding.current = { key: openFor.key, cursors: new Set(), since: childReads.current };
  }, [openFor?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const at = finding.current;
    if (!openFor || !at || at.key !== openFor.key || childLoading || childReads.current < at.since) return;
    if (children && children.read < at.since) return;
    // An error left from before this finding (the render that drops it) does not end it.
    if (error && error.read >= at.since) { finding.current = null; onLocated?.(openFor.key, { failed: error.text }); return; }
    if (!children || children.items.some(c => c.grantId === openFor.id)) return;
    if (children.next && !at.cursors.has(children.next)) { at.cursors.add(children.next); void readChildren(children.next); return; }
    finding.current = null;
    onLocated?.(openFor.key, { missing: true });
  }, [openFor?.key, children, childLoading, error]); // eslint-disable-line react-hooks/exhaustive-deps
  // 撤销's outcome is the page's (review 4157ce3b3 P2-5): a refusal that comes back after the row left the page is
  // still said — in the list's bar with what was shared to whom, and under the row once it is back.
  const failName = `${names.resource} → ${names.recipient}`;
  const revoke = async () => {
    setBusy(true); fails.set(grant.grantId, null);
    try {
      const answer = await hostApi(hostId).mentionGrantRevoke(grant.grantId, { actionId: `revoke:${grant.grantId}:${grant.revision}`, expectedRevision: grant.revision });
      if (answer.ok) { setPendingPeers(answer.value.pendingPeers); onUpdate(answer.value.grant); setChildren(null); }
      else if (answer.error.code === "staleRevision") {
        fails.set(grant.grantId, { name: failName, text: t("mention-grants.settings.revokeStale") });
        const fresh = await hostApi(hostId).mentionGrantGet(grant.grantId);
        if (fresh.ok) onUpdate(fresh.value);
      } else fails.set(grant.grantId, { name: failName, text: t("mention-grants.settings.revokeFailed", { error: answer.error.code }) });
    } catch (e) {
      fails.set(grant.grantId, { name: failName, text: t("mention-grants.settings.revokeFailed", { error: e instanceof Error ? e.message : String(e) }) });
    } finally { setBusy(false); }
  };
  const ended = grant.state === "revoked" || grant.state === "expired";
  const when = [
    t("mention-grants.settings.created", { time: localDateTime(grant.createdAt) }),
    grant.revokedAt ? t("mention-grants.settings.revokedAt", { time: localDateTime(grant.revokedAt) })
      : grant.expiresAt ? t("mention-grants.settings.expires", { time: localDateTime(grant.expiresAt) }) : t("mention-grants.settings.untilRevoked"),
  ].join(" · ");
  // 改权限 (owner 2026-12-15): the owner's own share of an agent, still active — reopened in the recipient's conversation
  // with its menu open (a grant only widens by a send; lowering is 撤销 here).
  // The grant names hosts by their cutex identity; this desktop opens them by its own host keys (lib/agentLook).
  const recipientHost = useApp(s => agentIndex(s).get(grant.recipient.sessionId)?.hostId ?? null);
  const resourceHost = useApp(s => (grant.resource.kind === "agent" ? agentIndex(s).get(grant.resource.agent.sessionId)?.hostId ?? null : null));
  const target = recipientHost && resourceHost && grant.resource.kind === "agent"
    ? { recipient: { hostId: recipientHost, sessionId: grant.recipient.sessionId }, resource: { kind: "agent" as const, agent: { hostId: resourceHost, sessionId: grant.resource.agent.sessionId } } }
    : null;
  const changeable = !child && !ended && grant.issuer.kind !== "agent" && grant.resource.kind === "agent";
  const inScope = !!target && inViewScope(target.recipient.hostId);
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
          {" · "}<span className={ended ? "text-subtle" : grant.state === "pending" ? "text-warn" : ""}>{grantStateText(t, grant, pendingPeers)}</span>
          {!child && grant.childCount > 0 && <>{" · "}{t("mention-grants.settings.children", { n: grant.childCount })}</>}
        </>}
        // Rule 5: every row has 撤销 in the same place; an ended grant keeps it, disabled with why.
        actions={<SettingsGroup agents="now" source="host">{changeable && <Button title={inScope ? t("mention-grants.settings.changeTitle", { recipient: names.recipient, name: names.resource }) : t("mention-grants.settings.changeOutOfScope", { recipient: names.recipient })}
          disabled={!inScope} onClick={() => { if (target) changeGrantInConversation(target.recipient, target.resource, names.resource); }}>{t("mention-grants.settings.change")}</Button>}<ArmedRemove label={t("mention-grants.settings.revoke")} armedLabel={t("mention-grants.settings.revokeArmed")}
          title={ended ? stateWord(t, grant.state) : t(child ? "mention-grants.settings.revokeChildTitle" : "mention-grants.settings.revokeTitle")}
          disabled={ended || busy} onRemove={() => void revoke()} /></SettingsGroup>}
      />
      {fails.line(grant.grantId)}
      {error && <div className="flex items-center gap-2" data-grant-children-failed={grant.grantId}><div className="min-w-0 flex-1"><ErrorNote>{error.text}</ErrorNote></div><Button onClick={() => (resume ? resume() : void readChildren(childCursor.current))}>{t("hostAction.retry")}</Button></div>}
      {open && (children ? children.items.map(c => <GrantRow key={c.grantId} hostId={hostId} grant={c} child fails={fails} onUpdate={next => setChildren(old => old ? { ...old, items: old.items.map(g => (g.grantId === next.grantId ? next : g)) } : old)} />) : !error && <div className="ml-6"><Loading rows={1} /></div>)}
      {open && children?.next && <div className="ml-6 py-1"><Button disabled={childLoading} onClick={() => void readChildren(children.next!)} data-grant-children-more={grant.grantId}>{t("mention-grants.settings.childrenMore")}</Button></div>}
    </div>
  );
}
