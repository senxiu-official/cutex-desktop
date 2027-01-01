// Settings → Profiles, overview → detail:
//   overview: one card per profile with [+ 添加 profile]: the owner's manual order (lib/profileOrder:
//             drag a card, or 上移 / 下移 / 移到最前 in its menu, Alt+↑ / Alt+↓ / Alt+Home on a focused
//             card; 恢复默认顺序), else default first, then cutex's order;
//   detail:   the profile's editor full width (breadcrumb 设置 › Profiles › <name> in the title bar);
//   添加:      the in-page create form as its own page.
// The sub-page lives in the store (`view.profilePage`), so `openSettings("profiles", {profile})`
// from anywhere lands on that profile's detail. Lifecycle (cutex profile-create / -duplicate /
// -delete) is gated per capability. Below the overview's list: the `settings.section` items of
// page `profiles` (Claude 账户, Kimi 账户, 从 CC Switch 导入, then 功能 Profile — app features' own endpoints,
// never offered to agents); `openSettings("profiles", {anchor: <item id>})` scrolls to one.
import { linkedAppearanceUndoNow } from "../../lib/profileLinkAppearance";
import { Icon } from "@cutex-desktop/ui-icons";
import type { DeleteProfileOptions } from "../../lib/profileRefs";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { readableInList, usePagedList } from "../../lib/listPages";
import { ListPager } from "../ListPager";
import type { CutexRefusal, ProfileItem, ProfilePatch } from "../../../../shared/ipc";
import { bridge } from "../../bridge";
import { useI18n, type MessageKey } from "../../i18n";
import { useArmed } from "../../lib/armedConfirm";
import { openMenuAt, openMenuFrom, promptDialog, type MenuEntry } from "../../lib/contextMenu";
import { isDefaultProfile, orderProfiles } from "../../lib/profileCards";
import { applyProfileOrder, canMoveProfile, dropProfile, moveProfile, setProfileOrder, useProfileOrder, type ProfileMove } from "../../lib/profileOrder";
import { copyName } from "../../lib/profileCreate";
import { defaultModelEditable, PROFILE_FEATURES, profileKind } from "../../lib/profileKind";
import { defaultModelMenu } from "../../lib/profileDefaultModel";
import { useModelName } from "../../lib/modelDisplay";
import { cachedProfile, cachedProfileList, rememberProfileList, updateCachedProfile } from "../../lib/profileSnapshot";
import { QUOTA_UPDATED_EVENT, quotaEventPlanChanged } from "../../lib/quota";
import { requestSettingsReveal } from "../../lib/settingsSearchView";
import { profileSearchAnchor } from "../../lib/settingsProfileSearch";
import { flashElement } from "../../lib/focusRequest";
import { SettingsSections } from "../../modules/Outlet";
import { KIMI_ACCOUNTS_ALL_SECTION } from "../../lib/kimiAccounts";
import { FEATURE_PROFILES_ALL_SECTION } from "../../lib/featureProfilesNav";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { AccountRenameNotice } from "./AccountRenameNotice";
import { SAME_SERVICE_FEATURE } from "../../../../shared/sameService";
import { SwitchGroupsButton } from "./SwitchGroupsButton";

/** Cards of the Profile page's sub-pages (not on the page itself). */
const PROFILES_SUB_SECTIONS = [KIMI_ACCOUNTS_ALL_SECTION, FEATURE_PROFILES_ALL_SECTION];
/** Profile → Kimi 账户: every account (module kimi-accounts). */
export function KimiAccountsSubPage() {
  useScrollToSettingsAnchor();
  return <SettingsSections page="profiles" only={[KIMI_ACCOUNTS_ALL_SECTION]} />;
}
/** Profile → 全部 N 个功能 Profile: every row, with a filter (module feature-profiles). */
export function FeatureProfilesSubPage() {
  useScrollToSettingsAnchor();
  return <SettingsSections page="profiles" only={[FEATURE_PROFILES_ALL_SECTION]} />;
}
import { profilePageOf, useApp } from "../../store";
import { useSettingsShelf } from "../../lib/settingsShelf";
import { Button, HintAction, Loading, SettingsGroup } from "./Form";
import { NewProfileForm } from "./NewProfileForm";
import { NewProfileVariantsForm } from "./NewProfileVariantsForm";
import { variantsOn } from "@cutex-desktop/cutex-client/models";
import { noteNewAgentProfile, useKeptNewAgentDraft } from "../../lib/newAgentReturn";
import { ProfileCard } from "./ProfileCard";
import { supportsAccountCleanup } from "../../lib/accountCleanup";
import { AccountCleanupDialog, type CleanupDialogTarget } from "./AccountCleanupDialog";
import { ProfileEditor } from "./ProfileEditor";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetLoadQuota } from "../../lib/targetHost";
import { useTransferTargets } from "../../lib/useTransferTargets";
import { CopyProfileToHostDialog } from "./CopyProfileToHostDialog";
import { ProfileAccountLinkDialog } from "./ProfileAccountLinkDialog";
import { ProfileLinkSettings } from "./ProfileLinkSettings";
import { accountLinkHostAllowed, captureAccountProfileRead } from "../../lib/profileAccountLinks";
import { useOwnerWindow } from "../../lib/ownerContext";

type ProfileList = { defaultProfile: string | null; profiles: ProfileItem[] };

/** One overview card + its armed-delete state (each card arms on its own). */
function Card({ item, isDefault, menu, onOpen, onDelete, onModelMenu }: {
  item: ProfileItem;
  isDefault: boolean;
  menu(item: ProfileItem, arm: () => void): MenuEntry[];
  onModelMenu?(el: HTMLElement): void;
  onOpen(): void;
  onDelete(): Promise<void>;
}) {
  const [armed, setArmed] = useArmed(item.name);
  const [deleting, setDeleting] = useState(false);
  return (
    <ProfileCard
      item={item}
      isDefault={isDefault}
      armed={armed}
      deleting={deleting}
      onOpen={() => !armed && onOpen()}
      onModelMenu={armed ? undefined : onModelMenu}
      onMenu={(at) => {
        const entries = menu(item, () => setArmed(true));
        if ("el" in at) openMenuFrom(at.el, entries);
        else openMenuAt(at.x, at.y, entries);
      }}
      onConfirmDelete={() => {
        setDeleting(true);
        void onDelete().finally(() => (setDeleting(false), setArmed(false)));
      }}
    />
  );
}

/** Settings → Profiles, with 「返回新建」 on top while a new-agent draft waits for this host. */
export function ProfilesPage() {
  const [cleanup, setCleanup] = useState<CleanupDialogTarget | null>(null);
  const hostId = useTargetHostId();
  useEffect(() => {
    if (cleanup && cleanup.hostId !== hostId) setCleanup(null);
  }, [cleanup, hostId]);
  return (
    <>
      <AccountRenameNotice />
      <NewAgentReturnBar />
      <ProfilesBody key={hostId} review={setCleanup} />
      {cleanup && cleanup.hostId === hostId && <AccountCleanupDialog target={cleanup} onClose={() => setCleanup(null)} />}
    </>
  );
}

/**
 * New agent → 「添加 Profile…」 / 「管理 Profile」 kept its draft (lib/newAgentReturn): the way back to it,
 * on the draft's host only (the new profile shows in the form's Profile menu there).
 */
function NewAgentReturnBar() {
  const { t } = useI18n();
  const kept = useKeptNewAgentDraft();
  const targetHost = useTargetHostId();
  if (!kept || kept.hostId !== targetHost) return null;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-accent/40 bg-accent/10 px-4 py-2 text-sm" role="status" data-testid="new-agent-return">
      <span className="min-w-0 flex-1">{t("agent-config.newAgent.returnHint")}</span>
      <Button primary onClick={() => useApp.getState().openPage("agent-config.newAgent", kept.params)}>{t("agent-config.newAgent.returnButton")}</Button>
    </div>
  );
}

function ProfilesBody({ review }: { review(target: CleanupDialogTarget): void }) {
  const win = useOwnerWindow();
  const api = useTargetApi();
  const targetHost = useTargetHostId();
  const { t } = useI18n();
  const features = useTargetFeatures();
  const loadQuota = useTargetLoadQuota();
  const modelName = useModelName();
  const openSettings = useApp((s) => s.openSettings);
  // The Settings Shelf's page params (lib/settingsShelf): the Profiles sub-page.
  const settingsParams = useSettingsShelf((s) => (s.open ? s.params : null));
  const page = settingsParams ? profilePageOf(settingsParams) : undefined;
  const selectedProfile = page?.kind === "profile" ? page.name : null;
  const focus = useApp((s) => s.settingsFocus);
  const detailAnchor = profileSearchAnchor(focus?.anchor);
  const [unavailableAnchor, setUnavailableAnchor] = useState<{ profile: string; anchor: string } | null>(null);
  const [lastList, setList] = useState<ProfileList | undefined>(() => cachedProfileList(targetHost) ?? undefined);
  const [listFailed, setListFailed] = useState(false);
  const list = listFailed ? null : lastList;
  const listRequest = useRef(0);
  /** Last lifecycle result, in the overview's toolbar row (fixed spot: never shifts the cards). */
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [newPreset, setNewPreset] = useState<string | undefined>();
  /** Why cutex refused deleting a profile; shown in that profile's detail overview card. */
  const [refusal, setRefusal] = useState<{ profile: string; refusal: CutexRefusal } | null>(null);
  // Any other anchor is a card of the overview: a module section (`settings.section` item id, e.g. the
  // profile editor's 管理账户 → Claude 账户) — scroll to it and flash it once it renders.
  useEffect(() => {
    if (!focus?.anchor || detailAnchor) return;
    requestSettingsReveal(focus.anchor);
    useApp.setState({ settingsFocus: null });
  }, [focus, detailAnchor]);
  // `/logout` lands on this agent's profile with its account section in view; the identity menu's
  // 用量 ▸ rows on its 额度 section.
  useEffect(() => {
    const anchor = detailAnchor;
    // Keep the requested anchor until the owner has chosen a Profile on this host.
    if (!anchor || !selectedProfile) return;
    setUnavailableAnchor(null);
    let tries = 0;
    const timer = setInterval(() => {
      const el = win.document.getElementById(`profile-${anchor}`);
      if (!el && ++tries <= 30) return;
      clearInterval(timer);
      if (el) flashElement(el);
      else setUnavailableAnchor({ profile: selectedProfile, anchor });
      // Consumed only now: clearing it earlier re-runs this effect and its cleanup stops the timer.
      useApp.setState({ settingsFocus: null });
    }, 100);
    return () => clearInterval(timer);
  }, [focus, detailAnchor, selectedProfile, targetHost]);
  const refresh = () => {
    const current = captureAccountProfileRead(targetHost);
    const request = ++listRequest.current;
    return api.listProfiles().then(
      (r) => {
        if (!current() || request !== listRequest.current) return;
        rememberProfileList(r, targetHost, current);
        setListFailed(!r);
        // A detail GET also reads the installation ID. Load only the opened account in ProfileEditor.
        if (r) setList(r);
      },
      () => { if (current() && request === listRequest.current) setListFailed(true); },
    );
  };
  useEffect(() => {
    void refresh();
  }, []);
  // cutex observed a different account plan (quota event `planChanged`): the cards' plan labels follow.
  useEffect(
    () =>
      bridge.on("hostEvent", ({ hostId, envelope }) => {
        if (envelope.cutex?.method !== QUOTA_UPDATED_EVENT || hostId !== targetHost) return;
        if (quotaEventPlanChanged(envelope.cutex.params).length) void refresh();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    for (const p of list?.profiles ?? []) void loadQuota(p.name);
  }, [list, loadQuota]);

  const savedOrder = useProfileOrder(targetHost);
  const directory = lastList ? applyProfileOrder(orderProfiles(lastList), savedOrder) : null;
  const profiles = listFailed ? null : directory;
  /** Drag-to-reorder: the card being dragged and where it would land (line above / below a card). */
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const shownIds = profiles ? profiles.map((p) => p.id) : [];
  /** A card moved by keyboard or menu: its page is shown (owner 2026-12-19, docs/ui/long-list.md §3 rule 4). */
  const [follow, setFollow] = useState<{ id: string; n: number } | null>(null);
  /** The page is the list (long lists batch 2): 每页 20 / 50 / 100 / 全部. Dragging stays within the page (with 全部, the
   *  whole list); moving by keyboard or menu works on the whole order and turns to the card's page. */
  const paged = usePagedList(profiles ?? [], { id: "profiles.cards", text: (p) => [p.name],
    reveal: (p) => p.id === follow?.id, revealKey: follow ? `${follow.id}#${follow.n}` : null });
  /** Save a new order of every listed profile (deleted ones drop out); focus follows the moved card. */
  const saveOrder = (ids: string[], focusId?: string) => {
    setProfileOrder(targetHost, ids);
    if (focusId) {
      setFollow((f) => ({ id: focusId, n: (f?.n ?? 0) + 1 }));
      // Focus alone does not scroll a card that already had it: the card is brought where it is read, above the pager
      // (review e86a1cf04 P2-4).
      win.requestAnimationFrame(() => {
        const card = win.document.querySelector<HTMLElement>(`[data-profile-card="${CSS.escape(focusId)}"]`);
        card?.querySelector<HTMLElement>('[role="button"]')?.focus({ preventScroll: true });
        if (card && !readableInList(card)) card.scrollIntoView?.({ block: "center" });
      });
    }
  };
  const move = (p: ProfileItem, how: ProfileMove, focus = false) => saveOrder(moveProfile(shownIds, p.id, how), focus ? p.id : undefined);
  const resetOrder = () => setProfileOrder(targetHost, []);
  const onCardKey = (p: ProfileItem) => (e: KeyboardEvent) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const how: ProfileMove | null = e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : e.key === "Home" ? "top" : null;
    if (!how) return;
    e.preventDefault();
    if (canMoveProfile(shownIds.indexOf(p.id), shownIds.length, how)) move(p, how, true);
  };
  const endDrag = () => (setDragged(null), setDropAt(null));
  const isDefault = (p: ProfileItem) => isDefaultProfile(p, list?.defaultProfile);
  const names = profiles ? profiles.map((p) => p.name) : [];
  const needsCutex = t("agent-config.profile.needsCutex");
  const canCreate = features.has(PROFILE_FEATURES.create);
  const canDuplicate = features.has(PROFILE_FEATURES.duplicate);
  const cleanup = supportsAccountCleanup(features);
  const canDelete = cleanup || features.has(PROFILE_FEATURES.delete);
  // 复制到其他主机 (profile-transfer): only while another connected host takes a copy.
  const transferTargets = useTransferTargets(targetHost);
  const [transferring, setTransferring] = useState<ProfileItem | null>(null);
  const [linking, setLinking] = useState<{ profile: ProfileItem; unlink?: boolean } | null>(null);
  const fail = (e: unknown) => setNotice({ text: e instanceof Error ? e.message : String(e), error: true });
  const open = (name: string) => openSettings("profiles", { profile: name });
  const toOverview = () => { setNewPreset(undefined); openSettings("profiles"); };

  const duplicate = async (p: ProfileItem) => {
    const name = await promptDialog(t("agent-config.profile.duplicateName"), copyName(p.name, names));
    if (!name?.trim()) return;
    try {
      const copy = await api.duplicateProfile(p.name, name.trim());
      await refresh();
      setNotice({ text: t("agent-config.profile.duplicated", { name: copy.name }), error: false });
      open(copy.name);
    } catch (e) {
      fail(e);
    }
  };
  /** Delete; a refusal opens the profile's detail, whose overview card explains it (clickable agents). */
  const remove = async (name: string, options?: DeleteProfileOptions) => {
    if (cleanup) {
      const item = profiles?.find((p) => p.name === name);
      if (!item) return;
      review({
        hostId: targetHost, profileId: item.id, name, profiles: profiles ?? [],
        onRemoved: () => {
          setRefusal(null);
          if (savedOrder.length) setProfileOrder(targetHost, shownIds.filter((id) => id !== item.id));
          setList((old) => old && { ...old, profiles: old.profiles.filter((p) => p.id !== item.id) });
          void refresh();
          toOverview();
        },
      });
      return;
    }
    try {
      const r = await api.deleteProfile(name, options);
      if (!r.ok) {
        setRefusal({ profile: name, refusal: r.error });
        open(name);
        return;
      }
      setRefusal(null);
      // A deleted profile drops out of the saved order.
      const gone = profiles?.find((p) => p.name === name)?.id;
      if (savedOrder.length && gone) setProfileOrder(targetHost, shownIds.filter((id) => id !== gone));
      await refresh();
      setNotice({ text: t("agent-config.profile.deleted", { name }), error: false });
      toOverview();
    } catch (e) {
      fail(e);
    }
  };
  /** The card's 模型 value: pick the default model / effort (saved at once, lib/profileDefaultModel). */
  const modelMenu = async (p: ProfileItem, el: HTMLElement) => {
    let view = cachedProfile(p.name, targetHost)?.models ?? null;
    try {
      view ??= await api.profileModels(p.name);
    } catch (e) {
      return fail(e);
    }
    if (!view) return;
    const effortName = (e: string) => {
      const key = `composer.effort.${e}` as MessageKey;
      return t(key) === key ? e : t(key);
    };
    openMenuFrom(el, defaultModelMenu({
      view,
      profileId: p.id,
      claude: p.cliKind === "claude",
      model: p.model,
      effort: p.modelReasoningEffort,
      modelName,
      labels: { effort: t("composer.effortTitle"), effortDefault: t("settings.profile.card.effortDefault"), effortName, latest: t("claudeModels.latestTag"), oneMName: (model: string) => t("claudeModels.oneMName", { model }) },
      onPick: (patch) => void savePick(p, patch),
    }));
  };
  const savePick = async (p: ProfileItem, patch: ProfilePatch) => {
    try {
      const detail = await api.patchProfile(p.name, patch);
      updateCachedProfile(p.name, { detail }, targetHost);
      api.profileModels(p.name).then((models) => updateCachedProfile(p.name, { models }, targetHost), () => {});
      await refresh();
      const shown = detail.model ? modelName(detail.model, null, detail.id) : "—";
      setNotice({ text: t("settings.profile.card.modelSaved", { name: p.name, model: [shown, detail.modelReasoningEffort].filter(Boolean).join(" · ") }), error: false });
    } catch (e) {
      fail(e);
    }
  };
  const cardMenu = (p: ProfileItem, arm: () => void): MenuEntry[] => {
    const at = shownIds.indexOf(p.id);
    const moveEntry = (how: ProfileMove, label: string, hint: string): MenuEntry => ({ label, hint, disabled: !canMoveProfile(at, shownIds.length, how), onSelect: () => move(p, how, true) });
    return [
    { label: t("agent-config.profile.makeDefault"), disabled: isDefault(p), onSelect: () => void api.patchSettings({ defaultProfile: p.name }).then(refresh, fail) },
    { label: t("agent-config.profile.duplicate"), disabled: !canDuplicate, hint: canDuplicate ? undefined : needsCutex, onSelect: () => void duplicate(p) },
    ...(transferTargets.length ? [{ label: t("agent-config.profile.transfer.menu"), onSelect: () => setTransferring(p) }] : []),
    ...(features.has("profile-account-link") && accountLinkHostAllowed(targetHost) ? [
      { label: t("settings.profile.link.mark"), onSelect: () => setLinking({ profile: p }) },
      ...(p.link ? [{ label: t("settings.profile.link.unlink"), onSelect: () => setLinking({ profile: p, unlink: true }) }] : []),
      ...(p.accountLinkState === "disabled" ? [{ label: t("settings.profile.link.restoreAuto"), onSelect: () => setLinking({ profile: p, unlink: true }) }] : []),
      // 取消同步到 X: the undo of the last appearance sync, here for as long as it can be undone (not a row on the card).
      ...((u) => (u ? [{ label: t("settings.profile.link.appearance.undoMenu", { hosts: u.hosts.join(", ") }), hint: t("settings.profile.link.appearance.undo"), onSelect: () => void u.run() }] : []))(linkedAppearanceUndoNow(targetHost, p)),
    ] : []),
    {
      label: t(cleanup ? "accountCleanup.title" : "agent-config.profile.delete"),
      danger: true,
      disabled: !canDelete || (!cleanup && isDefault(p)),
      hint: canDelete ? (!cleanup && isDefault(p) ? t("agent-config.profile.deleteDefault") : undefined) : needsCutex,
      onSelect: cleanup ? () => void remove(p.name) : arm,
    },
    "separator",
    moveEntry("up", t("profiles.order.up"), "Alt+↑"),
    moveEntry("down", t("profiles.order.down"), "Alt+↓"),
    moveEntry("top", t("profiles.order.top"), "Alt+Home"),
    { label: t("profiles.order.reset"), disabled: savedOrder.length === 0, onSelect: resetOrder },
  ];
  };

  // Kimi accounts → 用这个账户新建 Profile: openSettings("profiles", { create: true, kimiAccount }).
  const kimiPreselect = page?.kind === "new" && newPreset === undefined ? focus?.kimiAccount : undefined;
  // 引导 → 添加第一个 Profile: openSettings("profiles", { create: true, createKind }) opens the form on that kind.
  const kindPreselect = page?.kind === "new" && newPreset === undefined && !kimiPreselect ? focus?.createKind : undefined;
  // 开始使用 → API key → a provider: openSettings("profiles", { create: true, createPreset }) opens the form on that preset.
  const presetPreselect = page?.kind === "new" && newPreset === undefined && !kimiPreselect ? focus?.createPreset : undefined;
  const formPreset = newPreset ?? presetPreselect;
  // 开始使用 → 继续 / 另建一个: the short form (`simple`; owner 2026-12-09).
  const simpleForm = page?.kind === "new" && settingsParams?.simple === "1";
  if (page?.kind === "new" && variantsOn(features))
    return (
      <NewProfileVariantsForm
        key={`${simpleForm ? "simple:" : ""}${formPreset ?? (kimiPreselect ? `kimi:${kimiPreselect}` : kindPreselect ? `kind:${kindPreselect}` : "default")}`}
        simple={simpleForm}
        initialPreset={formPreset}
        initialKimiAccount={kimiPreselect}
        initialKind={kindPreselect}
        existing={names}
        onCancel={toOverview}
        onCreated={(detail) => {
          setNewPreset(undefined);
          setNotice({ text: t("agent-config.profiles.new.created", { name: detail.name }), error: false });
          noteNewAgentProfile(targetHost, detail.id);
          void refresh().then(() => open(detail.name));
        }}
      />
    );
  if (page?.kind === "new")
    return (
      <NewProfileForm
        key={formPreset ?? (kindPreselect ? `kind:${kindPreselect}` : "default")}
        initialPreset={formPreset}
        initialKind={kindPreselect}
        existing={names}
        haveKinds={profiles ? new Set(profiles.map(profileKind)) : null}
        onCancel={toOverview}
        onCreated={(detail) => {
          setNewPreset(undefined);
          setNotice({ text: t("agent-config.profiles.new.created", { name: detail.name }), error: false });
          noteNewAgentProfile(targetHost, detail.id);
          void refresh().then(() => open(detail.name));
        }}
      />
    );

  if (page?.kind === "profile") {
    const name = page.name;
    const item = profiles?.find((p) => p.name === name || p.id === name) ?? null;
    if (item)
      return (
        <>
          {unavailableAnchor?.profile === name && <div role="status" className="mb-4 rounded-md border border-border p-3 text-sm text-muted">
            <p className="mb-2">{t("settings.searchIa.profileUnavailable" as MessageKey)}</p>
            <Button onClick={() => openSettings("profiles", { anchor: unavailableAnchor.anchor })}>{t("agent-config.profiles.backToList")}</Button>
          </div>}
          <ProfileEditor
            key={item.name}
            profile={item.name}
            item={item}
            isDefault={isDefault(item)}
            refusal={refusal?.profile === item.name ? refusal.refusal : null}
            onChanged={(renamed) => {
              if (renamed) open(renamed);
              void refresh();
            }}
            onDuplicate={() => void duplicate(item)}
            onDelete={(options) => remove(item.name, options)}
            onCreateProvider={canCreate ? (preset) => { setNewPreset(preset); openSettings("profiles", { create: true }); } : undefined}
          />
        </>
      );
    if (list === undefined) return <Loading rows={3} />;
    return (
      <div className="flex items-center gap-3 text-sm text-subtle">
        {t("agent-config.profiles.notFound", { name })}
        <Button onClick={toOverview}>{t("agent-config.profiles.backToList")}</Button>
      </div>
    );
  }

  return (
    <div>
      {detailAnchor && <p role="status" className="mb-4 rounded-md border border-accent/40 bg-accent/10 px-4 py-3 text-sm">{t("settings.searchIa.pickProfile" as MessageKey)}</p>}
      {/* The toolbar by use (owner 2026-12-23): 视为同一服务 (secondary), then 新建账号 (the main action, last); each
          button's markers follow it. 恢复默认顺序 belongs to the list (it only reorders this desktop): above the list. */}
      <div className="mb-4 flex min-h-7 flex-wrap items-center gap-x-4 gap-y-2" data-profiles-toolbar="">
        <p className={`min-w-0 flex-1 truncate text-xs ${notice?.error ? "text-danger" : "text-subtle"}`} title={notice?.text}>
          {notice?.text ?? (list === null ? t("agent-config.profiles.loadFailed") : "")}
        </p>
        {/* The actions wrap as one group, right-aligned, so a narrow window keeps their order. */}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2" data-profiles-actions="">
        {features.has(SAME_SERVICE_FEATURE) && directory && (
          <SwitchGroupsButton hostId={targetHost} profiles={directory} stale={listFailed} refresh={refresh} />
        )}
        {list !== null && (
          <SettingsGroup agents="newAgents" source="host"><Button primary disabled={!canCreate} title={canCreate ? undefined : needsCutex} onClick={() => (setNotice(null), setNewPreset(undefined), openSettings("profiles", { create: true }))}>
            <span className="flex items-center gap-1">
              <Icon name="add" />
              {t("agent-config.profiles.add")}
            </span>
          </Button></SettingsGroup>
        )}
        </div>
      </div>
      {profiles && profiles.length > 1 && (
        // How to reorder, and (after a manual order) the way back — in the list's own row, so the toolbar never jumps.
        <div className="mb-2 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle" data-profiles-order="">
          <span className="min-w-0">{t("profiles.order.dragHint")}</span>
          {savedOrder.length > 0 && (
            <SettingsGroup agents="none" source="local"><HintAction title={t("profiles.order.resetHint")} onClick={resetOrder}>{t("profiles.order.reset")}</HintAction></SettingsGroup>
          )}
        </div>
      )}
      {profiles?.length ? (
        <div className="flex flex-col gap-3" data-list-top="">
          {paged.rows.map((p) => (
            <div
              key={p.id}
              data-profile-card={p.id}
              className={`relative ${dragged === p.id ? "opacity-40" : ""}`}
              draggable={profiles.length > 1}
              title={profiles.length > 1 ? t("profiles.order.dragHint") : undefined}
              onKeyDown={onCardKey(p)}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                setDragged(p.id);
              }}
              onDragOver={(e) => {
                if (!dragged) return;
                e.preventDefault();
                const box = e.currentTarget.getBoundingClientRect();
                const after = e.clientY > box.top + box.height / 2;
                if (dropAt?.id !== p.id || dropAt.after !== after) setDropAt({ id: p.id, after });
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged && dropAt) saveOrder(dropProfile(shownIds, dragged, dropAt.id, dropAt.after));
                endDrag();
              }}
              onDragEnd={endDrag}
            >
              {dropAt?.id === p.id && dragged !== p.id && (
                <div className={`pointer-events-none absolute right-1 left-1 h-0.5 rounded bg-accent ${dropAt.after ? "-bottom-2" : "-top-2"}`} />
              )}
              <Card
                item={p}
                isDefault={isDefault(p)}
                menu={cardMenu}
                onOpen={() => detailAnchor ? openSettings("profiles", { profile: p.name, anchor: detailAnchor }) : open(p.name)}
                onDelete={() => remove(p.name)}
                onModelMenu={defaultModelEditable(p, features) ? (el) => void modelMenu(p, el) : undefined}
              />
            </div>
          ))}
          <ListPager list={paged} />
        </div>
      ) : profiles ? (
        <p className="text-sm text-subtle">{t("agent-config.profiles.none")}</p>
      ) : null}
      {/* Module sections after the list, by `order` (claude-accounts: Claude 账户). Not folded. */}
      <div className="mt-6">
        <SettingsSections page="profiles" except={PROFILES_SUB_SECTIONS} />
      </div>
      <div className="mt-6">
      {features.has("profile-account-link") && accountLinkHostAllowed(targetHost) && <ProfileLinkSettings />}
      </div>
      {transferring && <CopyProfileToHostDialog item={transferring} sourceHostId={targetHost} onClose={() => setTransferring(null)} />}
      {linking && <ProfileAccountLinkDialog hostId={targetHost} profile={linking.profile} unlink={linking.unlink} onClose={() => setLinking(null)} onChanged={() => void refresh()} />}
    </div>
  );
}
