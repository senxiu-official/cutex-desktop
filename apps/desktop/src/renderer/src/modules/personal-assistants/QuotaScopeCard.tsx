// 权限 → 额度读取 (owner 2026-12-30, cutex `personal-assistants-profile-access-all-v1`): which of the host's accounts the
// assistant may read quota for (pa_profile_quota, a better account to switch to, reset credits; a credit is still used
// only after the owner's card). Every account is ticked by default and accounts added later are readable too; unticking
// one saves at once. An assistant with an older explicit list keeps it (only the ticked accounts, new ones not added)
// until the owner switches back to every account. Five accounts on the card, 全部 lists the rest in place.
import { useMemo } from "react";
import { useI18n } from "../../i18n";
import { Button, Checkbox, Section, SettingRow } from "../../components/settings/Form";
import { InPlaceList } from "../../components/settings/InPlaceList";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { PA_PROFILE_ACCESS_ALL_FEATURE, PA_PROFILE_ACCESS_MAX, type PaChange, type PaView } from "../../../../shared/personalAssistants";
import type { ProfileItem } from "../../../../shared/ipc";
import { updateAssistant } from "../../lib/personalAssistantStore";
import { useAssistantSave } from "./useAssistantSave";
import { useHostProfilesRead } from "../../lib/profileScope";
import { orderProfiles } from "../../lib/profileCards";
import { cachedProfileList } from "../../lib/profileSnapshot";
import { useOrderedProfiles } from "../../lib/profileOrder";
import type { PaHost } from "./paHooks";
import { canRead, EVERY_ACCOUNT, profileAccessOf, tickChange } from "./quotaScope";

export function QuotaScopeCard({ hostId, view, host, readOnly }: { hostId: string; view: PaView; host: PaHost | undefined; readOnly: boolean }) {
  const { t } = useI18n();
  const a = view.assistant;
  const { busy, run, note, setNote } = useAssistantSave(hostId, a.id);
  const read = useHostProfilesRead(host?.online ? hostId : null);
  const raw = read.list;
  const defaultFirst = useMemo(() => (raw ? orderProfiles({ profiles: raw, defaultProfile: cachedProfileList(hostId)?.defaultProfile ?? null }) : null), [raw, hostId]);
  const profiles = useOrderedProfiles(defaultFirst, hostId);
  if (!host?.featureSet?.has(PA_PROFILE_ACCESS_ALL_FEATURE)) return null;
  const access = profileAccessOf(a);
  const known = profiles?.map((p) => p.id) ?? [];
  const readable = profiles?.filter((p) => canRead(access, p.id)).length ?? 0;
  const disabled = readOnly || busy;
  const save = (change: PaChange) => run(() => updateAssistant(hostId, a, change));
  const tick = (id: string, on: boolean) => {
    const change = tickChange(access, id, on, known);
    if (!change) return setNote({ tone: "warn", text: t("personal-assistants.quotaScope.full", { n: PA_PROFILE_ACCESS_MAX }) });
    void save(change);
  };
  const row = (p: ProfileItem) => {
    const on = canRead(access, p.id);
    return (
      <div key={p.id} className="flex min-w-0 items-center gap-2 py-1" data-pa-quota-account={p.id} data-pa-quota-on={on ? "" : undefined}>
        <Checkbox checked={on} onChange={(v) => tick(p.id, v)} label={t("personal-assistants.quotaScope.tick", { name: p.name })} disabled={disabled} />
        <ProfileAvatar profile={p} size={20} host={hostId} />
        <span className="min-w-0 truncate text-ui">{p.name}</span>
      </div>
    );
  };
  return (
    <div data-pa-quota-scope={access.mode}>
      <Section title={t("personal-assistants.quotaScope.title")} info={t("personal-assistants.quotaScope.info")}>
        {note && <div className={`mb-2 text-caption/[inherit] ${note.tone === "warn" ? "text-warn-text" : "text-danger-text"}`} role="status" data-pa-quota-note={note.tone}>{note.text}</div>}
        <SettingRow agents="none" source="host" label={t("personal-assistants.quotaScope.accounts")}
          hint={access.mode === "all" ? t("personal-assistants.quotaScope.allHint") : t("personal-assistants.quotaScope.selectedHint")}>
          {access.mode === "selected" && <Button disabled={disabled} onClick={() => void save(EVERY_ACCOUNT)}>{t("personal-assistants.quotaScope.useAll")}</Button>}
        </SettingRow>
        {!profiles ? (
          read.error ? (
            <p className="flex flex-wrap items-center gap-2 py-2 text-xs text-muted" data-pa-quota-state="failed">
              <span>{t("personal-assistants.quotaScope.readFailed", { code: read.error.code })}</span>
              <Button onClick={read.retry}>{t("personal-assistants.quotaScope.retry")}</Button>
            </p>
          ) : (
            <p className="py-2 text-xs text-muted" data-pa-quota-state={host.online ? "loading" : "offline"}>{t(host.online ? "personal-assistants.quotaScope.loading" : "personal-assistants.quotaScope.offline")}</p>
          )
        ) : (
          <InPlaceList id={`pa-quota-${a.id}`} items={profiles} row={row} text={(p) => [p.name, p.id]} basis={t("list.basis.yourOrder")}
            none={t("personal-assistants.quotaScope.accounts")} summary={t("personal-assistants.quotaScope.summary", { on: readable, n: profiles.length })} />
        )}
      </Section>
    </div>
  );
}
