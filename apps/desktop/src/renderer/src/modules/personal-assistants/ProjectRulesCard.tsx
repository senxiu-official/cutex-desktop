// 权限 → 项目规则 (owner 2026-11-30, r306 personal-assistants-project-rules-v1): one rule set decides which projects
// the assistant may use and its role in each — 全部项目, this host, a sidebar folder (live: cutex follows the folder's
// members) or a single project, each 纳入 with a role or 排除. cutex resolves it (single project > folder > host > all;
// at one level an exclusion wins, then the smaller role); this card edits the rules, shows cutex's preview of what a
// save changes before writing (compare-and-set on the rule, folder and catalog revisions) and lists cutex's result per
// project. An assistant cutex has not converted yet gets the migration preview (./ProjectRulesMigration) and keeps its
// old cards read-only under it; a converted one can go back (恢复旧规则…, ./ProjectRulesRestore). Shown only on hosts
// announcing the r306 contract (./ScopeAndRoles); others keep 项目范围 + 各项目的角色.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { keepInPlace } from "../../lib/markdownTables";
import { useI18n } from "../../i18n";
import { Button, InfoTip, Section } from "../../components/settings/Form";
import type { PaView } from "../../../../shared/personalAssistants";
import { paErrorCode, refKey, STALE_CODES } from "../../lib/personalAssistants";
import { useUiPrefs } from "../../lib/prefs";
import { useRetryId } from "./retryId";
import { phase1 } from "./phase1Api";
import { PA_CROSS_HOST_SCOPE_FEATURE, ruleChangeSides, type PaProjectFolder, type PaProjectRule, type PaProjectRulesPreview, type PaProjectRulesRestoreResult, type PaProjectRulesView, type PaResolutionItem, type PaRole } from "./phase1Contract";
import { paErrorText, usePaTick, type PaHost } from "./paHooks";
import { syncFoldersNow } from "./folderSync";
import { missingRoles, RESOLUTION_OTHERS_SHOWN, resolutionSummary, ruleFolderIds, rulesEqual, useRuleText, type RuleText } from "./projectRulesModel";
import { ChangeRow, RuleEditor, type RemoteRuleChoices } from "./ProjectRulesParts";
import { remoteRuleProjects, ruleHostCandidates, usePeerLabels, useRemoteSources } from "./remoteHosts";
import { PA_PROJECT_SCOPE_FEATURE } from "./phase1Contract";
import { ProjectRulesMigration } from "./ProjectRulesMigration";
import { ProjectRulesRestore } from "./ProjectRulesRestore";
import { RemoteScope } from "./ProjectRulesRemote";

const REFRESH_MS = 5000;
/** A catalog host cutex could not reach answers the whole read as unavailable (cutex maps peer failures to it). */
const unreachable = (e: unknown) => paErrorCode(e) === "assistant_unavailable";
const PAGE = 50;
type Note = { tone: "ok" | "warn" | "error"; text: string };

/** `legacy`: the old cards, shown read-only while the assistant still runs on them. */
export function ProjectRulesCard({ hostId, view: pa, hosts, readOnly, legacy }: { hostId: string; view: PaView; hosts: readonly PaHost[]; readOnly: boolean; legacy: ReactNode }) {
  const { t } = useI18n();
  const a = pa.assistant;
  const host = hosts.find((h) => h.hostId === hostId);
  const online = !!host?.online;
  const [view, setView] = useState<PaProjectRulesView | null | undefined>(undefined);
  const [draft, setDraft] = useState<PaProjectRule[]>([]);
  const [memory, setMemory] = useState<Record<string, PaRole>>({});
  const [review, setReview] = useState<PaProjectRulesPreview | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [catalog, setCatalog] = useState<PaProjectFolder[] | null>(null);
  const { sidebarSections } = useUiPrefs();
  const crossHost = !!host?.featureSet?.has(PA_CROSS_HOST_SCOPE_FEATURE);
  const peers = usePeerLabels(hostId, crossHost && online);
  const text = useRuleText(hosts, catalog, peers, crossHost ? host?.instanceId ?? null : null);
  const saveId = useRetryId("project-rules");
  const load = (after?: Note) =>
    phase1.projectRules(hostId, host?.featureSet, a.id).then(
      (v) => {
        setView(v);
        if (v) setDraft(v.rules);
        setMemory({});
        setReview(null);
        setNote(after ?? null);
        if (v && ruleFolderIds(v.rules).length) void phase1.projectFolders(hostId).then((c) => setCatalog(c.folders), () => {});
      },
      (e: unknown) => (setView(null), setNote({ tone: "error", text: paErrorText(e, t) })),
    );
  useEffect(() => {
    if (online) void load();
  }, [hostId, a.id, online, host?.featureSet]); // eslint-disable-line react-hooks/exhaustive-deps -- read on open
  // Changed elsewhere (the assistant's own rule edits, another device, a folder move): read again, keeping a draft.
  const tick = usePaTick(hostId, a.id, "projectRules", "projectScope");
  const remote = useRemoteSources(hostId, host, a.id, view ? `${view.revision}\n${view.directoryRevision}\n${view.catalogRevision}` : "", tick, (e) => paErrorText(e, t));
  useEffect(() => {
    if (!tick || !online || !view) return;
    if (rulesEqual(draft, view.rules) && !review) void load();
    else setNote({ tone: "warn", text: t("personal-assistants.form.changedElsewhere") });
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps -- only on a change event
  useEffect(() => {
    if (!view?.scopeRefreshPending || !online) return;
    const timer = setTimeout(() => void load(), REFRESH_MS);
    return () => clearTimeout(timer);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps -- one re-read per pending reply
  const stale = () => void load({ tone: "warn", text: t("personal-assistants.form.stale") });
  const title = (
    <span className="inline-flex items-center">
      {t("personal-assistants.prules.title")}
      <InfoTip>{t("personal-assistants.prules.info")}</InfoTip>
    </span>
  );
  if (view === undefined) return <Section title={title}><div className="py-1.5 text-ui/[inherit] text-subtle">{online ? t("personal-assistants.rail.loading") : t("personal-assistants.scope.offline")}</div></Section>;
  if (!view) return <Section title={title}><div className="py-1.5 text-ui/[inherit] text-danger" role="alert">{note?.text}</div></Section>;
  const noteLine = note && <div className={`mb-2 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-prules-note={note.tone}>{note.text}</div>;
  if (view.mode === "reviewRequired") {
    return (
      <div data-pa-project-rules="reviewRequired">
        {noteLine}
        <ProjectRulesMigration hostId={hostId} assistantId={a.id} view={view} host={host} text={text} readOnly={readOnly}
          onDone={() => void load({ tone: "ok", text: t("personal-assistants.prules.mig.done") })} onStale={stale} />
        <h3 className="mt-4 mb-1 text-caption/[inherit] font-semibold text-subtle" data-pa-prules-legacy="">{t("personal-assistants.prules.mig.old")}</h3>
        {legacy}
      </div>
    );
  }
  const changed = !rulesEqual(draft, view.rules);
  const roleless = missingRoles(draft);
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const ids = ruleFolderIds(draft);
      if (ids.length) {
        const out = await syncFoldersNow(hostId, ids);
        if (out) setCatalog(out.folders);
      }
      // A folder of another host is resolved by that host's catalog: write it there first when this desktop reaches it
      // (otherwise cutex reports it unresolved until that host has it).
      for (const [instanceId, folderIds] of remoteFolderIds(draft, host?.instanceId ?? null)) {
        const there = hosts.find((h) => h.instanceId === instanceId && h.online && h.featureSet?.has(PA_PROJECT_SCOPE_FEATURE));
        if (there) await syncFoldersNow(there.hostId, folderIds).catch(() => null);
      }
      const p = await phase1.previewProjectRules(hostId, a.id, draft);
      if (p.revision !== view.revision) return stale();
      if (p.differences.length || p.futureDifferences.length) setReview(p);
      else await commit(p);
    } catch (e) {
      setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const commit = async (p: PaProjectRulesPreview) => {
    setBusy(true);
    try {
      const input = { expectedRevision: view.revision, expectedDirectoryRevision: p.directoryRevision, expectedCatalogRevision: p.catalogRevision, rules: draft };
      const next = await phase1.saveProjectRules(hostId, a.id, { actionId: saveId.next(input), ...input }).catch((e: unknown) => { saveId.settle(e); throw e; });
      saveId.settle();
      setView(next);
      setDraft(next.rules);
      setMemory({});
      setReview(null);
      setNote({ tone: "ok", text: t("personal-assistants.form.saved") });
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) stale();
      else (setReview(null), setNote({ tone: "error", text: paErrorText(e, t) }));
    } finally {
      setBusy(false);
    }
  };
  const resync = async () => {
    setBusy(true);
    try {
      await syncFoldersNow(hostId, view.unresolvedGroups);
      await load({ tone: "ok", text: t("personal-assistants.pscope.synced") });
    } catch (e) {
      setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const locked = readOnly || busy || !!review || restoring;
  const sourceIds = remote.sources && !remote.sources.unavailable ? remote.sources.sources.map((s) => s.instanceId) : [];
  const choices: RemoteRuleChoices | null = crossHost ? {
    hosts: ruleHostCandidates(host?.instanceId ?? null, hosts, peers, sourceIds),
    projects: (instanceId) => remoteRuleProjects(instanceId, hosts, remote.sources),
  } : null;
  const actions = (
    <span className="flex items-center gap-2">
      {!changed && <Button disabled={readOnly || busy || restoring} onClick={() => setRestoring(true)}>{t("personal-assistants.prules.restore.open")}</Button>}
      <Button primary disabled={locked || !changed || roleless > 0} title={roleless ? t("personal-assistants.prules.roleNeeded", { n: roleless }) : undefined} onClick={() => void save()}>{t("personal-assistants.form.save")}</Button>
    </span>
  );
  return (
    <div data-pa-project-rules="unified">
      <Section pin title={title} actions={actions}>
        {noteLine}
        {restoring && <ProjectRulesRestore hostId={hostId} assistantId={a.id} text={text} readOnly={readOnly} onClose={() => setRestoring(false)} onStale={() => (setRestoring(false), stale())}
          onDone={(r: PaProjectRulesRestoreResult) => (setRestoring(false), void load({ tone: "ok", text: r.voidedSelfEdits ? t("personal-assistants.prules.restore.doneVoided", { n: r.voidedSelfEdits }) : t("personal-assistants.prules.restore.done") }))} />}
        {view.scopeRefreshPending && !changed && <div className="mb-2 text-caption/[inherit] text-subtle" role="status">{t("personal-assistants.prules.refreshing")}</div>}
        {!view.ready && !changed && (
          <div className="mb-2 text-caption/[inherit] text-warn" role="status" data-pa-prules-not-ready="">
            {t("personal-assistants.prules.notReady", { names: view.unresolvedGroups.map(text.folder).join(t("personal-assistants.pscope.sep")) })}
            {!readOnly && view.unresolvedGroups.some((id) => sidebarSections.some((s) => s.id === id)) && <button type="button" className="press ml-2 text-accent hover:underline" disabled={busy} onClick={() => void resync()}>{t("personal-assistants.pscope.sync")}</button>}
          </div>
        )}
        {roleless > 0 && <div className="mb-2 text-caption/[inherit] text-warn" role="status" data-pa-prules-roleless={roleless}>{t("personal-assistants.prules.roleNeeded", { n: roleless })}</div>}
        {review && <SaveReview review={review} rules={draft} text={text} busy={busy} onSave={() => void commit(review)} onBack={() => setReview(null)} />}
        <RuleEditor rules={draft} memory={memory} onChange={(r, m) => (setDraft(r), setMemory(m))} host={host} text={text} locked={locked} remote={choices} />
        <Resolution hostId={hostId} assistantId={a.id} view={view} text={text} changed={changed} home={crossHost ? host : undefined} />
        {crossHost && <RemoteScope hostId={hostId} assistantId={a.id} rules={view.rules} remote={remote} text={text} />}
      </Section>
    </div>
  );
}

/** Folder rules resolved by another host's catalog, by that host. */
function remoteFolderIds(rules: readonly PaProjectRule[], home: string | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of rules) {
    if (r.scope.kind !== "folder" || !r.scope.catalogInstanceId || r.scope.catalogInstanceId === home) continue;
    out.set(r.scope.catalogInstanceId, [...(out.get(r.scope.catalogInstanceId) ?? []), r.scope.groupId]);
  }
  return out;
}

/** Before a save: cutex's list of the projects whose result changes, confirmed once. */
function SaveReview({ review, rules, text, busy, onSave, onBack }: { review: PaProjectRulesPreview; rules: readonly PaProjectRule[]; text: RuleText; busy: boolean; onSave(): void; onBack(): void }) {
  const { t } = text;
  const n = review.differences.length;
  return (
    <div className="mb-3 rounded-lg border border-attention/40 bg-attention/5 px-3 py-2" role="alertdialog" aria-label={t("personal-assistants.prules.reviewTitle", { n })} data-pa-prules-review={n}>
      <div className="text-ui/[inherit] font-medium">{t("personal-assistants.prules.reviewTitle", { n })}</div>
      <ul className="mt-1.5 max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface">
        {review.differences.map((d) => {
          const s = ruleChangeSides(d);
          return <ChangeRow key={refKey(d.ref)} at={d.ref} before={text.side(s.before)} after={text.side(s.after)} why={text.reason(s.reason, s.winningRuleId, rules)} text={text} />;
        })}
        {review.futureDifferences.map((f, i) => <li key={i} className="px-3 py-1.5 text-ui/[inherit]" data-pa-prules-future={f.reason}>{text.future(f, rules)}</li>)}
      </ul>
      <div className="mt-2 flex gap-2">
        <Button primary disabled={busy} onClick={onSave}>{t("personal-assistants.prules.reviewSave")}</Button>
        <Button disabled={busy} onClick={onBack}>{t("personal-assistants.prules.back")}</Button>
      </div>
    </div>
  );
}

/** cutex's result per project for the saved rules (pages of 50; a page from an older snapshot reads from the start). */
/** `home`: on a cross-host host the list is this host's group (named), and a catalog it cannot reach makes it incomplete. */
function Resolution({ hostId, assistantId, view, text, changed, home }: { hostId: string; assistantId: string; view: PaProjectRulesView; text: RuleText; changed: boolean; home?: PaHost }) {
  const { t } = text;
  const [items, setItems] = useState<PaResolutionItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [paging, setPaging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const key = `${view.revision}\n${view.directoryRevision}\n${view.catalogRevision}`;
  const first = () =>
    phase1.rulesResolution(hostId, assistantId, { limit: PAGE }).then(
      (p) => (setItems(p.items), setCursor(p.nextCursor), setError(null), setIncomplete(false)),
      (e: unknown) => (home && unreachable(e) ? setIncomplete(true) : setError(paErrorText(e, t))),
    );
  useEffect(() => {
    void first();
  }, [hostId, assistantId, key]); // eslint-disable-line react-hooks/exhaustive-deps -- once per snapshot
  const more = async () => {
    if (!cursor) return;
    setPaging(true);
    try {
      const p = await phase1.rulesResolution(hostId, assistantId, { limit: PAGE, cursor });
      setItems((cur) => [...(cur ?? []), ...p.items]);
      setCursor(p.nextCursor);
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) await first();
      else if (home && unreachable(e)) setIncomplete(true);
      else setError(paErrorText(e, t));
    } finally {
      setPaging(false);
    }
  };
  const included = items?.filter((i) => i.effective.included).length ?? 0;
  // Folded by default (owner 2026-12-16): the common outcome as one line, the other projects under it; 显示全部 opens the list.
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const foldable = !!items && resolutionSummary(items) !== null;
  const summary = items && !open ? resolutionSummary(items) : null;
  const toggle = () => {
    const anchor = toggleRef.current;
    const flip = () => flushSync(() => setOpen((o) => !o));
    if (anchor) keepInPlace(anchor, flip);
    else flip();
  };
  const row = (i: PaResolutionItem) => {
    const h = text.hostOf(i.ref.instanceId);
    const e = i.effective;
    return (
      <li key={refKey(i.ref)} className="flex min-w-0 items-center gap-2 px-3 py-1.5" data-pa-prules-project={i.ref.projectId} data-pa-prules-included={e.included ? e.role ?? "" : "out"}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui/[inherit]">
            {text.project(i.ref)}
            <span className="text-subtle"> · {h?.label ?? i.ref.instanceId}</span>
            {i.status !== "active" && <span className="ml-1.5 rounded bg-surface-2 px-1 text-caption/[inherit] text-subtle">{t(`personal-assistants.prules.status.${i.status}`)}</span>}
          </span>
          <span className="block truncate text-caption/[inherit] text-subtle">{text.reason(e.reason, e.winningRuleId, view.rules)}</span>
        </span>
        <span className={`shrink-0 text-caption/[inherit] ${e.included ? "font-medium" : "text-muted"}`}>{text.role(e.included ? e.role : null)}</span>
      </li>
    );
  };
  return (
    <div className="mt-3" data-pa-prules-resolution={items ? items.length : "loading"}>
      <h4 className="mb-1 flex items-center gap-2 text-caption/[inherit] font-semibold text-subtle">
        {home && <span className="text-foreground" data-pa-xh-home="">{t("personal-assistants.xh.home", { host: home.label })}</span>}
        {(items || !incomplete) && <span>{t("personal-assistants.prules.result.title", { n: included, total: items?.length ?? 0 })}</span>}
        {changed && <span className="font-normal">{t("personal-assistants.prules.result.draft")}</span>}
      </h4>
      {error && <div className="mb-1 text-caption/[inherit] text-danger" role="alert">{error}</div>}
      {incomplete && (
        <div className="mb-1 text-caption/[inherit] text-warn" role="status" data-pa-xh-incomplete="resolution">
          {t("personal-assistants.xh.incomplete")}
          <button type="button" className="press ml-2 text-accent hover:underline" onClick={() => void first()}>{t("personal-assistants.xh.retry")}</button>
        </div>
      )}
      {!items && !error && !incomplete && <div className="text-caption/[inherit] text-subtle">{t("personal-assistants.rail.loading")}</div>}
      {items && summary && (
        <>
          <div className="rounded-lg border border-border px-3 py-1.5 text-ui/[inherit]" data-pa-prules-summary={summary.count}>
            {t("personal-assistants.prules.result.common", { n: summary.count, reason: text.reason(summary.common.effective.reason, summary.common.effective.winningRuleId, view.rules) ?? "", role: text.role(summary.common.effective.included ? summary.common.effective.role : null) })}
          </div>
          {summary.others.length > 0 && (
            <>
              <h5 className="mt-2 mb-1 text-caption/[inherit] text-subtle" data-pa-prules-others={summary.others.length}>{t("personal-assistants.prules.result.others", { n: summary.others.length })}</h5>
              <ul className="divide-y divide-border rounded-lg border border-border">{summary.others.slice(0, RESOLUTION_OTHERS_SHOWN).map(row)}</ul>
            </>
          )}
        </>
      )}
      {items && !summary && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {items.length === 0 && <li className="px-3 py-2 text-ui/[inherit] text-subtle">{t("personal-assistants.projectsNone")}</li>}
          {items.map(row)}
          {cursor && (
            <li className="px-3 py-1.5 text-caption/[inherit]">
              <button type="button" className="press text-accent hover:underline disabled:opacity-50" disabled={paging} onClick={() => void more()} data-pa-prules-more="">{t("personal-assistants.pscope.loadMore")}</button>
            </li>
          )}
        </ul>
      )}
      {/* One button for both ways, so a manual expand / collapse keeps it where it was on screen (lib/markdownTables keepInPlace). */}
      {items && foldable && (
        <button ref={toggleRef} type="button" aria-expanded={open} data-pa-prules-toggle={open ? "open" : "folded"} onClick={toggle}
          className="press mt-1.5 text-caption/[inherit] text-accent hover:underline">
          {open ? t("personal-assistants.prules.result.collapse") : t("personal-assistants.prules.result.showAll", { total: items.length })}
        </button>
      )}
    </div>
  );
}
