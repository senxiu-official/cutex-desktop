// The launch openings of New Agent and Quick chat (owner 2026-12-04; replaces the provider portrait columns): one small
// group per provider (its name, then its Profiles), every Profile a row — avatar, name and its quota (the tightest
// window's % and reset, or a balance; 「无额度数据」 when the host has none). Groups flow into as many columns as fit, so
// a narrow Shelf shows one and the main window three or four. Picking calls the page's own onSelect, so its rules hold
// (locked, Claude availability, model/effort cleared, a manual pick ends 自动). Grouping and the quota line:
// lib/launchProfileGroups; the gauges: the host's (lib/targetHost), loaded here once per Profile.
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { ProfileItem } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { launchQuota, profileGroups } from "../lib/launchProfileGroups";
import { quotaTextKey } from "../lib/quota";
import { loadHostQuota, useHostQuotas } from "../lib/targetHost";
import { useUiPrefs } from "../lib/prefs";
import { ProfileAvatar } from "./ProfileAvatar";

export interface ProfileGroupsProps {
  hostId: string;
  profiles: ProfileItem[];
  /** The Profile the agent will use (highlighted). */
  profileId?: string;
  /** 自动 is on: the chosen Profile's group gets the marker. */
  auto: boolean;
  /** Why a Profile cannot be used here (greyed, the reason as its tooltip); null = usable. */
  unavailable(profile: ProfileItem): string | null;
  /** A visible tag on a selectable account, also read alongside the button's explicit name. */
  description?(profile: ProfileItem): string | null;
  disabled: boolean;
  onSelect(id: string): void;
  /** A tag after a Profile's name (项目可用 Profile: 「项目默认」 / 「范围外」); null = none. */
  tag?(profile: ProfileItem): ReactNode;
}

/** Asks the host for each Profile's quota once; the names it answered (with or without gauges). */
function useLoadedQuotas(hostId: string, names: readonly string[]): ReadonlySet<string> {
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const key = `${hostId}\n${names.join("\n")}`;
  useEffect(() => {
    let live = true;
    setAnswered(new Set());
    for (const name of names) {
      void loadHostQuota(hostId, name).catch(() => {}).finally(() => {
        if (live) setAnswered((s) => new Set(s).add(name));
      });
    }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for hostId + names
  }, [key]);
  return answered;
}

function QuotaLine({ hostId, profile, answered }: { hostId: string; profile: ProfileItem; answered: boolean }) {
  const { t } = useI18n();
  const view = useUiPrefs().quotaView;
  const gauges = useHostQuotas(hostId)[profile.name];
  // Answered without gauges (a failed read, or none): nothing to show.
  const q = launchQuota(gauges ?? (answered ? [] : undefined), view);
  if (q.kind === "loading") return <span className="launch-profile-quota" data-quota="loading" />;
  if (q.kind === "none") return <span className="launch-profile-quota" data-quota="none">{t("launch.profiles.noQuota")}</span>;
  if (q.kind === "balance") return <span className="launch-profile-quota" data-quota="balance" title={q.title}>{q.text}</span>;
  return (
    <span className="launch-profile-quota" data-quota="window" data-tone={q.tone} title={q.title}>
      <span className="launch-profile-quota-pct">{t(quotaTextKey(view), { percent: q.percent })}</span>
      {q.reset && <span className="launch-profile-quota-reset">{q.reset}</span>}
    </span>
  );
}

export function LaunchProfileGroups({ hostId, profiles, profileId, auto, unavailable, description, disabled, onSelect, tag }: ProfileGroupsProps) {
  const { t } = useI18n();
  const groups = profileGroups(profiles);
  const answered = useLoadedQuotas(hostId, profiles.map((p) => p.name));
  return (
    <div className="launch-groups" role="group" aria-label={t("agent-config.newAgent.profile")}>
      {groups.map((group) => {
        const label = group.label ?? t("launch.columns.other");
        const holdsChosen = group.profiles.some((p) => p.id === profileId);
        return (
          <section key={group.key} className="launch-group" data-provider={group.key}>
            <h3 className="launch-group-title">
              <span className="min-w-0 truncate">{label}</span>
              {auto && holdsChosen && <span className="launch-group-auto">{t("autoPick.auto")}</span>}
            </h3>
            <div className="launch-group-rows">
              {group.profiles.map((p) => {
                const reason = unavailable(p);
                return (
                  <button key={p.id} type="button" className="launch-profile-row" aria-pressed={p.id === profileId} disabled={disabled || !!reason}
                    title={reason ?? undefined} aria-description={description?.(p) ?? undefined} aria-label={t("launch.profiles.row", { provider: label, profile: p.name })} onClick={() => onSelect(p.id)}
                    data-launch-profile={p.id}>
                    <ProfileAvatar profile={p} host={hostId} size={20} />
                    <span className="launch-profile-name" title={p.name}>{p.name}</span>
                    <QuotaLine hostId={hostId} profile={p} answered={answered.has(p.name)} />
                    {tag && <span className="launch-profile-tag">{tag(p)}</span>}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
