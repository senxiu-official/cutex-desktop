// 浏览器身份与智能体 in Settings → 浏览器 (owner 2026-12-01, r308): an owner identity's access (助理: 不授权 / 选定的助理 /
// 所有助理 — its own labelled group; 项目主管也可用 is a separate switch; 发送、提交前问我) on its page, a one-line summary on its list row, and the agents' own
// identities (替它登录 / 清除登录). Explanations sit behind (i). Main owns and re-checks every value; on a main without
// identity access (lib/browserIdentityAccess) none of this shows.
import { useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { Checkbox, EmptyState, ListRow, Loading, Section, Segmented, SettingRow, SettingsGroup, Toggle, Button } from "../../components/settings/Form";
import { settingsAnchorId } from "../../lib/settingsNav";
import { confirmDialog, openMenuFrom } from "../../lib/contextMenu";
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
import type { BrowserAgentIdentityView } from "../../lib/browserIdentityAccess";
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
  const pick = (e: React.MouseEvent<HTMLButtonElement>) => openMenuFrom(e.currentTarget, pickable.length
    ? pickable.map((n) => ({ label: n.name, hint: hostLabel(n.ref.hostId), onSelect: () => void save({ ...access, chosen: [...access.chosen, n.ref].slice(0, BROWSER_ACCESS_CHOSEN_MAX) }) }))
    : [{ label: t("browser.access.pickNone"), disabled: true, onSelect: () => {} }], { owner: `identity-access:${identity.id}` });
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
              {!access.chosen.length && <span className="text-xs text-subtle">{t("browser.access.chosenEmpty")}</span>}
              {access.chosen.map((c) => (
                <span key={`${c.hostId}\0${c.assistantId}`} className="flex items-center gap-1 rounded-chip bg-surface-2 py-0.5 pr-0.5 pl-2 text-xs text-foreground" data-identity-access-assistant={c.assistantId}>
                  {nameOf(c)}
                  <button type="button" disabled={busy} aria-label={t("browser.access.remove", { name: nameOf(c) })} title={t("browser.access.remove", { name: nameOf(c) })}
                    className="flex size-4 items-center justify-center rounded-full text-subtle hover:bg-hover hover:text-foreground"
                    onClick={() => void save({ ...access, chosen: access.chosen.filter((x) => !sameAssistant(x, c)) })}><X size={11} /></button>
                </span>
              ))}
              <button type="button" disabled={busy} onClick={pick} data-identity-access-pick=""
                className="flex items-center gap-1 rounded-chip border border-dashed border-border px-2 py-0.5 text-xs text-muted hover:text-foreground"><Plus size={11} />{t("browser.access.pick")}</button>
            </div>
          )}
        </div>
        <SettingRow agents="now" source="local" label={t("browser.access.directors")} info={t("browser.access.directorsInfo")}>
          <Checkbox checked={access.directors} disabled={busy} label={t("browser.access.directors")} onChange={(directors) => void save({ ...access, directors })} />
        </SettingRow>
        <SettingRow agents="now" source="local" label={t("browser.access.confirmSends")} info={t("browser.access.confirmSendsInfo")}>
          <Toggle checked={access.confirmSends} disabled={busy} label={t("browser.access.confirmSends")} onChange={(confirmSends) => void save({ ...access, confirmSends })} />
        </SettingRow>
        {error && <p role="alert" className="pb-2 text-xs text-danger" data-identity-access-error="">{error}</p>}
      </div></SettingsGroup>
    </Section>
  );
}

/** 智能体的身份: each agent's own identity (per host), with its signed-in sites, 替它登录 and 清除登录. */
export function AgentIdentitiesSection() {
  const { t } = useI18n();
  useEffect(() => watchBrowserAccess(), []);
  const supported = useBrowserAccess((s) => s.supported);
  const agents = useBrowserAccess((s) => s.agents);
  // Per agent identity: its cookie-site count, or "failed"; absent while reading.
  const [sites, setSites] = useState<Record<string, number | "failed">>({});
  const [failed, setFailed] = useState<string | null>(null);
  // Gone: its host's agent list is read and has no such agent (an unread host: not judged).
  const goneKeys = useApp((s) => (agents ?? []).filter((a) => {
    const bar = sidebarOf(s, a.hostId);
    return !!bar && !bar.active.some((r) => r.cutexSessionId === a.sessionId) && !bar.retired.some((r) => r.cutexSessionId === a.sessionId);
  }).map((a) => a.key).join(" "));
  const goneOf = (a: BrowserAgentIdentityView) => goneKeys.split(" ").includes(a.key);
  useEffect(() => {
    let live = true;
    const ids = identityBridge();
    if (!ids || !agents) return;
    void Promise.all(agents.map(async (a) => [a.key, await ids.signedInSites(a.key, a.hostId).then((list) => list.length, () => "failed" as const)] as const))
      .then((list) => { if (live) setSites(Object.fromEntries(list)); });
    return () => { live = false; };
  }, [agents]);
  if (!supported || !accessBridge()) return null;
  const siteWords = (host: string, n: number | "failed" | undefined) => n === undefined ? host
    : `${host} · ${n === "failed" ? t("browser.agentIds.sitesFailed") : n ? t("browser.agentIds.sites", { n }) : t("browser.agentIds.noSites")}`;
  // 替它登录: an owner tab reserved in the agent's identity (main accepts only the agent's own host).
  const signIn = (a: BrowserAgentIdentityView) => openSide(BROWSER_TAB, { url: "about:blank", browserIdentityId: a.key }, { focus: true, reveal: true, binding: { kind: "host", hostId: a.hostId } });
  const run = async (work: () => Promise<void>) => {
    setFailed(null);
    try { await work(); } catch (e) { setFailed(t("browser.actionFailed", { reason: browserErrorText(t, e) })); }
  };
  return (
    <Section id={settingsAnchorId("browser-agent-identities")} title={t("browser.agentIds.title")} info={t("browser.agentIds.info")}>
      <SettingsGroup agents="now" source="local"><div data-agent-identities={agents?.length ?? ""}>
        {!agents ? <Loading rows={1} /> : !agents.length ? <EmptyState>{t("browser.agentIds.empty")}</EmptyState> : agents.map((a) => { const gone = goneOf(a); return (
          <div key={a.key} data-agent-identity={a.key} data-agent-identity-gone={gone ? "" : undefined}>
            <ListRow
              title={<span className="flex min-w-0 items-center gap-1.5"><span className="truncate">{a.agentName}</span><span className="shrink-0 text-subtle">· {t("browser.agentIds.own")}</span>
                {gone && <span className="shrink-0 rounded-chip bg-surface-2 px-1.5 text-caption text-muted" title={t("browser.agentIds.goneInfo")}>{t("browser.agentIds.gone")}</span>}</span>}
              detail={siteWords(hostLabel(a.hostId), sites[a.key])}
              actions={<span className="flex shrink-0 items-center gap-1.5">
                {!gone && <Button onClick={() => signIn(a)}>{t("browser.agentIds.signIn")}</Button>}
                <Button onClick={() => void run(async () => {
                  if (await confirmDialog(t("browser.agentIds.clearConfirm", { name: a.agentName, host: hostLabel(a.hostId) }), true)) await accessBridge()!.clearAgentIdentity(a.key);
                })}>{t("browser.agentIds.clear")}</Button>
              </span>} />
          </div>
        ); })}
        {failed && <p role="alert" className="pb-2 text-xs text-danger">{failed}</p>}
      </div></SettingsGroup>
    </Section>
  );
}
