import { isImeComposing } from "../lib/ime";
import { loadProfileList } from "../lib/profileSnapshot";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SessionForkPreview } from "../../../shared/sessionFork";
import { FORK_PREVIEW_FEATURE } from "../../../shared/sessionFork";
import type { AutoPickPreview } from "../../../shared/profileAutoPick";
import { apiFor } from "../bridge";
import { useI18n } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import { worktreeErrorCode, worktreeRetryable } from "@cutex-desktop/cutex-client/worktrees";
import { useTimedLabel } from "../lib/actionProgress";
import { beginForkCreation, useForkStartedAt } from "../lib/forkCreation";
import { forkWorktreeBlocked, MANAGED_WORKTREES_CREATE_FEATURE, useWorktreeBase, worktreeChoiceShown, worktreeErrorWords, type WorktreeChoice as WorktreeChoiceValue } from "../lib/managedWorktrees";
import { WorktreeChoice } from "./WorktreeChoice";
import { Icon } from "@cutex-desktop/ui-icons";
import type { CatalogModel } from "../../../shared/ipc";
import { FORK_OPTIONS_FEATURE, FORK_PROFILE_FEATURE, validReminderLimit, type ForkReminderPolicy, type SessionForkRequest } from "../../../shared/sessionFork";
import { rowHidden } from "../lib/modelVisibility";
import { effortName } from "../lib/effortDisplay";
import { Segmented, Select } from "./settings/Form";
import { ReasonButton } from "./ReasonButton";
import { captureHostAction, onHostReset } from "../lib/hostSwitch";
import { forkErrorKey, forkHistorySize, forkQuota, forkTargets } from "../lib/forkProfile";
import { historySwitchKey } from "../lib/sameServiceRefusal";
import { Button, btn } from "./Button";
import { EntitySelect } from "./EntitySelect";

interface Props {
  hostId: string;
  sessionId: string;
  afterTurnId: string | null;
  sourceName?: string;
  sourceAccount?: string;
  history?: { value: string; label: string }[];
  onBack(): void;
}

const field = "min-w-0 rounded-ctl border border-border bg-background px-2 py-1 text-ui text-foreground outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";
const width = "w-full min-w-0";

export function ForkForm({ sessionId, hostId, afterTurnId: initialTurn, sourceName, sourceAccount, history, onBack }: Props) {
  const [afterTurnId, setTurn] = useState(initialTurn);
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [policy, setPolicy] = useState<ForkReminderPolicy["mode"]>("always");
  const [count, setCount] = useState("3");
  const [catalog, setCatalog] = useState<{ account: string; models: CatalogModel[] | null }>();
  const [createError, setCreateError] = useState<string | null>(null);
  const { t } = useI18n();
  const features = useApp((s) => featuresOf(s, hostId));
  const [profile, setProfile] = useState("");
  const [preview, setPreview] = useState<SessionForkPreview | null>(null);
  const [quota, setQuota] = useState<AutoPickPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const since = useForkStartedAt(hostId, sessionId);
  const busy = since !== undefined;
  const creating = useTimedLabel(since, t("fork.profile.creating"), t);
  const [armed, setArmed] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const current = useRef(captureHostAction(hostId));
  const mounted = useRef(true);
  const quotaFamily = useRef<string | null>(null);
  // managed-worktrees-create-v1: 沿用原目录 / 独立工作树 from the source's committed HEAD (its session Git status).
  const worktreeOk = features.has(MANAGED_WORKTREES_CREATE_FEATURE);
  const source = useApp((s) => { if (!worktreeOk) return undefined; const bar = sidebarOf(s, hostId); return [...(bar?.active ?? []), ...(bar?.retired ?? [])].find((r) => r.cutexSessionId === sessionId); });
  const [worktree, setWorktree] = useState<WorktreeChoiceValue>("source");
  // A Claude source is known only from cutex's refusal (the adapter's fork support is not visible here).
  const [refused, setRefused] = useState(false);
  const worktreeScope = useMemo(() => (worktreeOk ? { kind: "session" as const, id: sessionId } : null), [worktreeOk, sessionId]);
  const worktreeBase = useWorktreeBase(hostId, worktreeScope);
  const worktreeBlocked = worktreeOk && (refused || forkWorktreeBlocked(source) === "runtime") ? t("worktree.runtimeUnsupported") : null;
  const worktreeShown = worktreeOk && worktreeChoiceShown(worktreeBase, worktree);
  const worktreeAsked = worktreeShown && !worktreeBlocked && worktree === "worktree";
  const worktreeBaseSha = worktreeAsked && worktreeBase.state === "ready" ? worktreeBase.sha : null;
  const live = () => mounted.current && current.current();
  const done = onBack;
  const profiles = features.has(FORK_PROFILE_FEATURE);
  const preflight = profiles && features.has(FORK_PREVIEW_FEATURE);
  const options = preflight && features.has(FORK_OPTIONS_FEATURE);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => onHostReset((host) => { if (host === hostId) done(); }), [hostId]);
  useEffect(() => {
    let active = true;
    if (!preflight) { setPreview(null); setLoading(false); setError(null); return; }
    setLoading(true); setError(null); setDetail(null); setArmed(false);
    const api = apiFor(hostId);
    loadProfileList(hostId).then(() => { if (!active || !live()) return null; return api.forkPreview(sessionId, { afterTurnId, ...(profile ? { profile } : {}) }); }).then((value) => {
      if (!value || !active || !live()) return;
      if (value.cutexSessionId !== sessionId || value.afterTurnId !== afterTurnId || value.profile !== (profile || null)) throw new Error("fork preview response mismatch");
      setPreview(value);
      if (value.sourceProviderFamily && quotaFamily.current !== value.sourceProviderFamily && features.has("profile-auto-pick")) {
        const family = value.sourceProviderFamily;
        quotaFamily.current = family;
        setQuota(null);
        void api.profileAutoPick({ provider: family }).then((snapshot) => { if (live() && quotaFamily.current === family) setQuota(snapshot); }).catch(() => {});
      }
    }).catch((e: unknown) => { if (active && live()) { setPreview(null); setError(t(forkErrorKey(e) ?? "fork.error.unknown")); setDetail(e instanceof Error ? e.message : String(e)); } }).finally(() => { if (active && live()) setLoading(false); });
    return () => { active = false; };
  }, [sessionId, hostId, afterTurnId, profile, reload, preflight, options]);
  const choices = forkTargets(preview);
  const cross = !!profile;
  const matching = preview?.profile === (profile || null) && preview.afterTurnId === afterTurnId;
  const size = matching ? forkHistorySize(preview?.historyBytes) : null;
  const eligible = matching && !!preview?.eligible;
  const remaining = profile ? forkQuota(quota, profile) : null;
  const account = profile || preview?.sourceProfile || sourceAccount || "";
  const showOptions = options && matching && eligible;
  const supportsModels = showOptions && preview?.modelOverridesSupported === true;
  const limited = showOptions && preview?.limitedReminderSupported === true;
  useEffect(() => {
    if (!supportsModels || !account) return;
    let active = true;
    setCatalog(undefined);
    void apiFor(hostId).profileModels(account).then(
      view => { if (active) setCatalog({ account, models: view.models.filter(row => !rowHidden(row)) }); },
      () => { if (active) setCatalog({ account, models: null }); },
    );
    return () => { active = false; };
  }, [hostId, account, supportsModels, reload]);
  const models = catalog?.account === account ? catalog.models : undefined;
  const choice = models?.find(m => m.id === model);
  const efforts = choice?.supportedReasoningEfforts ?? [];
  const n = Number(count);
  const invalidCount = policy === "firstN" && (!/^\d+$/.test(count) || !validReminderLimit(n));
  const cleanName = name.trim();
  const invalidName = Array.from(cleanName).length > 128 || /\p{Cc}/u.test(name);
  const checking = preflight && (loading || (!matching && !error));
  const replayBlocked = historySwitchKey(detail) === "sameService.historyBlocked"
    || (matching && !eligible && historySwitchKey(preview?.reason?.code) === "sameService.historyBlocked");
  const validation = replayBlocked ? t("sameService.historyBlocked")
    : invalidName ? t("conversation.fork.nameError")
    : invalidCount ? t("conversation.fork.countError")
    : checking ? t("conversation.fork.checking")
    : (cross && (!eligible || !preflight)) || (matching && !eligible) ? t("conversation.fork.rejected")
    : model && (!supportsModels || !choice) ? t("conversation.fork.modelUnavailable")
    : effort && !efforts.includes(effort) ? t("conversation.fork.effortUnavailable")
    : policy !== "always" && (!showOptions || (policy !== "off" && !limited)) ? t("conversation.fork.reminderUnsupported")
    : worktreeAsked && !worktreeBaseSha ? t("worktree.baseLoading") : null;
  const blocked = busy || !!validation;
  const change = () => { setArmed(false); setCreateError(null); };
  const resetAccount = () => { change(); setModel(""); setEffort(""); setCatalog(undefined); };
  const policyOptions = [
    { value: "off" as const, label: t("conversation.fork.off") },
    ...(limited ? [{ value: "first" as const, label: t("conversation.fork.first") }, { value: "firstN" as const, label: t("conversation.fork.firstN") }] : []),
    { value: "always" as const, label: t("conversation.fork.always") },
  ];
  const defaults = t(cross ? "conversation.fork.accountDefault" : "conversation.fork.keep");
  const modelName = (m: CatalogModel) => m.entryDisplayName || m.displayName || m.id;
  async function submit() {
    if (blocked || !live()) return;
    if (cross && !armed) { setArmed(true); return; }
    const creation = beginForkCreation(hostId, sessionId);
    if (!creation) return;
    let retryable = false;
    setCreateError(null); setDetail(null);
    try {
      const extra: Omit<SessionForkRequest, "afterTurnId" | "profile"> = {};
      if (cleanName) extra.name = cleanName;
      if (supportsModels && model) {
        extra.model = model;
        if (effort) extra.reasoningEffort = effort;
      }
      if (showOptions && policy !== "always") extra.reminderPolicy = policy === "firstN" ? { mode: policy, limit: n } : { mode: policy };
      if (worktreeBaseSha) {
        extra.worktree = { baseSha: worktreeBaseSha };
        extra.requestId = creation.identity.idFor(JSON.stringify({ hostId, sessionId, afterTurnId, profile, extra }));
      }
      const fork = Object.keys(extra).length ? extra : undefined;
      await useApp.getState().forkSession(sessionId, afterTurnId, hostId, profile || undefined, ...(fork ? [fork] as const : []));
      if (live() && creation.current()) done();
    } catch (e) {
      retryable = !!worktreeBaseSha && (!worktreeErrorCode(e) || worktreeRetryable(e));
      if (live() && creation.current()) {
        if (worktreeErrorCode(e) === "worktree_runtime_unsupported") { setRefused(true); setWorktree("source"); }
        // Worktree codes first: forkErrorKey reads any 「unsupported」 as the old fork refusal.
        setCreateError(worktreeErrorWords(t, e) ?? t(forkErrorKey(e) ?? "fork.error.unknown")); setDetail(e instanceof Error ? e.message : String(e)); setArmed(false);
      }
    }
    finally { creation.finish(retryable); }
  }
  const summary = [
    [t("conversation.fork.name"), cleanName || t("conversation.fork.autoName")],
    [t("conversation.fork.account"), account],
    ...(supportsModels ? [[t("conversation.fork.model"), choice ? modelName(choice) : defaults],
      [t("conversation.fork.effort"), effort ? effortName(t, effort) : model ? t("conversation.fork.modelDefault") : defaults]] : []),
    [t("conversation.fork.history"), history?.find(h => h.value === (afterTurnId ?? ""))?.label ?? afterTurnId ?? t("conversation.fork.latest")],
    [t("worktree.choice.label"), worktreeAsked ? t("worktree.choice.worktree") + " · " + worktreeBaseSha?.slice(0, 8) : t("worktree.choice.sourceFork")],
    ...(showOptions ? [[t("conversation.fork.reminder"), policy === "firstN" ? t("conversation.fork.limit", { n }) : policyOptions.find(p => p.value === policy)?.label]] : []),
  ];
  const cancel = () => armed ? change() : done();
  return <form data-fork-page={armed ? "review" : "edit"} aria-label={t("fork.profile.title")} className="flex h-full min-h-0 min-w-0 flex-col"
    onSubmit={e => { e.preventDefault(); void submit(); }}
    onKeyDown={e => {
      if (e.defaultPrevented || isImeComposing(e)) return;
      if (e.key === "Escape" && !busy) { e.preventDefault(); e.stopPropagation(); cancel(); }
    }}>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-2 py-2">
      <Button variant="ghost" size="sm" disabled={busy} onClick={done}>
        <Icon name="collapsed" size="sm" className="rotate-180" />{t("conversation.agentPage.progress")}
      </Button>
      <h2 className="mr-auto text-ui font-medium">{t("conversation.fork.title")}</h2>
      {preflight && !armed && <Button size="sm" disabled={busy || loading} onClick={() => { resetAccount(); setPolicy("always"); setReload(v => v + 1); }}>{t("fork.profile.refresh")}</Button>}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-3 text-ui" data-fork-scroll="">
      {armed && <section className="space-y-4 py-3" data-fork-summary="">
        <h3 className="font-medium">{t("conversation.fork.reviewTitle")}</h3>
        <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-3 gap-y-3">
          {summary.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="wrap-anywhere">{v}</dd></div>)}
        </dl>
      </section>}
      <section hidden={armed} className="space-y-3 py-3">
        <label className="block text-xs text-muted">{t("conversation.fork.name")}
          <input className={field + " mt-1 block w-full"} data-fork-name="" value={name} disabled={busy} aria-invalid={invalidName}
            placeholder={sourceName ? sourceName + " (fork)" : t("conversation.fork.autoName")} onChange={e => { change(); setName(e.target.value); }} />
        </label>
        {profiles && <div>
          <div className="text-xs text-muted">{t("conversation.fork.account")}</div>
          <span className="mt-1.5 block"><EntitySelect label={t("fork.profile.profileLabel")} value={profile} disabled={busy} onChange={(v) => { if (v === profile) return; resetAccount(); setProfile(v); setError(null); }}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50" popoverWidth="w-72"
        options={[{ value: "", label: `${t("fork.profile.sameProfile")}${preview?.sourceProfile ? ` · ${preview.sourceProfile}` : ""}`, entity: preview?.sourceProfile ? { kind: "profile" as const, ref: preview.sourceProfile, hostId } : null },
          ...choices.map((p) => ({ value: p.name, label: p.name, entity: { kind: "profile" as const, ref: p.id, hostId } })),
          ...(profile && !choices.some((p) => p.name === profile) ? [{ value: profile, label: profile, disabled: true }] : [])]} /></span>
        </div>}
        {loading && <p role="status" className="text-xs text-subtle">{t("fork.profile.profilesLoading")}</p>}
        {!loading && preview && choices.length === 0 && <p className="text-xs text-subtle">{t("fork.profile.noAlternatives")}</p>}
        {supportsModels && account && <>
          <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(135px,100%),1fr))" }}>
            <div className="min-w-0 space-y-1">
              <div className="text-xs text-muted">{t("conversation.fork.model")}</div>
              <Select label={t("conversation.fork.model")} data-fork-model="" width={width} value={model} disabled={busy}
                options={[{ value: "", label: defaults }, ...(models ?? []).map(m => ({ value: m.id, label: modelName(m) }))]}
                onChange={v => { change(); setModel(v); setEffort(""); }} />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-xs text-muted">{t("conversation.fork.effort")}</div>
              {efforts.length > 0 ? <Select label={t("conversation.fork.effort")} data-fork-effort="" width={width} value={effort} disabled={busy}
                options={[{ value: "", label: t("conversation.fork.modelDefault") }, ...efforts.map(value => ({ value, label: effortName(t, value) }))]}
                onChange={v => { change(); setEffort(v); }} /> : <p className="py-1 text-ui">{model ? "—" : defaults}</p>}
            </div>
          </div>
          {models === undefined && <p role="status" className="text-xs text-subtle">{t("conversation.fork.loading")}</p>}
          {models === null && <p role="alert" className="text-xs text-danger-text">{t("conversation.fork.unavailable")}</p>}
        </>}
      </section>
      {cross && <div className="space-y-2 rounded-lg border border-border bg-surface-2 p-3 text-xs" data-fork-confirm="">
      <p title={preview?.historyBytesMeaning}>{size ? t("fork.profile.historySize", { size }) : t("fork.profile.historyUnknown")}</p>
      <p className="text-subtle">{t("fork.profile.sizeEstimate")}</p>
      {preview?.coldCache !== false && <p>{t("fork.profile.coldCache")}</p>}
      {remaining !== null && <p>{t("fork.profile.quota", { n: Math.round(remaining) })}</p>}
      {!loading && matching && preview && !preview.eligible && <p role="alert" className="text-danger-text">{t(forkErrorKey(preview.reason?.code ?? "") ?? "fork.error.disallowed")}</p>}
    </div>}
      {history && !armed && <section className="space-y-3 border-t border-border py-3">
        <div className="space-y-1">
          <div className="text-xs text-muted">{t("conversation.fork.history")}</div>
          <Select width={width} data-fork-history="" label={t("conversation.fork.history")} value={afterTurnId ?? ""} disabled={busy}
            options={history} onChange={v => { change(); setTurn(v || null); }} />
        </div>
      </section>}
      {worktreeShown && !armed && <div className="pb-3"><WorktreeChoice fork value={worktree} onChange={v => { change(); setWorktree(v); }} base={worktreeBase} hostId={hostId} blocked={worktreeBlocked} disabled={busy} /></div>}
      {showOptions && !armed && <section className="space-y-2 border-t border-border py-3" data-fork-policy="">
        <h3 className="font-medium">{t("conversation.fork.reminder")}</h3>
        <Segmented wrap label={t("conversation.fork.reminder")} value={policy} options={policyOptions} disabled={busy}
          onChange={v => { change(); setPolicy(v); }} />
        {policy === "firstN" && <label className="flex flex-wrap items-center gap-2 text-xs text-muted">{t("conversation.fork.count")}
          <input type="number" min={1} max={0xffffffff} step={1} className={field + " w-28"} value={count} disabled={busy} aria-invalid={invalidCount}
            onChange={e => { change(); setCount(e.target.value); }} />
        </label>}
        <p className="text-xs leading-relaxed text-muted">
          {t(policy === "off" ? "conversation.fork.offHint" : "conversation.fork.hint")}
          {limited ? (policy === "firstN" || policy === "first") && " " + t("conversation.fork.countHint") : " " + t("conversation.fork.legacyHint")}
        </p>
      </section>}
      {!cross && preview && !preview.eligible && <p role="status" className="text-xs text-subtle">{t(forkErrorKey(preview.reason?.code ?? "") ?? "fork.error.disallowed")}</p>}
      {detail && <details className="text-xs text-subtle"><summary>{t("fork.profile.errorDetails")}</summary><p className="selectable mt-1 break-all whitespace-pre-wrap">{detail}</p></details>}
    </div>
    <div className="shrink-0 space-y-2 border-t border-border px-3 py-2">
      <p className="text-xs text-subtle">{t("fork.profile.boundary")}</p>
      {(error || createError || (!checking && validation)) && <p role="alert" className="text-xs text-danger-text">{createError || error || validation}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button disabled={busy} onClick={cancel}>{t(armed ? "conversation.fork.back" : "dialog.cancel")}</Button>
        <ReasonButton type="submit" disabled={busy} reason={validation} className={btn({ variant: "primary", wrap: true })}>
          {creating ?? t(armed ? "fork.profile.confirm" : cross ? "conversation.fork.review" : "conversation.fork.create")}
        </ReasonButton>
      </div>
    </div>
  </form>;
}
