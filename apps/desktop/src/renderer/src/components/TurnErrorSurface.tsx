// Turn-error surface (lib/turnErrorSurface; cutex `turn-error-surface`): the agent list's small error badge
// and the conversation header's banner for an agent whose last turn failed. Both read the session
// resource's `activity.lastTurnError`. The banner also hides after a later turn starts or the owner
// closes it. The badge goes once a later turn started or the agent was opened (lib/turnErrorBanner
// settleTurnErrorBadge); timeline history stays either way.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { TurnFailureKind } from "@cutex-desktop/cutex-client";
import { Icon } from "@cutex-desktop/ui-icons";
import type { SessionResource } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { featuresOf, sidebarOf, useApp, viewOf } from "../store";
import { dismissTurnErrorBanner, laterTurnStarted, settleTurnErrorBadge, useTurnErrorBadgeSettled, useTurnErrorBannerDismissed } from "../lib/turnErrorBanner";
import { failureReason, isUnauthorizedFamily, lastTurnErrorOf, offersRelogin, turnCredential, turnErrorSummary, turnErrorSurfaceOn, type LastTurnError, type TurnCredential } from "../lib/turnErrorSurface";
import { cachedProfileList, onProfileListChange } from "../lib/profileSnapshot";
import { jumpToTurn } from "../lib/jump";
import { profileOf } from "../lib/agentList";
import { setSettingsHost } from "../lib/settingsHost";

/** The agent's last failed turn when its host shows the turn-error surface (else null). */
export function useLastTurnError(hostId: string | null | undefined, session: Pick<SessionResource, "activity"> | null | undefined): LastTurnError | null {
  const on = useApp((s) => turnErrorSurfaceOn(featuresOf(s, hostId)));
  const activity = session?.activity;
  return useMemo(() => (on ? lastTurnErrorOf({ activity: activity ?? null }) : null), [on, activity]);
}

const noSubscription = () => () => {};
function useCredential(session: SessionResource | undefined, host: string): TurnCredential {
  const name = session && !session.launchBinding ? profileOf(session) : null;
  const auth = useSyncExternalStore(name ? onProfileListChange : noSubscription, () => name
    ? cachedProfileList(host)?.profiles.find(p => p.name === name || p.id === name)?.authKind : undefined);
  return turnCredential(session, auth);
}

/** A small red mark beside an agent's name in the agent list; the summary is its tooltip. */
export function TurnErrorBadge({ session, hostId }: { session: SessionResource; hostId: string | null | undefined }) {
  const { t } = useI18n();
  const error = useLastTurnError(hostId, session);
  const host = useApp((s) => hostId ?? s.hosts?.active ?? "local");
  const credential = useCredential(error ? session : undefined, host);
  // The agent moved on: a later turn started (the resource's active turn, or the open timeline's turns).
  const later = useApp((s) => !!error && laterTurnStarted(error, viewOf(s, host, session.cutexSessionId)?.timeline, session.runtime.activeTurnId));
  const settled = useTurnErrorBadgeSettled(host, session.cutexSessionId, error?.turnId);
  useEffect(() => {
    if (error && later && !settled) settleTurnErrorBadge(host, session.cutexSessionId, error.turnId);
  }, [host, session.cutexSessionId, error, later, settled]);
  if (!error || later || settled) return null;
  const summary = turnErrorSummary(t, error, credential);
  return (
    <span data-testid="turn-error-badge" data-turn-error-code={error.code} role="img" aria-label={summary} title={summary} className="flex shrink-0 text-danger">
      <Icon name="warning" size="xs" />
    </span>
  );
}

/** Opens the Profile's page (its account / login rows) on the agent's host, like the composer's /logout. */
export function openProfileLogin(hostId: string, profile: string | null): void {
  openProfileSection(hostId, profile, "account");
}

function openProfileSection(hostId: string, profile: string | null, anchor: string) {
  setSettingsHost(hostId);
  useApp.getState().openSettings("profiles", profile ? { profile, anchor } : undefined);
}

function RecoveryAction({ kind, host, profile, credential }: {
  kind: TurnFailureKind; host: string; profile: string | null; credential: TurnCredential;
}) {
  const { t } = useI18n();
  const section = kind === "auth_invalid" || kind === "region_blocked" || kind === "provider_refused" ? "account"
    : kind === "quota" || kind === "insufficient_balance" ? "quota"
    : kind === "network" ? "proxy" : kind === "model_not_found" ? "models" : null;
  if (!section) return null;
  const label = section === "quota" ? "turnError.checkQuota" : section === "proxy" ? "turnError.checkNetwork"
    : section === "models" ? "turnError.checkModels" : kind === "auth_invalid" && credential === "key" ? "turnError.checkKey" : "turnError.checkAccount";
  return <button type="button" data-turn-error-action={section} className="shrink-0 text-accent hover:underline"
    onClick={() => openProfileSection(host, profile, section)}>{t(label)}</button>;
}

/** Never replay a turn from an error card. The provider may have done some work. */
export function TurnFailure({ hostId, sessionId, kind, status, readOnly }: {
  hostId: string; sessionId: string; kind: TurnFailureKind; status?: number | null; readOnly: boolean;
}) {
  const { t } = useI18n();
  const session = useApp(s => {
    const sidebar = sidebarOf(s, hostId);
    return sidebar?.active.find(row => row.cutexSessionId === sessionId) ?? sidebar?.retired.find(row => row.cutexSessionId === sessionId);
  });
  const credential = useCredential(kind === "auth_invalid" ? session : undefined, hostId);
  return <div data-turn-failure={kind} className="text-muted">
    <p>{failureReason(t, kind, credential)}</p>
    <div className="mt-1 flex flex-wrap items-start gap-x-3">
      {!readOnly && session && <RecoveryAction kind={kind} host={hostId} profile={profileOf(session)} credential={credential} />}
      <details><summary className="cursor-pointer text-accent hover:underline">{t("turnError.details")}</summary>
        <code className="selectable break-all">{kind}{status != null && ` · HTTP ${status}`}</code>
      </details>
    </div>
  </div>;
}

/** Under the conversation header: what failed, 查看 (scrolls to / focuses the failed turn), 重新登录 when it repeats. */
export function TurnErrorBanner({ session, hostId }: { session: SessionResource; hostId: string }) {
  const { t } = useI18n();
  const error = useLastTurnError(hostId, session);
  const credential = useCredential(error ? session : undefined, hostId);
  const later = useApp(s => !!error && laterTurnStarted(error, viewOf(s, hostId, session.cutexSessionId)?.timeline, session.runtime.activeTurnId));
  const dismissed = useTurnErrorBannerDismissed(hostId, session.cutexSessionId, error?.turnId);
  // The owner has this agent open: its list badge has been looked at.
  useEffect(() => {
    if (error) settleTurnErrorBadge(hostId, session.cutexSessionId, error.turnId);
  }, [hostId, session.cutexSessionId, error]);
  useEffect(() => {
    if (error && later && !dismissed) dismissTurnErrorBanner(hostId, session.cutexSessionId, error.turnId);
  }, [hostId, session.cutexSessionId, error, later, dismissed]);
  if (!error || later || dismissed) return null;
  const summary = turnErrorSummary(t, error, credential);
  const relogin = offersRelogin(error, credential);
  const kind = error.failureKind ?? (isUnauthorizedFamily(error) && credential !== "login" ? "auth_invalid" : null);
  const profile = profileOf(session);
  const link = "shrink-0 rounded px-1 text-meta font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none";
  return (
    <div
      data-testid="turn-error-banner"
      data-turn-error-code={error.code}
      data-side-nodrag
      role="status"
      className="flex shrink-0 items-center gap-2 border-b border-danger/30 bg-danger/5 py-1 pr-2 pl-3 text-meta text-danger"
    >
      <Icon name="warning" className="shrink-0" />
      <span data-turn-error-summary="" className="min-w-0 flex-1 truncate" title={kind ? summary : error.message || summary}>
        {summary}
      </span>
      <button type="button" data-turn-error-view="" title={t("turnError.viewHint")} onClick={() => void jumpToTurn(hostId, session.cutexSessionId, error.turnId)} className={link}>
        {t("turnError.view")}
      </button>
      {kind && !relogin && <RecoveryAction kind={kind} host={hostId} profile={profile} credential={credential} />}
      {relogin && (
        <button type="button" data-turn-error-relogin="" title={profile ? t("turnError.reloginHint", { profile }) : undefined} onClick={() => openProfileLogin(hostId, profile)} className={link}>
          {t("turnError.relogin")}
        </button>
      )}
      <button type="button" data-turn-error-dismiss="" aria-label={t("common.close")} title={t("common.close")} onClick={() => dismissTurnErrorBanner(hostId, session.cutexSessionId, error.turnId)} className={link}>
        <Icon name="close" />
      </button>
    </div>
  );
}
