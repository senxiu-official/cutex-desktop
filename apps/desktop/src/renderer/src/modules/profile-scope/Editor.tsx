// 项目 › 设置 › 可用 Profile (owner 2026-12-15): which of the host's Profiles the project's members may use (none ticked: no
// limit) and the project's default. Edited here and saved as a whole against the revision the draft started from: a newer
// revision (another device, a conflict's read) never carries an old draft over. It shows what is saved now and waits
// for 载入最新设置 or 保留我的修改 before the save goes again. An ID the host no longer has stays as its ID with 已删除 and can be removed; the default must be a ticked
// Profile (the save says why it waits). The members on a Profile outside the list are counted under it. Offline or a
// refused read shows the host's code with a retry (a later failure keeps the last value, marked as such); a host without the capability never shows this part (the module's `requires`).
// 极速 by account (owner 2026-12-21, cutex `project-profile-ultrafast-policy-v1`): each account the project allows (all of
// them without a limit) gets 跟随项目 / 从不 / {{director}}可选 / 总是, in the same draft and save. 跟随项目 names what it
// follows (the project's 允许{{director}}开极速, read from the project). A host without that capability: no choices, and the
// save leaves the host's map alone.
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { isUltrafastPolicy, PROJECT_PROFILE_ULTRAFAST_FEATURE, projectUltrafastPolicy, scopeDefaultValid, ULTRAFAST_POLICIES, type ProjectProfileScope, type UltrafastPolicy } from "@cutex-desktop/cutex-client/profileScope";
import { Section, SettingRow, SettingsGroup, Checkbox, Select } from "../../components/settings/Form";
import { Button, IconBtn, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { Tag } from "../../components/Tag";
import { InfoMark } from "../../components/InfoMark";
import { useI18n } from "../../i18n";
import { useHostData } from "../../lib/useHostScope";
import { showShelfToast } from "../../lib/shelves";
import { loadProfileScope, saveProfileScope, useHostProfilesRead, useProfileScope } from "../../lib/profileScope";
import { profileScopeErrorText } from "../../lib/profileScopeWords";
import { featuresOf, sidebarOf, useApp } from "../../store";
import { hostApi } from "../../lib/hostLists";
import type { ProjectTabProps } from "../slots";
import { ListPreview } from "../../components/ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";
import { ListPager } from "../../components/ListPager";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { orderProfiles } from "../../lib/profileCards";
import { cachedProfileList } from "../../lib/profileSnapshot";
import { useOrderedProfiles } from "../../lib/profileOrder";

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const sameMap = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) => same(Object.keys(a), Object.keys(b)) && Object.entries(a).every(([k, v]) => b[k] === v);
const NO_POLICIES: Record<string, string> = {};
const allowedBy = (list: readonly string[], id: string) => list.length === 0 || list.includes(id);
const pruned = (map: Readonly<Record<string, string>>, list: readonly string[]) => Object.fromEntries(Object.entries(map).filter(([id]) => allowedBy(list, id)));
const POLICY_WORDS = { never: "profile-scope.ultrafast.never", director_optional: "profile-scope.ultrafast.director_optional", always: "profile-scope.ultrafast.always" } as const satisfies Record<UltrafastPolicy, string>;

export function ProfileScopeEditor({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const host = useHostData(hostId);
  const connected = host?.daemon.kind === "connected";
  const read = useProfileScope(connected ? hostId : null, projectId, true);
  const profilesRead = useHostProfilesRead(hostId);
  // As the 账号 page orders them (「按账号页的顺序」, review e86a1cf04 P3): the default first, then your order on this host.
  const raw = profilesRead.list;
  const defaultFirst = useMemo(() => (raw ? orderProfiles({ profiles: raw, defaultProfile: cachedProfileList(hostId)?.defaultProfile ?? null }) : null), [raw, hostId]);
  const profiles = useOrderedProfiles(defaultFirst, hostId);
  const value: ProjectProfileScope | null = read?.value ?? null;
  const ultrafastOn = useApp((s) => featuresOf(s, hostId).has(PROJECT_PROFILE_ULTRAFAST_FEATURE));
  // What 跟随项目 follows: the project's 允许{{director}}开极速 (read again when the project's revision moves, e.g. that toggle).
  const projectRevision = useApp((s) => sidebarOf(s, hostId)?.projects?.projects.find((p) => p.project_id === projectId)?.project_revision ?? 0);
  const [projectAllows, setProjectAllows] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ultrafastOn || !connected) return;
    let live = true;
    hostApi(hostId).projectRead(projectId).then((w) => live && w.project_id === projectId && setProjectAllows(w.allow_director_ultrafast === true), () => live && setProjectAllows(null));
    return () => { live = false; };
  }, [ultrafastOn, connected, hostId, projectId, projectRevision]);
  const valuePolicies = value?.ultrafastPolicies ?? NO_POLICIES;
  // The draft follows the host's value until it is edited, then keeps the value it started from (`base`): its revision
  // is the one sent. A newer value while edited is `stale` until the owner loads it or keeps the draft on top of it.
  const [allowed, setAllowed] = useState<string[]>([]);
  const [def, setDef] = useState<string | null>(null);
  const [policies, setPolicies] = useState<Record<string, string>>(NO_POLICIES);
  const [edited, setEdited] = useState(false);
  const [base, setBase] = useState<ProjectProfileScope | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!value || edited) return;
    setBase(value);
    setAllowed(value.allowedProfileIds);
    setDef(value.defaultProfileId);
    setPolicies(value.ultrafastPolicies ?? NO_POLICIES);
  }, [value, edited]);
  const stale = edited && !!value && !!base && value.revision !== base.revision;
  const rows = useApp((s) => sidebarOf(s, hostId));
  const nameOfMember = (sid: string) => [...(rows?.active ?? []), ...(rows?.retired ?? [])].find((r) => r.cutexSessionId === sid)?.displayName ?? sid;

  const known = useMemo(() => new Map((profiles ?? []).map((p) => [p.id, p])), [profiles]);
  /** IDs in the list the host no longer has (shown by their ID, removable). */
  const gone = profiles ? allowed.filter((id) => !known.has(id)) : [];
  // Long lists batch 2 (owner 2026-12-19): five accounts here (the 账号 page's order) and 「全部（M）›」, which lists every
  // account in place (filter + pages, 返回); the ticks are one draft, saved by 保存 above either way.
  const [all, setAll] = useState(false);
  const paged = usePagedList(profiles ?? [], { id: "project.profileScope", text: (p) => [p.name, allowed.includes(p.id) ? t("profile-scope.ticked") : null] });
  const code = !connected ? "offline" : read?.status === "error" && !value ? read.code : null;
  /** A later read failed: the value shown is the last one read. */
  const readStale = connected && read?.status === "error" && !!value;
  const retryRead = () => void loadProfileScope(hostId, projectId);
  const nameOf = (id: string) => known.get(id)?.name ?? id;

  const edit = (nextAllowed: string[], nextDef: string | null, nextPolicies: Record<string, string> = policies) => {
    if (!edited) setBase(value);
    setAllowed(nextAllowed);
    setDef(nextDef);
    setPolicies(nextPolicies);
    setEdited(true);
  };
  /** An account may carry its own 极速 policy: the list allows it (every account without a limit). */
  const inScope = (id: string) => allowedBy(allowed, id);
  // The draft's map loses an account only when the owner says so: ticked off, removed, or set to 跟随项目 (review 9295a19fb
  // P1-1; review dbbf41ac3 P1: never because the list happened to be narrower for a moment, so the order of ticks does not
  // matter). It keeps a policy a newer cutex added as its text. What is compared and sent is the draft as the list now
  // stands (`inScopeDraft`). What cutex keeps when the write leaves the map out: the saved policies of the accounts still
  // allowed. Same as the draft: the map is left out, so a policy this app cannot send stays as it is (P1-2). Otherwise the
  // whole map goes, which needs every policy in it known.
  const inScopeDraft = pruned(policies, allowed);
  const hostKeeps = pruned(valuePolicies, allowed);
  const policiesSame = sameMap(inScopeDraft, hostKeeps);
  const unknownPolicy = Object.entries(inScopeDraft).find(([, p]) => !isUltrafastPolicy(p)) ?? null;
  const setPolicy = (id: string, next: string) => {
    const map = { ...policies };
    if (next) map[id] = next;
    else delete map[id];
    edit(allowed, def, map);
  };
  const policyWord = (p: string) => (isUltrafastPolicy(p) ? t(POLICY_WORDS[p]) : t("profile-scope.ultrafast.unknown", { value: p }));
  const toggle = (id: string, on: boolean) => {
    const nextAllowed = on ? [...allowed, id] : allowed.filter((x) => x !== id);
    const map = { ...policies };
    if (!on) delete map[id];
    edit(nextAllowed, def, map);
  };
  const unchanged = !!value && same(allowed, value.allowedProfileIds) && def === value.defaultProfileId && (!ultrafastOn || policiesSame);
  const blockedByUnknown = ultrafastOn && !policiesSame && unknownPolicy;
  const reason = !value || !base ? t("profile-scope.reason.loading") : stale ? t("profile-scope.reason.stale") : unchanged ? t("profile-scope.reason.unchanged") : !scopeDefaultValid(allowed, def) ? t("profile-scope.reason.default", { name: def ? nameOf(def) : "" })
    : blockedByUnknown ? t("profile-scope.reason.unknownPolicy", { name: nameOf(blockedByUnknown[0]), value: blockedByUnknown[1] }) : null;
  const discard = () => {
    setEdited(false);
    if (value) {
      setBase(value);
      setAllowed(value.allowedProfileIds);
      setDef(value.defaultProfileId);
      setPolicies(value.ultrafastPolicies ?? NO_POLICIES);
    }
  };
  /** The owner saw what is saved now and keeps the draft on top of it. */
  const keepMine = () => setBase(value);
  const save = async () => {
    if (!base || stale || blockedByUnknown) return;
    setBusy(true);
    const r = await saveProfileScope(hostId, projectId, { expectedRevision: base.revision, allowedProfileIds: allowed, defaultProfileId: def, ...(ultrafastOn && !policiesSame ? { ultrafastPolicies: inScopeDraft as Record<string, UltrafastPolicy> } : {}) });
    setBusy(false);
    if (r.ok) {
      setEdited(false);
      showShelfToast(t("profile-scope.saved"));
    } else showShelfToast(t("profile-scope.saveFailed", { message: profileScopeErrorText(t, r.message, r.code) }));
  };

  // The default's choices: the ticked Profiles (all of them without a limit); a deleted current default stays by its ID.
  const defChoices = [
    { value: "", label: t("profile-scope.defaultNone") },
    ...(profiles ?? []).filter((p) => allowed.length === 0 || allowed.includes(p.id)).map((p) => ({ value: p.id, label: p.name })),
    ...(def && !known.has(def) && profiles ? [{ value: def, label: t("profile-scope.defaultDeleted", { id: def }) }] : []),
    // Ticked off while it was the default: still shown so the save's reason makes sense.
    ...(def && known.has(def) && allowed.length > 0 && !allowed.includes(def) ? [{ value: def, label: nameOf(def) }] : []),
  ];
  const out = value?.outOfScopeMemberSessionIds ?? [];
  const listNames = (ids: readonly string[]) => (ids.length ? ids.map(nameOf).join(" · ") : t("profile-scope.staleNoLimit"));

  // 跟随项目 says what it follows once the project is read: 跟随项目（从不）/（{{director}}可选）.
  const followLabel = projectAllows === null ? t("profile-scope.ultrafast.follow") : t("profile-scope.ultrafast.followAs", { value: policyWord(projectUltrafastPolicy(projectAllows)) });
  const ultrafastSelect = (id: string, name: string) => {
    const cur = policies[id] ?? "";
    const options = [
      { value: "", label: followLabel },
      ...ULTRAFAST_POLICIES.map((p) => ({ value: p, label: policyWord(p) })),
      // A policy a newer cutex added: kept as its text until changed.
      ...(cur && !isUltrafastPolicy(cur) ? [{ value: cur, label: policyWord(cur) }] : []),
    ];
    return (
      <span className="ml-auto max-w-full" data-profile-scope-ultrafast={id} data-profile-scope-ultrafast-value={cur || "follow"}>
        <Select<string> size="sm" width="w-40 max-w-full" label={t("profile-scope.ultrafast.label", { name })} value={cur} options={options} disabled={busy} onChange={(v) => setPolicy(id, v)} />
      </span>
    );
  };
  // The 极速 column's title over its choices, with its own timing and ⓘ: the ticks at the left are 允许使用's and apply once
  // saved (owner 2026-12-31: the list under a 按账号的极速 row read as if ticking waited for a restart). Only over choices.
  // InfoMark, not InfoTip: that one places its note within the row's parent, here just this column (the Shelf cut it off).
  const ultrafastHead = (shown: readonly { id: string }[]) => ultrafastOn && shown.some((p) => inScope(p.id)) ? (
    <SettingsGroup agents="next" source="host">
      {({ attributes, marker }) => (
        <span className="flex min-w-40 items-center text-xs text-muted group-data-narrow/card:min-w-0 group-data-narrow/card:justify-end" data-profile-scope-ultrafast-head="" {...attributes}>
          {t("profile-scope.ultrafast.title")}
          <span className="ml-1 inline-flex"><InfoMark text={`${t("profile-scope.ultrafast.hint")}\n${t("profile-scope.ultrafast.info")}`} /></span>
          {marker}
        </span>
      )}
    </SettingsGroup>
  ) : null;
  const profileRow = (p: NonNullable<typeof profiles>[number]) => {
    const on = allowed.includes(p.id);
    return (
      <li key={p.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 py-1" data-profile-scope-item={p.id} data-profile-scope-on={on ? "" : undefined}>
        {/* One group: with no room beside it (a narrow Shelf) the 极速 choice goes under the account, not over its name. */}
        <span className="flex max-w-full min-w-0 items-center gap-2">
          <Checkbox checked={on} onChange={(v) => toggle(p.id, v)} label={p.name} disabled={busy} />
          <ProfileAvatar profile={p} size={20} host={hostId} />
          <span className="min-w-0 truncate text-ui">{p.name}</span>
          {def === p.id && <Tag tone="accent">{t("profileScope.tag.default")}</Tag>}
        </span>
        {ultrafastOn && inScope(p.id) && ultrafastSelect(p.id, p.name)}
      </li>
    );
  };
  return (
    <Section pin
      title={t("profile-scope.title")}
      info={t("profile-scope.info")}
      id="profile-scope"
      actions={value && !code && (
        <span className="flex flex-wrap items-center gap-1.5">
          {edited && !unchanged && !stale && <Button size="sm" variant="ghost" onClick={discard} disabled={busy}>{t("profile-scope.discard")}</Button>}
          <ReasonButton reason={busy ? null : reason} disabled={busy} className={btn({ size: "sm", variant: "primary" })} onClick={() => void save()} data-profile-scope-save="">
            {t("profile-scope.save")}
          </ReasonButton>
        </span>
      )}
    >
      {code ? (
        <p className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs text-muted" data-profile-scope-state="unknown">
          <span>{t("profile-scope.readFailed", { message: code === "offline" || read?.status !== "error" ? code : profileScopeErrorText(t, read.message, read.code) })}</span>
          {code !== "offline" && <Button size="sm" variant="ghost" onClick={retryRead}>{t("profile-scope.retry")}</Button>}
        </p>
      ) : !profiles && profilesRead.error ? (
        <p className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs text-muted" data-profile-scope-state="profiles-failed">
          <span>{t("profile-scope.profilesFailed", { message: profileScopeErrorText(t, profilesRead.error.message, profilesRead.error.code) })}</span>
          <Button size="sm" variant="ghost" onClick={profilesRead.retry}>{t("profile-scope.retry")}</Button>
        </p>
      ) : !value || !profiles ? (
        <p className="px-4 py-3 text-xs text-muted" data-profile-scope-state="loading">{t("profile-scope.loading")}</p>
      ) : (
        <>
          {readStale && read?.status === "error" && (
            <p className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs text-muted" data-profile-scope-state="read-stale">
              <span>{t("profile-scope.readStale", { message: profileScopeErrorText(t, read.message, read.code) })}</span>
              <Button size="sm" variant="ghost" onClick={retryRead}>{t("profile-scope.retry")}</Button>
            </p>
          )}
          {stale && value && (
            <div className="mx-4 my-2 flex flex-col gap-1.5 rounded-md border border-border bg-surface-2 px-3 py-2 text-xs" role="status" data-profile-scope-stale={value.revision}>
              <span>{t("profile-scope.stale")}</span>
              <span className="text-muted">
                {t("profile-scope.staleNow", { allowed: listNames(value.allowedProfileIds), def: value.defaultProfileId ? nameOf(value.defaultProfileId) : t("profile-scope.defaultNone") })}
                {ultrafastOn && Object.keys(valuePolicies).length > 0 && <> {t("profile-scope.ultrafast.staleNow", { list: Object.entries(valuePolicies).map(([id, p]) => `${nameOf(id)} ${policyWord(p)}`).join(" · ") })}</>}
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" onClick={discard} data-profile-scope-load-latest="">{t("profile-scope.loadLatest")}</Button>
                <Button size="sm" variant="ghost" onClick={keepMine} data-tip={t("profile-scope.keepMineTip")} data-profile-scope-keep-mine="">{t("profile-scope.keepMine")}</Button>
              </span>
            </div>
          )}
          <SettingRow agents="newAgents" source="host" label={t("profile-scope.allowed")} hint={allowed.length ? t("profile-scope.allowedHint.some", { n: allowed.length }) : t("profile-scope.allowedHint.none")} />
          {all ? (
            <div className="px-4" data-profile-scope-all="">
              <button type="button" className="mb-1 text-xs text-accent hover:underline" onClick={() => setAll(false)}>{t("settings.back")}</button>
              <ListSubPage id="profile-scope-all" query={paged.query} onQuery={paged.setQuery} placeholder={t("profile-scope.filter")}
                order={t("profile-scope.order")} view={paged.view}
                empty={paged.matched.length ? undefined : <ListSubPageEmpty filtered={!!paged.query.trim()}>{t("profile-scope.allowed")}</ListSubPageEmpty>}
                pager={<ListPager list={paged} />}>
                {/* No basis line here (the bar names the order): the column's title is the card's first line. */}
                <div className="flex justify-end px-4 pt-2 empty:hidden">{ultrafastHead(paged.rows)}</div>
                <ul className="flex flex-col px-4" data-profile-scope-list="">{paged.rows.map(profileRow)}</ul>
              </ListSubPage>
            </div>
          ) : (
            <div className="px-4">
              <ListPreview total={profiles.length} shown={Math.min(profiles.length, ON_PAGE)} basis={t("profile-scope.order")} none={t("profile-scope.allowed")}
                summary={t("profile-scope.summary", { n: profiles.length, on: profiles.filter((p) => allowed.includes(p.id)).length })} onAll={() => setAll(true)} aside={ultrafastHead(profiles.slice(0, ON_PAGE))}>
                <ul className="flex flex-col" data-profile-scope-list="">{profiles.slice(0, ON_PAGE).map(profileRow)}</ul>
              </ListPreview>
            </div>
          )}
          <ul className="flex flex-col px-4 pb-2">
            {gone.map((id) => (
              <li key={id} className="flex min-w-0 items-center gap-2 py-1" data-profile-scope-item={id} data-profile-scope-gone="">
                <span className="min-w-0 truncate font-mono text-xs text-muted">{id}</span>
                <Tag>{t("profile-scope.deleted")}</Tag>
                <InfoMark text={t("profile-scope.deletedTip", { id })} />
                {ultrafastOn && policies[id] && ultrafastSelect(id, id)}
                <IconBtn size="sm" label={t("profile-scope.remove", { id })} danger="hover" disabled={busy} onClick={() => { const map = { ...policies }; delete map[id]; edit(allowed.filter((x) => x !== id), def === id ? null : def, map); }}>
                  <Icon name="close" size="sm" />
                </IconBtn>
              </li>
            ))}
          </ul>
          <SettingRow agents="newAgents" source="host" label={t("profile-scope.default")} hint={t("profile-scope.defaultHint")}>
            <Select<string> label={t("profile-scope.default")} value={def ?? ""} options={defChoices} disabled={busy} onChange={(v) => edit(allowed, v || null)} />
          </SettingRow>
          {out.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-4 py-2 text-xs text-muted" data-profile-scope-out={out.length}>
              <Tag tone="attention">{out.length === 1 ? t("profile-scope.outOne") : t("profile-scope.out", { n: out.length })}</Tag>
              <span className="min-w-0 truncate">{out.map(nameOfMember).join(" · ")}</span>
              <InfoMark text={t("profile-scope.outTip")} />
            </div>
          )}
        </>
      )}
    </Section>
  );
}
