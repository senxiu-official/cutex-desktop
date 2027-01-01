import { isImeComposing } from "../../lib/ime";
// 「你」 — your name and picture, set on this desktop (lib/identityPrefs) and published to every connected
// host with cutex `users-self-profile` (lib/identitySync), plus your person identity (P2: fingerprint,
// export / import, lib/personIdentity) — the identity card of Settings → 你 (components/settings/MeSettings.tsx).
import { useEffect, useRef, useState } from "react";
import { USERS_SELF_PROFILE_FEATURE } from "../../../../shared/users";
import { bridge } from "../../bridge";
import { useI18n } from "../../i18n";
import { avatarSourceProblem } from "../../lib/agentPicture";
import { useHostAccess, useNonOwnerHosts } from "../../lib/hostAccess";
import { syncSummary } from "../../lib/identityPublish";
import { useIdentitySyncStatus } from "../../lib/identitySync";
import { identityInitials, identityName, NEUTRAL_INITIALS } from "../../lib/identity";
import { useAdoptedIdentity } from "../../lib/identityHosts";
import { IDENTITY_NAME_MAX, setIdentityPrefs, useIdentityPrefs } from "../../lib/identityPrefs";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useUserAvatar } from "../../lib/userAvatars";
import { useHostScope } from "../../lib/useHostScope";
import { Avatar } from "../Avatar";
import { useSettingsCard } from "../../lib/settingsDrafts";
import { Button, ErrorNote, Section, SettingRow, TextInput } from "./Form";
import { PersonIdentityRows } from "./PersonIdentityRows";
import { ProfilePictureCrop } from "./ProfilePictureCrop";

export function IdentitySection() {
  const { t } = useI18n();
  const prefs = useIdentityPrefs();
  const [osName, setOsName] = useState<string | null>(null);
  const [draft, setDraft] = useState(prefs.name);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    bridge.shell?.state().then((s) => setOsName(s.osUserName ?? null), () => {});
  }, []);
  useEffect(() => setDraft(prefs.name), [prefs.name]);
  // The preview is you as the page's host shows you: without a local name / picture, what your hosts
  // have (set from another desktop of yours; the latest), like the sidebar's identity button.
  const hostId = useTargetHostId();
  const access = useHostAccess(hostId);
  const selfProfile = useTargetFeatures().has(USERS_SELF_PROFILE_FEATURE);
  const adopted = useAdoptedIdentity(hostId);
  const hostPicture = useUserAvatar(adopted.picture?.hostId, prefs.picture ? null : adopted.picture?.userId, adopted.picture?.etag);
  const shown = identityName(access, draft, osName, selfProfile, adopted.name) || t("identity.you");
  // The name saves on Enter / blur (on this device, at once): a Settings card of its own (lib/settingsDrafts).
  const nameCard = useSettingsCard();
  const commit = () => {
    if (draft.trim() !== prefs.name) setIdentityPrefs({ name: draft.trim() });
    nameCard.saved();
  };
  // One summary line of what others see (lib/identityPublish syncSummary), not a 「未设置」 per host.
  const statuses = useIdentitySyncStatus();
  const allAccess = useNonOwnerHosts();
  const scope = useHostScope();
  const summary = syncSummary({ statuses, prefs, access: allAccess, hostName: (id) => scope.host(id)?.label ?? id });
  return (
    <Section id={settingsAnchorId("identity")} title={t("identity.section")} hint={t("identity.sectionHint")}>
      <div className="flex items-center gap-3 py-3">
        <Avatar name={shown} initial={identityInitials(shown)} color={NEUTRAL_INITIALS} picture={prefs.picture ?? hostPicture} size={40} />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium" data-testid="identity-shown-name">{shown}</div>
          {summary && (
            <div className={`truncate text-xs ${summary.key === "me.access.sync.syncedFailed" || summary.key === "me.access.sync.failed" ? "text-danger" : "text-subtle"}`} title={summary.error} data-testid="identity-sync-summary">
              {t(summary.key, summary.vars)}
            </div>
          )}
        </div>
      </div>
      <SettingRow agents="none" source="local" label={t("identity.name")} hint={t("identity.nameHint")}>
        <TextInput
          inputRef={nameCard.ref}
          value={draft}
          placeholder={t("identity.namePlaceholder")}
          maxLength={IDENTITY_NAME_MAX}
          label={t("identity.name")}
          onChange={setDraft}
          onBlur={commit}
          onKeyDown={(e) => !isImeComposing(e) && (e.key === "Enter" && commit())}
        />
      </SettingRow>
      <SettingRow agents="none" source="local" label={t("identity.picture")} info={t("identity.picture.hint")}>
        <span className="flex items-center gap-2">
          <Button onClick={() => (setFileError(null), fileInput.current?.click())}>{t(prefs.picture ? "identity.picture.replace" : "identity.picture.upload")}</Button>
          {prefs.picture && <Button onClick={() => setIdentityPrefs({ picture: null })}>{t("identity.picture.remove")}</Button>}
        </span>
      </SettingRow>
      {fileError && <ErrorNote>{fileError}</ErrorNote>}
      <PersonIdentityRows />
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        className="hidden"
        aria-label={t("identity.picture.upload")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const problem = avatarSourceProblem(file);
          setFileError(problem ? t(problem === "type" ? "info.avatar.badType" : "info.avatar.tooLarge", { name: file.name }) : null);
          if (!problem) setCropFile(file);
        }}
      />
      {cropFile && (
        <ProfilePictureCrop
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onConfirm={(picture) => {
            setIdentityPrefs({ picture });
            setCropFile(null);
          }}
        />
      )}
    </Section>
  );
}
