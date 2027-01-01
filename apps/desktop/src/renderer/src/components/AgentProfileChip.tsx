// An agent's profile beside its name (owner 2026-12-11: an agent named 「Amiya」 and the Profile 「Amiya」 read the same):
// never plain text after the name, always its own small chip — the profile's avatar and name in a bordered box — so a
// profile reads as a configuration, not as part of (or another) agent. Reads the bridge-free profileLooks store (filled
// by the profile lists the app loads anyway), so delegation rows and tests need no profileSnapshot/bridge import.
import { useI18n } from "../i18n";
import { profileLookOf, useProfileLooksVersion } from "../lib/profileLooks";
import { ProfileAvatar } from "./ProfileAvatar";

export function AgentProfileChip({ profile: ref, hostId, label }: { profile: string; hostId?: string | null;
  /** Shown instead of the profile's name (e.g. the attempt's model, when the row names the model). */
  label?: string | null }) {
  const { t } = useI18n();
  useProfileLooksVersion();
  const look = hostId ? profileLookOf(hostId, ref) : null;
  const profile = look ? { ...look, authKind: "none" as const, baseUrl: null } : null;
  const name = profile?.name || ref;
  const text = label || name;
  return (
    <span data-agent-profile-chip={ref} title={t("mention.profileChip", { name })}
      className="inline-flex h-4 min-w-0 max-w-full shrink items-center gap-1 rounded border border-border bg-surface-2 px-1 text-caption/[inherit] text-muted">
      {profile && <span className="inline-flex shrink-0"><ProfileAvatar profile={profile} size={12} host={hostId ?? undefined} /></span>}
      <span className="min-w-0 truncate">{text}</span>
    </span>
  );
}
