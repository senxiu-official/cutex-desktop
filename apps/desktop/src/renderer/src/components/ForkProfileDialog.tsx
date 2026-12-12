import { isImeComposing } from "../lib/ime";
import { loadProfileList } from "../lib/profileSnapshot";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SessionForkPreview } from "../../../shared/sessionFork";
import { FORK_PREVIEW_FEATURE } from "../../../shared/sessionFork";
import type { AutoPickPreview } from "../../../shared/profileAutoPick";
import { apiFor } from "../bridge";
import { useI18n } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import { RequestIdentity, worktreeErrorCode, worktreeRetryable } from "@cutex-desktop/cutex-client/worktrees";
import { forkWorktreeBlocked, MANAGED_WORKTREES_CREATE_FEATURE, useWorktreeBase, worktreeChoiceShown, worktreeErrorWords, type WorktreeChoice as WorktreeChoiceValue } from "../lib/managedWorktrees";
import { WorktreeChoice } from "./WorktreeChoice";
import { closeDialog } from "../lib/contextMenu";
import { captureHostAction, onHostReset } from "../lib/hostSwitch";
import { forkErrorKey, forkHistorySize, forkQuota, forkTargets } from "../lib/forkProfile";
import { Button } from "./Button";
import { EntitySelect } from "./EntitySelect";

/** One owner choice, then an inline second click for a different profile; never creates a preview fork. */
export function ForkProfileDialog({ sessionId, hostId, afterTurnId, resolve }: { sessionId: string; hostId: string; afterTurnId: string | null; resolve(value: null): void }) {
  const { t } = useI18n();
  const features = useApp((s) => featuresOf(s, hostId));
  const [profile, setProfile] = useState("");
  const [preview, setPreview] = useState<SessionForkPreview | null>(null);
  const [quota, setQuota] = useState<AutoPickPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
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
  const forkIdentity = useRef(new RequestIdentity(() => crypto.randomUUID()));
  const live = () => mounted.current && current.current();
  const done = () => { closeDialog(); resolve(null); };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => onHostReset((host) => { if (host === hostId) done(); }), [hostId]);
  useEffect(() => {
    let active = true;
    if (!features.has(FORK_PREVIEW_FEATURE)) { setError(t("fork.error.unsupported")); return; }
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
  }, [sessionId, hostId, afterTurnId, profile, reload, features.has(FORK_PREVIEW_FEATURE)]);
  const choices = forkTargets(preview);
  const cross = !!profile;
  const matching = preview?.profile === (profile || null);
  const size = matching ? forkHistorySize(preview?.historyBytes) : null;
  const eligible = matching && !!preview?.eligible;
  const remaining = profile ? forkQuota(quota, profile) : null;
  const blocked = busy || (cross && (loading || !eligible)) || (worktreeAsked && !worktreeBaseSha);
  async function submit() {
    if (blocked || !live()) return;
    if (cross && !armed) { setArmed(true); return; }
    setBusy(true); setError(null); setDetail(null);
    try {
      // A retry of the same fork (same source, turn, profile and base on this host) keeps its requestId.
      const fork = worktreeBaseSha ? { worktree: { baseSha: worktreeBaseSha }, requestId: forkIdentity.current.idFor(JSON.stringify({ hostId, sessionId, afterTurnId, profile, baseSha: worktreeBaseSha })) } : undefined;
      try {
        await useApp.getState().forkSession(sessionId, afterTurnId, hostId, profile || undefined, ...(fork ? [fork] as const : []));
      } catch (e) {
        if (fork && worktreeErrorCode(e) && !worktreeRetryable(e)) forkIdentity.current.settle();
        throw e;
      }
      forkIdentity.current.settle();
      if (live()) done();
    } catch (e) {
      if (live()) {
        if (worktreeErrorCode(e) === "worktree_runtime_unsupported") { setRefused(true); setWorktree("source"); }
        // Worktree codes first: forkErrorKey reads any 「unsupported」 as the old fork refusal.
        setError(worktreeErrorWords(t, e) ?? t(forkErrorKey(e) ?? "fork.error.unknown")); setDetail(e instanceof Error ? e.message : String(e)); setArmed(false);
      }
    }
    finally { if (live()) setBusy(false); }
  }
  return <form aria-label={t("fork.profile.title")} className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }} onKeyDown={(e) => { if (isImeComposing(e)) return; if (e.key === "Escape" && !busy) { e.preventDefault(); done(); } }}>
    <h2 className="text-sm font-medium">{t("fork.profile.title")}</h2>
    <label className="block text-xs text-muted">{t("fork.profile.profileLabel")}
      <span className="mt-1.5 block"><EntitySelect autoFocus label={t("fork.profile.profileLabel")} value={profile} disabled={busy} onChange={(v) => { setProfile(v); setArmed(false); setError(null); }}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50" popoverWidth="w-72"
        options={[{ value: "", label: `${t("fork.profile.sameProfile")}${preview?.sourceProfile ? ` · ${preview.sourceProfile}` : ""}`, entity: preview?.sourceProfile ? { kind: "profile" as const, ref: preview.sourceProfile, hostId } : null },
          ...choices.map((p) => ({ value: p.name, label: p.name, entity: { kind: "profile" as const, ref: p.id, hostId } })),
          ...(profile && !choices.some((p) => p.name === profile) ? [{ value: profile, label: profile, disabled: true }] : [])]} /></span>
    </label>
    <div className="flex justify-end"><Button size="sm" disabled={busy || loading} onClick={() => setReload(v => v + 1)}>{t("fork.profile.refresh")}</Button></div>
    {loading && <p role="status" className="text-xs text-subtle">{t("fork.profile.profilesLoading")}</p>}
    {!loading && preview && choices.length === 0 && <p className="text-xs text-subtle">{t("fork.profile.noAlternatives")}</p>}
    {cross && <div className="space-y-2 rounded-lg border border-border bg-surface-2 p-3 text-xs" data-fork-confirm="">
      <p title={preview?.historyBytesMeaning}>{size ? t("fork.profile.historySize", { size }) : t("fork.profile.historyUnknown")}</p>
      <p className="text-subtle">{t("fork.profile.sizeEstimate")}</p>
      {preview?.coldCache !== false && <p>{t("fork.profile.coldCache")}</p>}
      {remaining !== null && <p>{t("fork.profile.quota", { n: Math.round(remaining) })}</p>}
      {!loading && matching && preview && !preview.eligible && <p role="alert" className="text-danger">{t(forkErrorKey(preview.reason?.code ?? "") ?? "fork.error.disallowed")}</p>}
    </div>}
    {worktreeShown && <WorktreeChoice fork value={worktree} onChange={(v) => { setWorktree(v); setError(null); setDetail(null); }} base={worktreeBase} hostId={hostId} blocked={worktreeBlocked} disabled={busy} />}
    <p className="text-xs text-subtle">{t("fork.profile.boundary")}</p>
    {!cross && preview && !preview.eligible && <p role="status" className="text-xs text-subtle">{t(forkErrorKey(preview.reason?.code ?? "") ?? "fork.error.disallowed")}</p>}
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    {detail && <details className="text-xs text-subtle"><summary>{t("fork.profile.errorDetails")}</summary><p className="selectable mt-1 break-all whitespace-pre-wrap">{detail}</p></details>}
    <div className="flex justify-end gap-2"><Button disabled={busy} onClick={done}>{t("dialog.cancel")}</Button><Button type="submit" variant="primary" disabled={blocked}>{t(busy ? "fork.profile.creating" : armed ? "fork.profile.confirm" : "fork.profile.create")}</Button></div>
  </form>;
}
