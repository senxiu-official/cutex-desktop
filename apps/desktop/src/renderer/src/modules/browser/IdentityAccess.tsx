// 浏览器身份与智能体 in Settings → 浏览器 (owner 2026-12-01, r308): an owner identity's access (助理: 不授权 / 选定的助理 /
// 所有助理 — its own labelled group; 项目主管也可用 is a separate switch; 发送、提交前问我) on its page, a one-line summary on its list row, and the agents' own
// identities (替它登录 / 清除登录). Explanations sit behind (i). Main owns and re-checks every value; on a main without
// identity access (lib/browserIdentityAccess) none of this shows.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { useShallow } from "zustand/react/shallow";
import { EmptyState, IconButton, Loading, Section, Segmented, SettingRow, SettingsGroup, Toggle } from "../../components/settings/Form";
import { Avatar } from "../../components/Avatar";
import { ListPreview } from "../../components/ListPreview";
import { ListGroupHead, ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";
import { ListPager } from "../../components/ListPager";
import { SettingsDevicePart } from "../../components/SettingsHostFrame";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { ON_PAGE, readableInList, usePagedList } from "../../lib/listPages";
import { settingsAnchorId } from "../../lib/settingsNav";
import { contextMenu, openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { hostLabel } from "../../lib/stopIdle";
import { usePa } from "../../lib/personalAssistantStore";
import {
  accessBridge, accessOf, BROWSER_ACCESS_CHOSEN_MAX, refreshBrowserAccess, sameAssistant, saveIdentityAccess, useBrowserAccess, watchBrowserAccess,
  type BrowserAssistantAccess, type BrowserAssistantRef, type BrowserIdentityAccess, type BrowserIdentityWithAccess,
} from "../../lib/browserIdentityAccess";
import { identityBridge, rereadBrowserIdentities } from "./identities";
import { browserErrorText, browserOutcomeUnconfirmed } from "../../lib/browserErrorText";
import { openSide } from "../../lib/sideOpen";
import { sidebarOf, useApp } from "../../store";
import { agentIdRows, agentIdSummary, agentIdText, cardRows, hostThenName, inScope, isArchived, type AgentIdRow, type AgentIdScope } from "./agentIdentityList";
import { BROWSER_TAB } from "./browserState";

/** Every assistant the desktop knows (all hosts), named; for the picker and the summary. */
function useAssistantNames(): { ref: BrowserAssistantRef; name: string }[] {
  const byHost = usePa((s) => s.byHost);
  return useMemo(() => Object.entries(byHost).flatMap(([hostId, h]) => h.assistants.map((a) => ({ ref: { hostId, assistantId: a.id }, name: a.config.name }))), [byHost]);
}

/** 「小爱、岸宝 可用 · 项目主管可用」 / 「项目主管可用」 / 「仅本人」: on the identity's list row. The assistants' and the
 *  Directors' access are two separate facts: no assistant access never hides a Director's. */
export function IdentityAccessSummary({ view }: { view: BrowserIdentityWithAccess }) {
  const { t } = useI18n();
  const names = useAssistantNames();
  if (!accessBridge() || !view.access) return null;
  const access = accessOf(view);
  const named = access.chosen.map((c) => names.find((n) => sameAssistant(n.ref, c))?.name ?? c.assistantId.slice(0, 8));
  const who = access.assistants === "all" ? t("browser.access.summary.all")
    : access.assistants === "chosen" && named.length ? t("browser.access.summary.chosen", { names: named.join("、") }) : null;
  const text = who && access.directors ? `${who} · ${t("browser.access.summary.directors")}` : who ?? (access.directors ? t("browser.access.summary.directors") : t("browser.access.summary.none"));
  return <span data-identity-access-summary={access.assistants} data-identity-access-directors={access.directors ? "" : undefined}>{text}</span>;
}

/** One identity's 谁可以用 (its Settings page). Saved on each change at the identity's revision. */
export function IdentityAccessSection({ identity }: { identity: BrowserIdentityWithAccess }) {
  const { t } = useI18n();
  const names = useAssistantNames();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Up to 64 chosen assistants (owner 2026-12-19, list inventory 3): five chips, then 「+N」 opens the rest in place.
  const [allChosen, setAllChosen] = useState(false);
  if (!accessBridge() || !identity.access) return null;
  const access = accessOf(identity);
  const save = async (next: BrowserIdentityAccess) => {
    setBusy(true); setError(null);
    try { await saveIdentityAccess(identity, next); }
    catch (e) {
      // Refused: nothing changed, say why. Unknown outcome: say so and read the identity again, so the controls show
      // what main actually holds.
      if (browserOutcomeUnconfirmed(e)) { setError(t("browser.access.saveUnconfirmed", { reason: browserErrorText(t, e) })); rereadBrowserIdentities(); refreshBrowserAccess(); }
      else setError(t("browser.access.saveFailed", { reason: browserErrorText(t, e) }));
    }
    finally { setBusy(false); }
  };
  const nameOf = (r: BrowserAssistantRef) => names.find((n) => sameAssistant(n.ref, r))?.name ?? r.assistantId.slice(0, 8);
  const pickable = names.filter((n) => !access.chosen.some((c) => sameAssistant(c, n.ref)));
  const pickReason = access.chosen.length >= BROWSER_ACCESS_CHOSEN_MAX ? t("browser.access.pickLimit", { n: BROWSER_ACCESS_CHOSEN_MAX })
    : !names.length ? t("browser.access.pickNone") : !pickable.length ? t("browser.access.pickAllSelected") : null;
  const reasonId = `identity-access-reason-${identity.id}`;
  const pick = (e: React.MouseEvent<HTMLButtonElement>) => openMenuFrom(e.currentTarget,
    pickable.map((n) => ({ label: n.name, hint: hostLabel(n.ref.hostId), onSelect: () => void save({ ...access, chosen: [...access.chosen, n.ref] }) })),
    { owner: `identity-access:${identity.id}` });
  return (
    <Section title={t("browser.access.title")} info={t("browser.access.info")} id={settingsAnchorId("browser-identity-access")}>
      <SettingsGroup agents="now" source="local"><div data-identity-access={access.assistants}>
        {identity.legacy && <p className="pt-1 text-xs text-subtle" data-identity-legacy="">{t("browser.access.legacyInfo")}</p>}
        <div className="flex flex-col gap-2 py-2" role="group" aria-labelledby={`identity-access-assistants-${identity.id}`}>
          <span id={`identity-access-assistants-${identity.id}`} className="text-xs text-muted">{t("browser.access.assistants")}</span>
          <Segmented<BrowserAssistantAccess> wrap value={access.assistants} disabled={busy} label={t("browser.access.assistants")}
            options={[{ value: "none", label: t("browser.access.none") }, { value: "chosen", label: t("browser.access.chosen") }, { value: "all", label: t("browser.access.all") }]}
            onChange={(assistants) => void save({ ...access, assistants })} />
          {access.assistants === "chosen" && (
            <div className="flex flex-wrap items-center gap-1.5" data-identity-access-chosen={access.chosen.length}>
              {!access.chosen.length && !pickReason && <span className="text-xs text-subtle">{t("browser.access.chosenEmpty")}</span>}
              {(allChosen ? access.chosen : access.chosen.slice(0, ON_PAGE)).map((c) => (
                <span key={`${c.hostId}\0${c.assistantId}`} className="flex items-center gap-1 rounded-chip bg-surface-2 py-0.5 pr-0.5 pl-2 text-xs text-foreground" data-identity-access-assistant={c.assistantId}>
                  {nameOf(c)}
                  <button type="button" disabled={busy} aria-label={t("browser.access.remove", { name: nameOf(c) })} title={t("browser.access.remove", { name: nameOf(c) })}
                    className="flex size-4 items-center justify-center rounded-full text-subtle hover:bg-hover hover:text-foreground"
                    onClick={() => void save({ ...access, chosen: access.chosen.filter((x) => !sameAssistant(x, c)) })}><Icon name="close" size="xs" /></button>
                </span>
              ))}
              {access.chosen.length > ON_PAGE && (
                <button type="button" onClick={() => setAllChosen(!allChosen)} aria-expanded={allChosen} data-identity-access-more={access.chosen.length - ON_PAGE}
                  className="rounded-chip px-2 py-0.5 text-xs text-accent hover:bg-hover">{allChosen ? t("list.fold") : t("list.moreN", { n: access.chosen.length - ON_PAGE })}</button>
              )}
              <button type="button" disabled={busy || !!pickReason} aria-describedby={pickReason ? reasonId : undefined} onClick={pick} data-identity-access-pick=""
                className="flex items-center gap-1 rounded-chip border border-dashed border-border px-2 py-0.5 text-xs text-muted enabled:hover:text-foreground disabled:opacity-50"><Icon name="add" size="xs" />{t("browser.access.pick")}</button>
              {pickReason && <span id={reasonId} role="status" className="text-xs text-subtle">{pickReason}</span>}
            </div>
          )}
        </div>
        <SettingRow agents="now" source="local" label={t("browser.access.directors")} info={t("browser.access.directorsInfo")}>
          <Toggle checked={access.directors} disabled={busy} label={t("browser.access.directors")} onChange={(directors) => void save({ ...access, directors })} />
        </SettingRow>
        <SettingRow agents="now" source="local" label={t("browser.access.confirmSends")} info={t("browser.access.confirmSendsInfo")}>
          <Toggle checked={access.confirmSends} disabled={busy} label={t("browser.access.confirmSends")} onChange={(confirmSends) => void save({ ...access, confirmSends })} />
        </SettingRow>
        {error && <p role="alert" className="pb-2 text-xs text-danger" data-identity-access-error="">{error}</p>}
      </div></SettingsGroup>
    </Section>
  );
}

/** Every agent identity with its agent (name, avatar, archived / gone) and its cookie-site count. */
function useAgentIdRows(): { supported: boolean; rows: AgentIdRow[] | null } {
  useEffect(() => watchBrowserAccess(), []);
  const supported = useBrowserAccess((s) => s.supported);
  const agents = useBrowserAccess((s) => s.agents);
  // Per agent identity: its cookie-site count, or "failed"; absent while reading.
  const [sites, setSites] = useState<Record<string, number | "failed">>({});
  useEffect(() => {
    let live = true;
    const ids = identityBridge();
    if (!ids || !agents) return;
    void Promise.all(agents.map(async (a) => [a.key, await ids.signedInSites(a.key, a.hostId).then((list) => list.length, () => "failed" as const)] as const))
      .then((list) => { if (live) setSites(Object.fromEntries(list)); });
    return () => { live = false; };
  }, [agents]);
  // The hosts' agent lists, read once per change of any of them (an unread host: nothing judged gone).
  const hostIds = useMemo(() => [...new Set((agents ?? []).map((a) => a.hostId))], [agents]);
  const bars = useApp(useShallow((s) => hostIds.map((h) => sidebarOf(s, h))));
  const rows = useMemo(() => agents ? agentIdRows(agents, (h) => bars[hostIds.indexOf(h)] ?? null, sites) : null, [agents, bars, hostIds, sites]);
  return { supported: !!supported && !!accessBridge(), rows };
}

function sinceText(ms: number, now: number, locale: string): string {
  const seconds = Math.max(0, (now - ms) / 1000);
  const [unit, span] = seconds >= 86400 ? ["day", 86400] as const : seconds >= 3600 ? ["hour", 3600] as const : seconds >= 60 ? ["minute", 60] as const : ["second", 1] as const;
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-Math.floor(seconds / span), unit);
}

/** The words a row shows (its cookies, open tabs, archived tag): the filter matches them too (docs/ui/long-list.md §2). */
function rowWords(t: ReturnType<typeof useI18n>["t"], row: AgentIdRow): { cookies: string | null; tabs: string | null; tag: string | null } {
  return {
    cookies: row.sites === undefined ? null : row.sites === "failed" ? t("browser.agentIds.sitesFailed") : row.sites ? t("browser.agentIds.cookieSites", { n: row.sites }) : t("browser.agentIds.noCookies"),
    tabs: row.view.openTabs > 0 ? t("browser.agentIds.tabs", { n: row.view.openTabs }) : null,
    tag: isArchived(row) ? t(row.gone ? "browser.agentIds.gone" : "browser.agentIds.archived") : null,
  };
}

/** Clear failures by identity key (review 3dd355ca4 P2-3: shown on the row, not after the whole list). */
function useClearFailures() {
  const [failures, setFailures] = useState<Record<string, { name: string; text: string }>>({});
  const set = (key: string, failure: { name: string; text: string } | null) => setFailures((now) => {
    const { [key]: _dropped, ...rest } = now;
    return failure ? { ...rest, [key]: failure } : rest;
  });
  return [failures, set] as const;
}

/** One agent identity: avatar, shown name (its own name in grey under an alias), open tabs, cookies, and ⋯ (also the row's
 *  right-click): where and when it was last used, 替它登录, 清除身份数据 (click twice in the menu; owner 2026-12-19 decision 1).
 *  A failed clear shows under the row, with its reason. */
function AgentIdRowView({ row, showHost, failure, onFailed, onUnread }: { row: AgentIdRow; showHost: boolean; failure?: string; onFailed(key: string, failure: { name: string; text: string } | null): void; /** The failure line, when shown, is not wholly readable here (under the pager, scrolled away): the list says it where it stays in view (review 560029caf P2-3). */ onUnread?(key: string, unread: boolean): void }) {
  const failureLine = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (!onUnread) return;
    onUnread(row.view.key, !!failure && !!failureLine.current && !readableInList(failureLine.current));
  }, [failure]); // eslint-disable-line react-hooks/exhaustive-deps
  const { t, locale } = useI18n();
  const a = row.view;
  const archived = isArchived(row);
  const words = rowWords(t, row);
  const menu = (): MenuEntry[] => [
    { label: t("browser.agentIds.lastUsed", { host: hostLabel(a.hostId), when: sinceText(a.lastUsedAt, Date.now(), locale) }), note: true, disabled: true, onSelect: () => {} },
    // 替它登录: an owner tab reserved in the agent's identity (main accepts only the agent's own host).
    !archived && { label: t("browser.agentIds.signIn"), icon: <Icon name="openExternal" size="sm" />, onSelect: () => { openSide(BROWSER_TAB, { url: "about:blank", browserIdentityId: a.key }, { focus: true, reveal: true, binding: { kind: "host", hostId: a.hostId } }); } },
    { label: t("browser.agentIds.clear"), danger: true, armed: t("browser.agentIds.clearArmed", { name: row.name }), onSelect: () => {
      onFailed(a.key, null);
      void accessBridge()?.clearAgentIdentity(a.key).catch((e: unknown) => onFailed(a.key, { name: row.name, text: t("browser.agentIds.clearFailed", { reason: browserErrorText(t, e) }) }));
    } },
  ];
  return (
    <div onContextMenu={contextMenu(menu)} className="-mx-4 border-b border-border px-4 py-1.5 last:border-b-0 hover:bg-surface-2/60"
      data-agent-identity={a.key} data-agent-identity-archived={archived ? (row.gone ? "gone" : "retired") : undefined}>
      <div className="flex min-h-7 items-center gap-2.5">
        <Avatar name={row.name} avatar={row.session?.avatar} seed={a.sessionId} hostId={a.hostId} size={20} />
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-ui">
          <span className="truncate font-medium">{row.name}</span>
          {row.formal && <span className="truncate text-xs text-subtle">{row.formal}</span>}
          {showHost && <span className="shrink-0 text-xs text-subtle">· {hostLabel(a.hostId)}</span>}
          {words.tag && <span className="shrink-0 self-center rounded-chip bg-surface-2 px-1.5 text-caption text-muted" title={row.gone ? t("browser.agentIds.goneInfo") : undefined}>{words.tag}</span>}
        </span>
        {words.tabs && <span className="shrink-0 text-xs text-accent" data-agent-identity-tabs={a.openTabs}>{words.tabs}</span>}
        {words.cookies && <span className="shrink-0 text-xs text-subtle" data-agent-identity-sites={row.sites}>{words.cookies}</span>}
        <IconButton label={t("browser.agentIds.actions", { name: row.name })} onClick={(e) => openMenuFrom(e.currentTarget, menu(), { owner: `agent-identity:${a.key}` })}><Icon name="more" size="sm" /></IconButton>
      </div>
      {failure && <p ref={failureLine} role="alert" className="pb-0.5 pl-[30px] text-xs text-danger-text" data-agent-identity-failed="">{failure}</p>}
    </div>
  );
}

/** Maid 的身份 on 浏览器: five live agents (open tabs first, then the most recently used) and 「全部（M）›」 to the sub-page
 *  whenever an identity is not on the card (archived, no longer listed, or past the five). */
export function AgentIdentitiesSection() {
  const { t } = useI18n();
  const { supported, rows } = useAgentIdRows();
  const [failures, setFailure] = useClearFailures();
  if (!supported) return null;
  const shown = rows ? cardRows(rows) : [];
  const summary = rows ? agentIdSummary(rows) : null;
  return (
    <Section id={settingsAnchorId("browser-agent-identities")} title={t("browser.agentIds.title")} info={t("browser.agentIds.info")}>
      <SettingsGroup agents="now" source="local"><div data-agent-identities={rows?.length ?? ""}>
        {!rows ? <Loading rows={1} /> : !rows.length ? <EmptyState>{t("browser.agentIds.empty")}</EmptyState> : (
          <ListPreview total={rows.length} shown={shown.length} effect={{ agents: "now", source: "local" }} basis={t("browser.agentIds.basis")} none={t("browser.agentIds.noneLive")}
            summary={summary && `${t("browser.agentIds.summaryCookies", { n: summary.cookies })} · ${t("browser.agentIds.summaryHosts", { n: summary.hosts })}`}
            onAll={() => useApp.getState().openSettings("browser", { sub: "agents" })}>
            {shown.map((row) => <AgentIdRowView key={row.view.key} row={row} showHost failure={failures[row.view.key]?.text} onFailed={setFailure} />)}
          </ListPreview>
        )}
      </div></SettingsGroup>
    </Section>
  );
}

/** 浏览器 → Maid 的身份: every agent identity on this computer, paged (owner 2026-12-19). */
export function AgentIdentitiesSubPage() {
  const { t } = useI18n();
  useScrollToSettingsAnchor();
  const { supported, rows } = useAgentIdRows();
  const [scope, setScope] = useState<AgentIdScope>("live");
  const [failures, setFailure] = useClearFailures();
  // Failures whose line under the row is not readable where it is (a row on this page under the pager, or scrolled away).
  const [unread, setUnread] = useState<ReadonlySet<string>>(() => new Set());
  const markUnread = (key: string, on: boolean) => setUnread((now) => (now.has(key) === on ? now : on ? new Set([...now, key]) : new Set([...now].filter((k) => k !== key))));
  const all = rows ?? [];
  const baseText = agentIdText(hostLabel);
  const list = usePagedList(all.filter((r) => inScope(r, scope)), { id: "browser.agentIds", scope, text: (r) => { const w = rowWords(t, r); return [...baseText(r), w.cookies, w.tabs, w.tag]; }, compare: hostThenName(hostLabel) });
  if (!supported) return null;
  const count = (s: AgentIdScope) => all.filter((r) => inScope(r, s)).length;
  const hosts = new Set(all.map((r) => r.view.hostId)).size;
  const groups: { hostId: string; rows: AgentIdRow[] }[] = [];
  for (const row of list.rows) {
    const last = groups[groups.length - 1];
    if (last?.hostId === row.view.hostId) last.rows.push(row);
    else groups.push({ hostId: row.view.hostId, rows: [row] });
  }
  const inHost = (hostId: string) => list.matched.filter((r) => r.view.hostId === hostId).length;
  // A failure of a row not on screen now (another page, range or filter) or whose line is not readable: in the bar, which
  // stays in view; the line under the row stays too.
  const onPage = new Set(list.rows.map((r) => r.view.key));
  const away = Object.entries(failures).filter(([key]) => !onPage.has(key) || unread.has(key));
  return (
    <SettingsDevicePart title={t("browser.part.device")} hint={t("browser.part.deviceHint")}>
      <SettingsGroup agents="now" source="local">
        <ListSubPage<AgentIdScope> id={settingsAnchorId("browser-agent-identities-all")} query={list.query} onQuery={list.setQuery} placeholder={t("browser.agentIds.filter")}
          scopes={{ value: scope, onChange: setScope, options: [
            { value: "live", label: t("browser.agentIds.scope.live"), n: count("live") },
            { value: "cookies", label: t("browser.agentIds.scope.cookies"), n: count("cookies") },
            { value: "archived", label: t("browser.agentIds.scope.archived"), n: count("archived") },
          ] }}
          order={t("list.order.hostName")} view={list.view}
          notice={away.length ? away.map(([key, f]) => <span key={key} className="flex items-center gap-1.5" data-agent-identity-failed-away={key}>
            <span>{t("browser.agentIds.clearFailedNamed", { name: f.name })} {f.text}</span>
            <button type="button" className="text-subtle hover:text-foreground" aria-label={t("browser.agentIds.dismiss")} title={t("browser.agentIds.dismiss")} onClick={() => setFailure(key, null)}><Icon name="close" size="xs" /></button>
          </span>) : undefined}
          empty={!rows ? <Loading rows={3} /> : list.matched.length ? undefined : <ListSubPageEmpty filtered={!!list.query.trim()}>{t("browser.agentIds.emptyScope")}</ListSubPageEmpty>}
          pager={<ListPager list={list} />}>
          {groups.map((g) => <div key={`${g.hostId}:${list.page}`} data-agent-identity-host={g.hostId}>
            {hosts > 1 && <ListGroupHead n={inHost(g.hostId)}><Icon name="desktop" size="xs" />{hostLabel(g.hostId)}</ListGroupHead>}
            {g.rows.map((row) => <AgentIdRowView key={row.view.key} row={row} showHost={false} failure={failures[row.view.key]?.text} onFailed={setFailure} onUnread={markUnread} />)}
          </div>)}
        </ListSubPage>
      </SettingsGroup>
    </SettingsDevicePart>
  );
}
