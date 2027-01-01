// 项目可用 Profile tags (owner 2026-12-15; lib/profileScope). Beside a Profile choice (新建智能体, 换 Profile): 「项目默认」 for
// the project's default, 「范围外」 for one not in the project's list — the owner may still pick it (that member is then
// tagged). On a member row: 「不在项目可用范围」 when its current Profile is outside the list (the host's
// outOfScopeMemberSessionIds). Nothing without the capability, without a project, or while the list is empty.
import type { ProjectProfileScope } from "@cutex-desktop/cutex-client/profileScope";
import { profileInScope } from "@cutex-desktop/cutex-client/profileScope";
import { useI18n } from "../i18n";
import { limitingScope, useProfileScope } from "../lib/profileScope";
import { Tag } from "./Tag";

/** The tag of one Profile choice in a project (null: nothing to say). `showDefault` false: only 「范围外」 (a narrow card). */
export function ProfileScopeTag({ scope, profileId, showDefault = true }: { scope: ProjectProfileScope | null; profileId: string; showDefault?: boolean }) {
  const { t } = useI18n();
  if (!scope) return null;
  if (showDefault && scope.defaultProfileId === profileId && profileInScope(scope, profileId)) {
    return <Tag tone="accent" data-profile-scope-tag="default">{t("profileScope.tag.default")}</Tag>;
  }
  if (scope.allowedProfileIds.length > 0 && !profileInScope(scope, profileId)) {
    return <Tag tone="attention" data-profile-scope-tag="out" data-tip={t("profileScope.tag.outTip")}>{t("profileScope.tag.out")}</Tag>;
  }
  return null;
}

/** A member whose current Profile is outside its project's list. */
export function MemberScopeTag({ hostId, projectId, sessionId }: { hostId: string; projectId: string | null; sessionId: string }) {
  const { t } = useI18n();
  const scope = limitingScope(useProfileScope(hostId, projectId));
  if (!scope?.outOfScopeMemberSessionIds.includes(sessionId)) return null;
  return <Tag tone="attention" data-member-scope-out="" data-tip={t("profileScope.member.outTip")}>{t("profileScope.member.out")}</Tag>;
}
