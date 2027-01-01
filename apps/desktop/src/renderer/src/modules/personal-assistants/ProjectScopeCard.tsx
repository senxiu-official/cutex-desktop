// 项目范围 (owner 2026-11-28, Alice v4): the projects this assistant manages are not a checklist but rules — 全部项目,
// a host, a sidebar folder (later project tags) — each 包含 or 排除, plus per-project exceptions (总是包含 / 总是排除).
// Matching projects are covered by themselves, new ones included. Below, read-only: the projects in effect (the host's
// result once saved; while editing, this app's preview by the same order: ./scopeRules projectScopeOf). Shown only on
// hosts announcing the r301 contract (PA_PROJECT_SCOPE_FEATURE); everywhere else 设置 keeps its project list.
// A folder rule names the folder by id; cutex takes its members from its folder catalog, which this app writes from the
// owner's sidebar folders before saving rules that name them and keeps in step afterwards by itself (./folderSync; its
// state is a line in the card's ⓘ, with 重试 when a write failed). Until
// cross-host scope exists, only the assistant's own host is offered (cutex refuses other hosts' projects).
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { Button, InfoTip, Section, Segmented } from "../../components/settings/Form";
import type { PaView } from "../../../../shared/personalAssistants";
import { openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { paErrorCode, refKey, STALE_CODES, type PaProjectRef } from "../../lib/personalAssistants";
import { useRetryId } from "./retryId";
import { useUiPrefs } from "../../lib/prefs";
import { hostKey } from "../../lib/hostKeys";
import { paHostKeys, usePaAgentsVersion } from "../../lib/paNames";
import { phase1 } from "./phase1Api";
import { PA_PROJECT_SCOPE_RULES_MAX as RULES_MAX, type PaProjectFolders, type PaProjectScope, type PaProjectScopeRule, type PaProjectScopeTarget, type PaScopeEffect } from "./phase1Contract";
import { paErrorText, projectName, usePaTick, type PaHost } from "./paHooks";
import { paFeatures } from "../../lib/personalAssistants";
import { folderMembers, newRuleId, projectScopeOf, type ScopeWhy } from "./scopeRules";
import { syncFoldersNow, useFolderSync } from "./folderSync";
import { scopeMenu } from "./scopePicker";

interface Draft {
  rules: PaProjectScopeRule[];
  include: PaProjectRef[];
  exclude: PaProjectRef[];
}
const draftOf = (s: PaProjectScope): Draft => ({ rules: s.rules, include: s.include, exclude: s.exclude });
const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);
const SCOPE_REFRESH_MS = 5000;
const groupIds = (rules: readonly PaProjectScopeRule[]) => [...new Set(rules.flatMap((r) => (r.scope.kind === "group" ? [r.scope.groupId] : [])))];

/** `onEffective`: the saved projects in effect (the pages read so far), for 各项目的角色 below it (./ScopeAndRoles). */
export function ProjectScopeCard({ hostId, view, hosts, readOnly, onEffective }: { hostId: string; view: PaView; hosts: readonly PaHost[]; readOnly: boolean; onEffective?(refs: readonly PaProjectRef[]): void }) {
  const { t } = useI18n();
  const a = view.assistant;
  const host = hosts.find((h) => h.hostId === hostId);
  const online = !!host?.online;
  const [saved, setSaved] = useState<PaProjectScope | null | undefined>(undefined);
  const [draft, setDraft] = useState<Draft>({ rules: [], include: [], exclude: [] });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "error"; text: string; conflict?: boolean } | null>(null);
  const [catalog, setCatalog] = useState<PaProjectFolders | null>(null);
  /** Later pages of the saved `effective` list (r301 GET .../project-scope/effective?cursor=), for `saved.revision`. */
  const [more, setMore] = useState<{ revision: number; items: PaProjectRef[]; nextCursor: string | null } | null>(null);
  const [paging, setPaging] = useState(false);
  const { sidebarSections } = useUiPrefs();
  const paVersion = usePaAgentsVersion((s) => s.version);
  const load = (conflict = false) =>
    phase1.projectScope(hostId, host?.featureSet, a.id).then(
      (s) => {
        setSaved(s);
        setMore(null);
        if (s) setDraft(draftOf(s));
        setNote(s && conflict ? { tone: "warn", text: t("personal-assistants.form.stale") } : null);
        if (s && groupIds(s.rules).length) void phase1.projectFolders(hostId).then(setCatalog, () => setCatalog(null));
        return !!s;
      },
      (e: unknown) => {
        setSaved(null);
        const error = paErrorText(e, t);
        setNote({ tone: "error", conflict, text: conflict ? t("personal-assistants.form.reloadFailed", { error }) : error });
        return false;
      },
    );
  useEffect(() => {
    if (online) void load();
  }, [hostId, a.id, online, host?.featureSet]); // eslint-disable-line react-hooks/exhaustive-deps -- read on open
  // Changed elsewhere (proposed area `projectScope`; a project added or archived changes `effective`): read again,
  // keeping an unsaved draft.
  const tick = usePaTick(hostId, a.id, "projectScope", "assistant");
  // r301 `scopeRefreshPending`: the last committed scope while cutex recomputes; read again once a little later (the
  // `projectScope` event usually comes first).
  useEffect(() => {
    if (!saved?.scopeRefreshPending || !online) return;
    const timer = setTimeout(() => void load(), SCOPE_REFRESH_MS);
    return () => clearTimeout(timer);
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps -- one re-read per pending reply
  const saveId = useRetryId("project-scope");
  const folderSync = useFolderSync((s) => s.byHost[hostId]);
  const crossHost = paFeatures(host?.featureSet).crossHost;
  // The hosts whose projects may be named: all paired ones with cross-host scope, else only the assistant's own.
  const reach = crossHost ? hosts : hosts.filter((h) => h.hostId === hostId);
  useEffect(() => {
    if (!tick || !online || !saved) return;
    if (same(draft, draftOf(saved))) void load();
    else setNote({ tone: "warn", text: t("personal-assistants.form.changedElsewhere") });
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps -- only on a change event
  const instanceOf = (id: string) => hosts.find((h) => h.hostId === id)?.instanceId ?? null;
  const hostOf = (instanceId: string) => hosts.find((h) => h.instanceId === instanceId);
  // Every project this app knows on the paired hosts, without the assistants' own coordination projects.
  const all = useMemo(() => {
    const own = paHostKeys().projects;
    return reach.flatMap((h) => (h.instanceId ? h.projects.filter((p) => !own.has(hostKey(h.hostId, p.project_id))).map((p) => ({ instanceId: h.instanceId!, projectId: p.project_id })) : []));
  }, [hosts, paVersion, crossHost]); // eslint-disable-line react-hooks/exhaustive-deps
  const reachable = new Set(reach.flatMap((h) => (h.instanceId ? [h.instanceId] : [])));
  const members = (groupId: string) => folderMembers(sidebarSections.find((s) => s.id === groupId)?.members ?? [], instanceOf).filter((r) => reachable.has(r.instanceId));
  /** The folders the rules name go into cutex's catalog now (kept in step from then on by ./folderSync). */
  const syncFolders = async (rules: readonly PaProjectScopeRule[]): Promise<PaProjectFolders | null> => {
    const ids = groupIds(rules);
    if (!ids.length) return null;
    const out = await syncFoldersNow(hostId, ids);
    if (out) setCatalog(out);
    return out;
  };
  useEffect(() => {
    if (saved) onEffective?.(more && more.revision === saved.revision ? [...saved.effective, ...more.items] : saved.effective);
  }, [saved, more]); // eslint-disable-line react-hooks/exhaustive-deps -- report on a new read only
  const scoped = useMemo(() => projectScopeOf(draft.rules, draft.include, draft.exclude, all, members), [draft, all, sidebarSections, hosts]); // eslint-disable-line react-hooks/exhaustive-deps
  if (saved === null && !note) return null;
  // ⓘ: what the scope is, then whether the folder catalog follows the sidebar (only once cutex holds folders).
  const syncLine = folderSync && (folderSync.state !== "synced" || (catalog?.folders.length ?? 0) > 0)
    ? t(`personal-assistants.pscope.folderSync.${folderSync.state}` as MessageKey, { time: folderSync.at ? new Date(folderSync.at).toLocaleTimeString() : "" })
    : null;
  const title = (
    <span className="inline-flex items-center">
      {t("personal-assistants.pscope.title")}
      <InfoTip>
        {t("personal-assistants.pscope.info")}
        {syncLine && <span className="mt-1 block" data-pa-folder-sync={folderSync?.state}>{syncLine}</span>}
      </InfoTip>
    </span>
  );
  if (saved === undefined) return <Section title={title}><div className="py-1.5 text-ui/[inherit] text-subtle">{t("personal-assistants.rail.loading")}</div></Section>;
  if (!saved) return (
    <Section title={title}>
      <div className="py-1.5 text-ui/[inherit] text-danger" role="alert">{note?.text}</div>
      {online && <Button size="sm" disabled={busy} onClick={() => { setBusy(true); void load(note?.conflict).finally(() => setBusy(false)); }}>{t("personal-assistants.refresh")}</Button>}
    </Section>
  );
  const changed = !same(draft, draftOf(saved));
  const name = (ref: PaProjectRef) => projectName(hostOf(ref.instanceId), ref.projectId);
  const targetText = (s: PaProjectScopeTarget) =>
    s.kind === "all" ? t("personal-assistants.pscope.all")
      : s.kind === "host" ? t("personal-assistants.pscope.host", { host: hostOf(s.instanceId)?.label ?? s.instanceId })
        : t("personal-assistants.pscope.group", { name: sidebarSections.find((x) => x.id === s.groupId)?.name ?? catalog?.folders.find((f) => f.id === s.groupId)?.name ?? s.name ?? s.groupId });
  const whyText = (why: ScopeWhy) => {
    if (why.kind === "rule") {
      const r = draft.rules.find((x) => x.id === why.ruleId);
      return t("personal-assistants.pscope.why.rule", { rule: r ? `${t(`personal-assistants.pscope.${r.effect}` as MessageKey)} ${targetText(r.scope)}` : "" });
    }
    return t(`personal-assistants.pscope.why.${why.kind}` as MessageKey);
  };
  const setRules = (rules: PaProjectScopeRule[]) => setDraft((d) => ({ ...d, rules }));
  const addRule = (scope: PaProjectScopeTarget) => setRules([...draft.rules, { id: newRuleId(), scope, effect: "include" }]);
  const ruleMenu = (el: HTMLElement) => {
    const has = (s: PaProjectScopeTarget) => draft.rules.some((r) => (r.scope.kind === "group" && s.kind === "group" ? r.scope.groupId === s.groupId : JSON.stringify(r.scope) === JSON.stringify(s)));
    openMenuFrom(el, scopeMenu(t, {
      hosts: reach.flatMap((h) => (h.instanceId ? [{ instanceId: h.instanceId, label: h.label }] : [])),
      folders: sidebarSections,
      taken: has,
      onPick: addRule,
    }));
  };
  const setException = (ref: PaProjectRef, to: "include" | "exclude" | null) => setDraft((d) => {
    const key = refKey(ref);
    const include = d.include.filter((r) => refKey(r) !== key), exclude = d.exclude.filter((r) => refKey(r) !== key);
    return { ...d, include: to === "include" ? [...include, ref] : include, exclude: to === "exclude" ? [...exclude, ref] : exclude };
  });
  const exceptionMenu = (el: HTMLElement) => {
    const byHost = reach.filter((h) => h.instanceId).map((h) => ({ h, refs: all.filter((r) => r.instanceId === h.instanceId) })).filter((x) => x.refs.length);
    const projectItems = (refs: PaProjectRef[]): MenuEntry[] => refs.map((ref) => ({
      label: name(ref), onSelect: () => {}, submenu: [
        { label: t("personal-assistants.pscope.alwaysIn"), disabled: draft.include.some((r) => refKey(r) === refKey(ref)), onSelect: () => setException(ref, "include") },
        { label: t("personal-assistants.pscope.alwaysOut"), disabled: draft.exclude.some((r) => refKey(r) === refKey(ref)), onSelect: () => setException(ref, "exclude") },
      ],
    }));
    openMenuFrom(el, byHost.length === 1 ? projectItems(byHost[0]!.refs) : byHost.map(({ h, refs }) => ({ label: h.label, onSelect: () => {}, submenu: projectItems(refs) })));
  };
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      await syncFolders(draft.rules);
      const input = { expectedRevision: saved.revision, ...draft };
      const next = await phase1.saveProjectScope(hostId, a.id, { actionId: saveId.next(input), ...input }).catch((e: unknown) => { saveId.settle(e); throw e; });
      saveId.settle();
      setSaved(next);
      setMore(null);
      setDraft(draftOf(next));
      setNote({ tone: "ok", text: t("personal-assistants.form.saved") });
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) {
        await load(true);
      } else setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const locked = readOnly || busy;
  // Failure recovery: the automatic sync failed (refused, or no answer yet); 重试 runs it now.
  const syncFailed = folderSync?.state === "failed" || (folderSync?.state === "pending" && !!folderSync.error);
  const resync = async () => {
    setBusy(true);
    setNote(null);
    try {
      const out = await syncFoldersNow(hostId, groupIds(saved.rules));
      if (out) setCatalog(out);
      if (await load()) setNote({ tone: "ok", text: t("personal-assistants.pscope.synced") });
    } catch (e) {
      setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const folderName = (id: string) => sidebarSections.find((x) => x.id === id)?.name ?? catalog?.folders.find((f) => f.id === id)?.name ?? id;
  // Saved and unchanged: the host's list (with the pages read so far); while editing: this app's preview.
  const pages = more && more.revision === saved.revision ? more : null;
  const shown = changed ? scoped.filter((p) => p.covered).map((p) => p.ref) : pages ? [...saved.effective, ...pages.items] : saved.effective;
  const nextCursor = pages ? pages.nextCursor : saved.nextCursor;
  const loadMore = async () => {
    if (!nextCursor) return;
    setPaging(true);
    try {
      const page = await phase1.projectScopeEffective(hostId, a.id, nextCursor);
      // Changed in between: the first page is stale too, so read the scope again.
      if (page.revision !== saved.revision) await load();
      else setMore({ revision: saved.revision, items: [...(pages?.items ?? []), ...page.items], nextCursor: page.nextCursor });
    } catch (e) {
      setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setPaging(false);
    }
  };
  const why = new Map(scoped.map((p) => [refKey(p.ref), p.why]));
  const chip = (ref: PaProjectRef, tone: "in" | "out", onRemove?: () => void) => (
    <span key={refKey(ref)} className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs ${tone === "in" ? "border-border text-foreground" : "border-dashed border-border text-muted line-through decoration-subtle"}`} data-tip={why.has(refKey(ref)) ? whyText(why.get(refKey(ref))!) : undefined} data-pa-pscope-chip={tone}>
      <span className="truncate">{name(ref)}</span>
      {reach.length > 1 && <span className="shrink-0 text-subtle">· {hostOf(ref.instanceId)?.label ?? ref.instanceId}</span>}
      {onRemove && !locked && <button type="button" className="press -mr-0.5 rounded text-subtle hover:text-foreground" aria-label={t("personal-assistants.pscope.remove")} onClick={onRemove}><Icon name="close" size="xs" /></button>}
    </span>
  );
  return (
    <div data-pa-project-scope="">
      <Section pin title={title} actions={<Button primary disabled={locked || !changed} onClick={() => void save()}>{t("personal-assistants.form.save")}</Button>}>
        {!changed && saved.scopeRefreshPending && <div className="mb-2 text-caption/[inherit] text-subtle" role="status" data-pa-pscope-refreshing="">{t("personal-assistants.pscope.refreshing")}</div>}
        {!changed && !saved.ready && (
          <div className="mb-2 text-caption/[inherit] text-warn" role="status" data-pa-pscope-not-ready="">
            {saved.unresolvedGroups.length ? t("personal-assistants.pscope.unresolved", { names: saved.unresolvedGroups.map(folderName).join(t("personal-assistants.pscope.sep")) }) : t("personal-assistants.pscope.notReady")}
            {!readOnly && saved.unresolvedGroups.some((id) => sidebarSections.some((x) => x.id === id)) && <button type="button" className="press ml-2 text-accent hover:underline" disabled={busy} onClick={() => void resync()}>{t("personal-assistants.pscope.sync")}</button>}
          </div>
        )}
        {syncFailed && (
          <div className="mb-2 text-caption/[inherit] text-warn" role="status" data-pa-pscope-sync-failed="">
            {t("personal-assistants.pscope.syncFailed", { error: paErrorText(folderSync!.error, t) })}
            {!readOnly && <button type="button" className="press ml-2 text-accent hover:underline" disabled={busy} onClick={() => void resync()}>{t("personal-assistants.pscope.retry")}</button>}
          </div>
        )}
        {note && <div className={`mb-2 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status">{note.text}</div>}
        <div className="flex flex-col gap-1.5 border-b border-border/60 pb-2" data-pa-pscope-rules="">
          <div className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">{t("personal-assistants.pscope.rules")}</span>
            <button type="button" disabled={locked || draft.rules.length >= RULES_MAX} title={draft.rules.length >= RULES_MAX ? t("personal-assistants.scope.full", { n: RULES_MAX }) : undefined} className="press inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-accent hover:bg-surface-2 disabled:opacity-50" onClick={(e) => ruleMenu(e.currentTarget)} data-pa-pscope-add-rule="">
              <Icon name="add" size="xs" />{t("personal-assistants.pscope.addRule")}
            </button>
          </div>
          {draft.rules.length === 0 && <div className="text-caption/[inherit] text-subtle">{t("personal-assistants.pscope.noRules")}</div>}
          {draft.rules.map((r) => (
            <div key={r.id} className="flex min-w-0 items-center gap-2 pl-1" data-pa-pscope-rule={r.scope.kind}>
              <Segmented<PaScopeEffect> value={r.effect} disabled={locked} label={targetText(r.scope)}
                options={[{ value: "include", label: t("personal-assistants.pscope.include") }, { value: "exclude", label: t("personal-assistants.pscope.exclude") }]}
                onChange={(effect) => setRules(draft.rules.map((x) => (x.id === r.id ? { ...x, effect } : x)))} />
              <span className="min-w-0 flex-1 truncate text-ui/[inherit]">{targetText(r.scope)}</span>
              {!locked && <button type="button" className="press rounded p-0.5 text-subtle hover:text-foreground" aria-label={t("personal-assistants.pscope.remove")} onClick={() => setRules(draft.rules.filter((x) => x.id !== r.id))}><Icon name="close" /></button>}
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 border-b border-border/60 py-2" data-pa-pscope-exceptions="">
          <div className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">{t("personal-assistants.pscope.exceptions")}</span>
            <button type="button" disabled={locked || all.length === 0} className="press inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-accent hover:bg-surface-2 disabled:opacity-50" onClick={(e) => exceptionMenu(e.currentTarget)} data-pa-pscope-add-exception="">
              <Icon name="add" size="xs" />{t("personal-assistants.pscope.addException")}
            </button>
          </div>
          {draft.include.length + draft.exclude.length === 0 ? (
            <div className="text-caption/[inherit] text-subtle">{t("personal-assistants.pscope.noExceptions")}</div>
          ) : (
            <div className="flex flex-wrap gap-1 pl-1">
              {draft.include.map((ref) => chip(ref, "in", () => setException(ref, null)))}
              {draft.exclude.map((ref) => chip(ref, "out", () => setException(ref, null)))}
            </div>
          )}
        </div>
        <div className="pt-2" data-pa-pscope-effective={changed ? "draft" : "saved"}>
          <div className="flex items-center gap-2 text-sm">
            <span>{t("personal-assistants.pscope.effective", { n: shown.length })}</span>
            {changed && <span className="text-caption/[inherit] text-subtle">{t("personal-assistants.pscope.draftNote")}</span>}
          </div>
          {shown.length === 0 ? (
            <div className="mt-1 text-caption/[inherit] text-subtle">{t("personal-assistants.pscope.effectiveNone")}</div>
          ) : (
            <div className="mt-1 flex flex-wrap gap-1">{shown.map((ref) => chip(ref, "in"))}</div>
          )}
          {!changed && nextCursor && (
            <div className="mt-1 flex items-center gap-2 text-caption/[inherit] text-subtle" data-pa-pscope-more="">
              <span>{t("personal-assistants.pscope.more", { n: shown.length })}</span>
              <button type="button" className="press text-accent hover:underline disabled:opacity-50" disabled={paging} onClick={() => void loadMore()} data-pa-pscope-load-more="">{t("personal-assistants.pscope.loadMore")}</button>
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}
