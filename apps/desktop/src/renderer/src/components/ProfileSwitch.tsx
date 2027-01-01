import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useOrderedProfiles } from "../lib/profileOrder";
import { PROFILE_FAMILY_FEATURE, switchTargets } from "../lib/profileCreate";
import { useModelName } from "../lib/modelDisplay";
import { agentFeaturesOf, isAcpAgent } from "../lib/agentFeatures";
import { isAcpRuntime } from "../lib/acpRuntimes";
import { featuresOf, hostApi, sidebarOf, useApp } from "../store";
import { useConvHost } from "../lib/conversationScope";
import { profileInScope } from "@cutex-desktop/cutex-client/profileScope";
import { useHostProfiles, useProfileScope } from "../lib/profileScope";
import { EntitySelect } from "./EntitySelect";
import { CLAUDE_ACCOUNT_SWITCH_FEATURE, claudeAccountSwitchBlocked, crossesClaudeAccount, sessionClaudeAccount, storedClaudeAccount } from "../lib/claudeAccounts";
import { InfoMark } from "./InfoMark";
import { SAME_SERVICE_FEATURE } from "../../../shared/sameService";
import { switchProblem } from "../lib/sameService";
import { useSameServiceSwitch, warmSameServiceTargets } from "../lib/sameServiceSwitch";
import type { ProfileItem } from "../../../shared/ipc";
import { SwitchReview, SwitchResult } from "./SwitchReview";

/**
 * At the account chip (components/Composer): reads a Codex agent's same-service targets before its popover opens, so the
 * 切换账号 section has its final shape in the first paint (owner 2026-12-26: it grew when the answer landed and moved the
 * whole quota popover). Same conditions as the section's own read.
 */
export function useWarmProfileSwitch(hostId: string, sessionId: string | null, current: ProfileItem | undefined): void {
  const row = useApp((s) => (sessionId ? sidebarOf(s, hostId)?.active.find((r) => r.cutexSessionId === sessionId) : undefined));
  const offered = useApp((s) => featuresOf(s, hostId).has(SAME_SERVICE_FEATURE));
  const supports = !!sessionId && current?.cliKind === "codex" && offered && !isAcpAgent(agentFeaturesOf(row));
  const sourceId = supports ? current.id : null;
  useEffect(() => {
    if (sessionId && sourceId) warmSameServiceTargets(hostId, sessionId, sourceId, row?.revision);
  }, [hostId, sessionId, sourceId, row?.revision]);
}

type AccountKindsRead = { hostId: string; sessionId: string; attempt: number; kinds: ReadonlyMap<string, string> | null };

/** 切换账号 (DESIGN §4.8) at the top of the account chip's popover: one dropdown showing the agent's current account
 *  (owner 2026-12-16: the flat list left the current one out, so 「额度 Pheobe」 under it read as another account). The
 *  list holds the current account and the same-family targets with their models; one that cannot be switched to is
 *  greyed with its reason on hover. Picking one switches at once (after the turn while busy); arrow keys on the closed
 *  trigger only open the list. Gated per account by cutex; nothing to switch to: the section is not shown. */
export function ProfileSwitch({ profile, sessionId, busy }: { profile: string | null; sessionId: string; busy: boolean }) {
  const { t } = useI18n();
  const modelName = useModelName();
  const hostId = useConvHost();
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  const features = useApp((s) => featuresOf(s, hostId));
  const familyAware = features.has(PROFILE_FAMILY_FEATURE);
  // The conversation's host list, from its cache first (warmed by ProfileQuota) so the section is there in the first
  // paint; refreshed in the background on each open. Another host's list (or a late read) never stands in for it.
  const listed = useHostProfiles(hostId);
  /** Switch targets in the owner's manual profile order (lib/profileOrder). */
  const profiles = useOrderedProfiles(listed, hostId);
  const [status, setStatus] = useState<string | null>(null);
  const resourceRow = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find(row => row.cutexSessionId === sessionId);
  const claudeSession = sessionClaudeAccount(resourceRow);
  // The host's Claude account kinds, read only when it may allow a cross-account switch (claude-account-switch).
  const mayCross = features.has(CLAUDE_ACCOUNT_SWITCH_FEATURE) && claudeSession.switchable && claudeSession.kind === "subscription";
  const [attempt, setAttempt] = useState(0);
  const [accountRead, setAccountRead] = useState<AccountKindsRead | null>(null);
  const currentRead = accountRead?.hostId === hostId && accountRead.sessionId === sessionId && accountRead.attempt === attempt ? accountRead : null;
  useEffect(() => {
    if (!mayCross) return;
    let live = true;
    const settle = (kinds: AccountKindsRead["kinds"]) => {
      if (live) setAccountRead({ hostId, sessionId, attempt, kinds });
    };
    void hostApi(hostId).claudeAccounts()
      .then((reply) => settle(reply ? new Map(reply.accounts.map((account) => [account.id, account.kind])) : null))
      .catch(() => settle(null));
    return () => { live = false; };
  }, [mayCross, hostId, sessionId, attempt]);
  // 项目可用 Profile (owner 2026-12-15): the member's project list tags the targets; the owner may still switch outside it.
  // The member tags follow the roster's Profile once the switch lands (lib/profileScope watches it).
  const projectId = sidebar?.hostRows?.[sessionId]?.projectId ?? null;
  const scope = useProfileScope(hostId, projectId)?.value ?? null;
  const current = profiles?.find((p) => p.name === profile);
  const revision = resourceRow?.revision;
  const supports = current?.cliKind === "codex" && features.has(SAME_SERVICE_FEATURE) && !isAcpAgent(agentFeaturesOf(resourceRow));
  const service = useSameServiceSwitch(hostId, sessionId, supports ? current.id : null, revision);
  if (!profiles || !current || isAcpRuntime(current.cliKind) || isAcpAgent(agentFeaturesOf(resourceRow))) return null;
  const grouped = new Map(service.known?.targets.map(item => [item.profileId, item]));
  const ordinary = current.allowSessionSwitch ? switchTargets(profile, profiles, familyAware).filter(item => !grouped.has(item.id)) : [];
  const targets = [...ordinary, ...profiles.filter(item => grouped.has(item.id) && item.id !== current.id)];
  if (!targets.length && !service.issue && !service.receipt && !service.pending && !(service.checking && !service.known)) return null;
  const familyLabel = familyAware && !grouped.size && !(service.checking && !service.known) ? (current.providerFamilyLabel ?? current.providerFamily ?? null) : null;
  const sw = async (target: string) => {
    if (service.blocked) return;
    const to = targets.find((p) => p.name === target);
    if (!to) return;
    if (grouped.has(to.id)) {
      setStatus(null);
      return service.select(to.id);
    }
    if (revision === undefined || !to.allowSessionSwitch) return;
    service.clear();
    setStatus(t("composer.switch.working"));
    // Another Claude 服务商账号 (claude-account-switch): always after the turn; cutex also waits for background work.
    const cross = !!to && crossesClaudeAccount(claudeSession, current, to);
    try {
      const r = await hostApi(hostId).switchProfile(sessionId, target, busy || cross ? "afterTurn" : "now", revision);
      setStatus(r.status === "scheduled" ? t("composer.switch.scheduled", { to: target }) : t("composer.switch.done", { to: target }));
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  };
  // 项目可用 (owner 2026-12-15): beside each model, 「项目默认」 for the project's default and 「范围外」 for one outside its
  // list (the owner may still pick it), as ProfileScopeTag says them.
  const scopeWord = (id: string) => !scope ? null
    : scope.defaultProfileId === id && profileInScope(scope, id) ? t("profileScope.tag.default")
    : scope.allowedProfileIds.length > 0 && !profileInScope(scope, id) ? t("profileScope.tag.out") : null;
  const option = (p: (typeof profiles)[number], locked: string | undefined) => ({
    value: p.name,
    label: p.name,
    entity: { kind: "profile" as const, profile: p, hostId },
    detail: [modelName(p.model, null, p.id), scopeWord(p.id)].filter(Boolean).join(" · "),
    disabled: !!locked,
    disabledReason: locked,
  });
  // A Claude conversation stays on the Claude 服务商账号 it was created on (owner 2026-10-08; cutex claude_account_mismatch):
  // a target on another one is greyed with the reason and the way round it (分叉 makes a new agent).
  const reasonOf = (target: (typeof profiles)[number]) => {
    if (!target.allowSessionSwitch) return "composer.switch.targetLocked";
    const kind = currentRead?.kinds?.get(storedClaudeAccount(target)) ?? null;
    if (!claudeAccountSwitchBlocked(features, claudeSession, current, target, kind)) return undefined;
    if (mayCross && kind === null) return currentRead ? "composer.switch.claudeAccountUnknown" : "composer.switch.claudeAccountChecking";
    return "composer.switch.claudeAccountLocked";
  };
  const reasons = targets.map(reasonOf);
  const options = [option(current, undefined), ...targets.map((target, index) => {
    const candidate = grouped.get(target.id);
    if (candidate) {
      const locked = candidate.eligible ? undefined : candidate.reason ? switchProblem(t, candidate.reason) : t("sameService.error.profile_switch_target_unavailable");
      return { ...option(target, locked), group: t("sameService.other") };
    }
    const reason = reasons[index];
    return option(target, reason ? t(reason) : undefined);
  })];
  // 正在查询 (the read every open starts) stays on the greyed target's reason in the list, never a line on the popover's
  // face: a line that came and went with each open moved the whole quota popover (owner 2026-12-26 「又开始 jitter」;
  // test/quotaPopoverOutline). Only a read that failed says so here, with 重试.
  const accountInfoUnknown = reasons.includes("composer.switch.claudeAccountUnknown");
  const title = busy ? t("composer.switch.titleAfterTurn") : t("composer.switch.title");
  return (
    <div className="border-b border-border pb-2.5" data-profile-switch="">
      {service.preview ? <SwitchReview preview={service.preview} profiles={profiles} offline={resourceRow?.runtime?.status === "offline"} confirm={service.confirm} cancel={service.cancel} />
      : targets.length > 0 && <div className="flex items-center gap-2"
        data-tip={!service.blocked ? undefined : service.uncertain ? t("sameService.uncertain")
          : service.issue ? switchProblem(t, service.issue) : t(service.pending ? "composer.switch.working" : "sameService.checking")}>
        <span className="flex min-w-0 shrink items-center gap-1 text-xs text-subtle">
          <span className="truncate">{title}</span>
          {familyLabel && <InfoMark text={t("composer.switch.sameFamily", { label: familyLabel })} />}
          {grouped.size > 0 && <InfoMark text={t("sameService.choose")} />}
        </span>
        <EntitySelect
          value={service.pending ? profiles.find(item => item.id === service.receipt?.sourceProfileId)?.name ?? current.name : current.name}
          disabled={service.blocked}
          options={options}
          label={title}
          width="ml-auto w-44 min-w-0"
          popoverWidth="w-80"
          pickInList
          testId="profile-switch-select"
          onChange={(next) => void sw(next)}
        />
      </div>}
      {supports && !service.preview && <SwitchResult service={service} profiles={profiles} offline={resourceRow?.runtime?.status === "offline"} />}
      {accountInfoUnknown && (
        <div className="mt-1.5 flex items-center gap-2 text-xs text-muted">
          <span role="status">{t("composer.switch.claudeAccountUnknown")}</span>
          <button type="button" className="shrink-0 text-accent underline" onClick={() => setAttempt((value) => value + 1)}>{t("hostAction.retry")}</button>
        </div>
      )}
      {status && <p role="status" className="mt-1.5 text-xs text-muted">{status}</p>}
    </div>
  );
}

