import { useI18n } from "../i18n";
import { Icon } from "@cutex-desktop/ui-icons";
import { profileMentionLabel, type ProfileMentionToken } from "@cutex-desktop/cutex-client/mentions";
import { useMentionModelCatalogName, useMentionProfile } from "../lib/profileMentionLabel";
import { useModelName } from "../lib/modelDisplay";
import { effortName } from "../lib/effortDisplay";
import { ProfileAvatar } from "./ProfileAvatar";

/**
 * A labelled configuration reference, visually separate from the avatar/@agent links. A profile shows its name and
 * avatar from `hostId` (the conversation's host); unresolved, the name written with the reference (else a short form of it) and 「未知 Profile」 once the
 * host's list has been read. The model and effort read as everywhere else ("Opus 5.5", 「高」: lib/modelDisplay with the
 * profile's own model names, lib/effortDisplay); the hover adds the raw model id when the shown name differs, for
 * checking. The text written and sent stays the reference itself (lib/profileMentionLabel).
 */
export function ProfileMentionChip({ token, hostId }: { token: ProfileMentionToken; hostId?: string | null }) {
  const { t } = useI18n();
  const { profile, settled } = useMentionProfile(hostId, token.profile);
  const unknown = !!token.profile && !profile;
  // The current name by ID (a rename shows the new name); not found: the name written with the reference, else a short ID.
  const modelName = useModelName();
  // Not named anywhere yet: the referenced profile's own model list names it (read once, cached).
  const catalogName = useMentionModelCatalogName(hostId, profile, token.model);
  const model = (id: string) => profile?.modelDisplayNames?.[id]?.trim() || modelName(id, catalogName, profile?.id ?? token.profile);
  const effort = (level: string) => effortName(t, level);
  const { name, label } = profileMentionLabel(token, profile, effort, model);
  const shownModel = token.model ? model(token.model) || token.model : null;
  const modelHover = token.model && shownModel !== token.model ? t("mention.modelRaw", { name: shownModel!, id: token.model }) : shownModel;
  const hover = [name ? (unknown ? `${t("mention.unknownProfile")} · ${name}` : t("mention.profileChip", { name })) : null, modelHover, token.effort ? effort(token.effort) : null].filter(Boolean).join(" · ");
  return <span data-profile-mention-chip="" data-profile-mention-state={!token.profile ? "model" : profile ? "resolved" : settled ? "unknown" : "loading"}
    data-mention-chip="boxed" role="img" aria-label={hover} title={hover} className="inline-flex max-w-full items-baseline gap-1 rounded border border-accent/25 bg-accent/10 px-1 text-foreground">
    {profile
      ? <span className="inline-flex size-[1em] flex-none items-center justify-center self-center"><ProfileAvatar profile={profile} size={14} host={hostId ?? undefined} /></span>
      : token.profile ? <Icon name="options" size="xs" className="shrink-0 self-center" /> : <Icon name="runtime" size="xs" className="shrink-0 self-center" />}
    <span className="min-w-0 truncate">{label}</span>
    {unknown && settled && <span data-profile-mention-unknown="" data-mention-subtle="" className="shrink-0 text-subtle">{t("mention.unknownProfile")}</span>}
  </span>;
}
