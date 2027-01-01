// Settings → 访问管理, the users module's parts (人 · 设备 · 别的主机 → 对端主机; formerly 用户) (cutex `users`, docs/research/user-isolation-p1-20261014.md §9;
// layout per docs/research/identity-settings-review-20261015.md §4.2), host-scoped, owner only (the page
// shows the non-owner view instead on a host where this device is not the owner): an attention strip
// while devices wait to be assigned, the user list (owner first; each row shows the name and picture that
// user set on their own desktop — cutex `users-self-profile` — with the owner's label as 备注; its
// counts filter the 设备 list; a row expands into 自己设的名字 / 备注名 / colour, the grant editor, 认得的身份
// and delete — the owner's own row only colour and identities), then the flat 设备 list (DevicesSection:
// every token with its user, 待分配 first, the 新设备先待分配 switch). cutex `person-identity` (P2,
// docs/research/person-identity-p2-20261014.md §5): each user lists the person keys it is known by
// (fingerprint, remove) and the unknown keys its devices brought (「认作此用户」).
import { useSettingsCard } from "../../lib/settingsDrafts";
import { Icon } from "@cutex-desktop/ui-icons";
import { isImeComposing } from "../../lib/ime";
import { useEffect, useMemo, useRef, useState } from "react";
import { create as createStore } from "zustand";
import { PEERS_FEATURE } from "../../../../shared/peers";
import { shownUserName, USERS_P2_ACCESS_FEATURE, type PersonKeyRecord, type UserGrant, type UserRecord, type UsersList } from "../../../../shared/users";
import { ColorChoices } from "../../components/ColorChoices";
import { ColorPopover, NO_COLOR } from "../../components/ColorPopover";
import { projectColor } from "../../lib/sidebar";
import { AddButton, ArmedRemove, Banner, Button, ErrorNote, FormFields, IconButton, ListRow, Loading, Notice, RefreshButton, Section, SettingRow, SettingsGroup, TextField, TextInput, Toggle } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { useApp } from "../../store";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { ListPreview } from "../../components/ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";
import { ListPager } from "../../components/ListPager";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetSidebar } from "../../lib/targetHost";
import { usePersonIdentity } from "../../lib/personIdentity";
import { Checklist } from "../../components/settings/Checklist";
import { DevicesSection, KeyPrint } from "./DevicesSection";
import { ThisComputerBadge } from "../../components/settings/TokenName";
import { useUsers, useUsersWrite } from "./hooks";
import { bindingsOf, deviceName, EMPTY_GRANT, grantChoices, grantSummary, isUnassigned, personKeyOwners, rebaseGrantDraft, sameGrant, toggleAllProjects, selfKeyUnknown, sortedUsers, toggleId, unknownKeysOf, withoutPersonKey, withPersonKey, type DeviceFilter, type GrantChoice } from "./model";
import { DEVICES_ANCHOR, nameIn, PEERS_ANCHOR, revealUser, USERS_ANCHOR, userOnCard, useT, useUserReveal, type Write } from "./shared";
import { changePersonKeys } from "./personKeyWrites";
import { PeersSection } from "./PeersSection";
import { UserDot } from "./UserDot";
import { IssueTokenHint } from "../../components/settings/HostTokenImport";
import { Tag } from "../../components/Tag";
import { useOwnerWindow } from "../../lib/ownerContext";

/**
 * Settings → 访问管理 places the users module's cards in three of its parts (人 / 设备 / 别的主机), each a
 * `settings.section` of its own. They share one `/v2/users` read: the 人 part reads it (useUsers) and
 * mirrors it here; the 设备 and 对端主机 parts render from it, and their writes reload it. Also the
 * cross-card state: the 设备 filter and the 对端主机 user. Settings remounts the page per host.
 */
interface SharedUsers {
  list: UsersList | null;
  load: (() => Promise<void>) | null;
  filter: DeviceFilter;
  /** A user's 「1 个对端主机」 narrows 对端主机 to that user (null: every linked host). */
  peerUser: string | null;
}
const ALL_DEVICES: DeviceFilter = { kind: "all" };
/** How many devices the host's page shows besides the waiting ones; the rest are on 全部设备. */
const FIRST_DEVICES = 8;
const FRESH: SharedUsers = { list: null, load: null, filter: ALL_DEVICES, peerUser: null };
const useShared = createStore<SharedUsers>(() => FRESH);
const noLoad = async () => {};
/** A user's 「N 台已配对的主机」 (the card and 全部, review e86a1cf04 P2-3): 互联主机 filtered to that user. */
const showPeers = (userId: string) => {
  useShared.setState({ peerUser: userId });
  useApp.getState().openSettings("access", { anchor: PEERS_ANCHOR });
};

/** 人: the attention strip and the user list; reads the listing the other parts share. */
export function UsersPeoplePart() {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const { list, unsupported, error, load } = useUsers();
  const write = useUsersWrite(load);
  const withPeers = useTargetFeatures().has(PEERS_FEATURE);
  useEffect(() => useShared.setState({ list, load }), [list, load]);
  // Leaving for a sub-page: its filter stays (that sub-page clears it when it closes).
  useEffect(() => () => useShared.setState({ list: null, load: null }), []);
  if (error && !list) return <Section><ErrorNote>{error}</ErrorNote></Section>;
  if (unsupported) return <Section><Notice>{t("users.unsupported")}</Notice></Section>;
  if (!list) return <Section><Loading rows={3} /></Section>;
  // A user's 「2 台设备」 shows that user's devices on 全部设备; waiting devices are always in 设备 here.
  const showDevices = (next: DeviceFilter) => {
    if (next.kind === "user") {
      useShared.setState({ filter: next });
      return useApp.getState().openSettings("access", { sub: "devices" });
    }
    win.requestAnimationFrame(() => win.document.getElementById(settingsAnchorId(DEVICES_ANCHOR))?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const waiting = list.tokens.filter(isUnassigned).length;
  return (
    <>
      {waiting > 0 && (
        <Banner className="mb-6" attrs={{ role: "status", "data-testid": "users-attention" }} icon={<Icon name="devices" size="md" />} actions={<Button onClick={() => showDevices({ kind: "pending" })}>{t("users.attentionView")}</Button>}>
          {t("users.attention", { n: waiting })}
        </Banner>
      )}
      <UsersSection list={list} write={write} reload={load} onShowDevices={showDevices} onShowPeers={withPeers ? showPeers : undefined} />
    </>
  );
}

/** 设备 on the host's page: waiting devices and the first few (the 人 part's listing). */
export function UsersDevicesPart() {
  const { list, load } = useShared();
  const write = useUsersWrite(load ?? noLoad);
  if (!list) return null;
  return <DevicesSection list={list} write={write} filter={ALL_DEVICES} limit={FIRST_DEVICES} onFilter={() => {}} />;
}

/** 全部设备 (a sub-page): every device with its user, filtered by user. */
export function UsersAllDevicesPart() {
  const { list, error, load } = useUsers();
  const write = useUsersWrite(load);
  const filter = useShared((s) => s.filter);
  useEffect(() => () => useShared.setState({ filter: ALL_DEVICES }), []);
  if (error && !list) return <Section><ErrorNote>{error}</ErrorNote></Section>;
  if (!list) return <Section><Loading rows={3} /></Section>;
  return <div id={settingsAnchorId("users-all-devices")}><DevicesSection list={list} write={write} filter={filter} onFilter={(next) => useShared.setState({ filter: next })} /></div>;
}

/** 访问 → 用户 in full (long lists batch 2, owner 2026-12-19): every user, the owner first then by name, filtered and
 *  paged; a row opens its editor in place as on the card. */
export function UsersAllPart() {
  const { list, error, load } = useUsers();
  const write = useUsersWrite(load);
  const withPeers = useTargetFeatures().has(PEERS_FEATURE);
  useScrollToSettingsAnchor();
  if (error && !list) return <Section><ErrorNote>{error}</ErrorNote></Section>;
  if (!list) return <Section><Loading rows={3} /></Section>;
  const showDevices = (next: DeviceFilter) => {
    if (next.kind === "user") useShared.setState({ filter: next });
    useApp.getState().openSettings("access", { sub: "devices" });
  };
  return <UsersSection list={list} write={write} reload={load} onShowDevices={showDevices} onShowPeers={withPeers ? showPeers : undefined} all />;
}

/** 跨机协作 → 互联主机: each linked host with the user it belongs to. */
export function UsersPeersPart() {
  const { list, load } = useUsers();
  // A user's 「N 台已配对的主机」 hands their id over once: taken into this part's own state and cleared from the shared
  // store, so a remount (React's development double mount) keeps the filter, and a later link while here replaces it
  // (review 5e8bb1fa5 P3).
  const [peerUser, setPeerUser] = useState(() => useShared.getState().peerUser);
  const write = useUsersWrite(load);
  useEffect(() => {
    const take = (id: string | null) => {
      if (!id) return;
      setPeerUser(id);
      useShared.setState({ peerUser: null });
    };
    take(useShared.getState().peerUser);
    return useShared.subscribe((s) => take(s.peerUser));
  }, []);
  if (!list) return null;
  return <PeersSection list={list} write={write} userId={peerUser} onAll={() => setPeerUser(null)} />;
}

/** 用户. Long lists (owner 2026-12-19, docs/ui/long-list.md §0): the card shows five (the owner first, then by name) and
 *  「全部（M）›」; `all`: the sub-page, every user filtered and paged (adding a user stays on the card). */
function UsersSection({ list, write, reload, onShowDevices, onShowPeers, all = false }: { list: UsersList; write: Write; reload: () => Promise<void>; onShowDevices(filter: DeviceFilter): void; onShowPeers?(userId: string): void; all?: boolean }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bindings = useMemo(() => bindingsOf(list), [list]);
  const sidebar = useTargetSidebar();
  const projects = useMemo(() => grantChoices(sidebar).projects, [sidebar]);
  // Enter and the button share one guard (a ref: a second Enter can come before the re-render).
  const creating = useRef(false);
  const create = async () => {
    if (creating.current || !name.trim()) return;
    creating.current = true;
    setBusy(true);
    setError(null);
    const r = await write(() => api.createUser({ name: name.trim(), grant: EMPTY_GRANT }), setError);
    creating.current = false;
    setBusy(false);
    if (!r) return;
    setAdding(false);
    setName("");
    // Once the listing has them: opened on the card, or on 全部 at their page when they sort past its five (review
    // e86a1cf04 P2-2).
    revealUser(r.user.id);
  };
  const onlyOwner = list.users.every((u) => u.isOwner);
  // The filter (on the sub-page) matches the name, alias, 主人 and what the user may reach.
  const ordered = sortedUsers(list.users);
  // A link to one user (shared.ts openUser) or one just created: on the card when among its five, else 全部 turns to the
  // user's page; their editor opens and they are scrolled to. Waits for the listing to have them; once per link.
  const reveal = useUserReveal();
  const paged = usePagedList(ordered, { id: "access.users", text: (user) => [
    shownUserName(user), user.name, user.isOwner ? t("users.ownerBadge") : grantSummary(user.grant, (k, v) => t(k as never, v), projects),
  ], reveal: all ? (user) => user.id === reveal.id : undefined, revealKey: all && reveal.id ? `${reveal.id}#${reveal.n}` : null });
  const win = useOwnerWindow();
  const listed = !!reveal.id && list.users.some((u) => u.id === reveal.id);
  const onCard = !!reveal.id && userOnCard(list.users, reveal.id);
  useEffect(() => {
    if (!reveal.id || !listed) return;
    if (!all && !onCard) return void useApp.getState().openSettings("access", { sub: "users" });
    const id = reveal.id;
    setOpen(id);
    const frame = win.requestAnimationFrame(() => {
      win.document.querySelector(`[data-user-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" });
      useUserReveal.setState({ id: null }); // once per link
    });
    return () => win.cancelAnimationFrame(frame);
  }, [all, reveal.id, reveal.n, listed, onCard, win]);
  const userRow = (user: UserRecord) => {
    const tokens = bindings.tokens.get(user.id) ?? [];
    const peers = bindings.peers.get(user.id) ?? [];
    const expanded = open === user.id;
    const showAlias = !user.isOwner && !!user.displayName && user.displayName !== user.name;
    return (
      <ListRow
        key={user.id}
        leading={<UserDot user={user} />}
        title={
          <span className="flex min-w-0 items-center gap-2" data-user-row={user.id}>
            <span className="truncate">{shownUserName(user)}</span>
            {showAlias && <span className="shrink-0 text-xs text-subtle" title={t("users.aliasHint")}>{t("users.aliasInline", { name: user.name })}</span>}
            {user.isOwner && <Tag tone="accent">{t("users.ownerBadge")}</Tag>}
          </span>
        }
        detail={
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{user.isOwner ? t("users.ownerHint") : grantSummary(user.grant, (k, v) => t(k as never, v), projects)}</span>
            {tokens.length > 0 && <CountLink onClick={() => onShowDevices({ kind: "user", userId: user.id })}>{t("users.summary.devices", { n: tokens.length })}</CountLink>}
            {peers.length > 0 && onShowPeers && <CountLink onClick={() => onShowPeers(user.id)}>{t("users.summary.peers", { n: peers.length })}</CountLink>}
          </span>
        }
        actions={
          <IconButton label={expanded ? t("users.collapse") : t("users.expand")} onClick={() => setOpen(expanded ? null : user.id)}>
            {expanded ? <Icon name="expand" /> : <Icon name="collapsed" />}
          </IconButton>
        }
        below={expanded ? <UserEditor key={user.id} user={user} list={list} write={write} onDeleted={() => setOpen(null)} /> : undefined}
      />
    );
  };
  if (all) return (
    <div data-testid="users-all">
      {error && <ErrorNote>{error}</ErrorNote>}
      <ListSubPage id={settingsAnchorId("users-all")} query={paged.query} onQuery={paged.setQuery} placeholder={t("users.filter")}
        order={t("list.basis.ownerThenName")} view={paged.view}
        empty={paged.matched.length ? undefined : <ListSubPageEmpty filtered={!!paged.query.trim()}>{t("users.list")}</ListSubPageEmpty>}
        pager={<ListPager list={paged} />}>
        {paged.rows.map(userRow)}
      </ListSubPage>
    </div>
  );
  const shown = ordered.slice(0, ON_PAGE);
  return (
    <Section
      id={settingsAnchorId(USERS_ANCHOR)}
      title={t("users.list")}
      hint={t("users.pageHint")}

      actions={
        <>
          <RefreshButton label={t("users.refresh")} onClick={() => reload()} />
          {!onlyOwner && <AddButton primary onClick={() => setAdding((v) => !v)}>{t("users.add")}</AddButton>}
        </>
      }
    >
      {adding && (
        <FormFields><SettingsGroup agents="access" source="host"><div className="-mx-4 border-b border-border bg-surface-2/40 px-4 py-3" data-testid="users-add">
          <p className="mb-2 text-xs text-subtle">{t("users.addHint")}</p>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="min-w-0 max-w-full"><TextInput width="w-full max-w-full" value={name} onChange={setName} placeholder={t("users.addNamePlaceholder")} label={t("users.addName")} maxLength={64} autoFocus onKeyDown={(e) => !isImeComposing(e) && e.key === "Enter" && void create()} /></div>
            <Button primary disabled={busy || !name.trim()} onClick={() => void create()}>{t("users.addSubmit")}</Button>
          </div>
        </div></SettingsGroup></FormFields>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <ListPreview total={ordered.length} shown={shown.length} effect={{ agents: "access", source: "host" }} basis={t("list.basis.ownerThenName")} none={t("users.list")}
        summary={t("users.listSummary", { n: ordered.length })} onAll={() => useApp.getState().openSettings("access", { sub: "users" })}>
        {shown.map(userRow)}
      </ListPreview>
      {onlyOwner && !adding && (
        <div className="-mx-4 flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5 text-xs text-subtle" data-testid="users-only-owner">
          <span className="min-w-0 flex-1">{t("users.onlyOwner")}</span>
          <Button onClick={() => setAdding(true)}>{t("users.share")}</Button>
        </div>
      )}
    </Section>
  );
}

/** 「· 2 台设备」: a count that filters the list it counts. */
function CountLink({ onClick, children }: { onClick(): void; children: React.ReactNode }) {
  return (
    <>
      <span aria-hidden>·</span>
      <button type="button" className="shrink-0 rounded hover:text-accent hover:underline" onClick={onClick}>
        {children}
      </button>
    </>
  );
}

function UserEditor({ user, list, write, onDeleted }: { user: UserRecord; list: UsersList; write: Write; onDeleted(): void }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const [error, setError] = useState<string | null>(null);
  const patch = (body: Parameters<typeof api.patchUser>[1]) => write(() => api.patchUser(user.id, body), setError);
  const profiles = user.displayName !== undefined;
  return (
    <div className="mt-2 mb-1 ml-8 space-y-3 border-l border-border pl-4" data-testid="user-editor">
      {error && <ErrorNote>{error}</ErrorNote>}
      {profiles && !user.isOwner && (
        <SettingRow readOnly agents="none" source="host" label={t("users.selfName")} hint={t("users.selfNameHint")}>
          <span className="text-sm text-muted" data-testid="user-self-name">{user.displayName ?? t("users.selfNameUnset")}</span>
        </SettingRow>
      )}
      {/* Your own name comes from Settings → 你; an alias for yourself means nothing. */}
      {!(user.isOwner && profiles) && (
        <SettingRow agents="none" source="host" label={t(profiles ? "users.alias" : "users.name")} hint={profiles ? t("users.aliasHint") : undefined}>
          <TextField value={user.name} maxLength={64} label={t(profiles ? "users.alias" : "users.name")} onCommit={(v) => (v.trim() && v.trim() !== user.name ? patch({ name: v.trim() }) : undefined)} />
        </SettingRow>
      )}
      <SettingRow agents="none" source="host" label={t("users.color")}>
        {/* cutex keeps a user's colour as #rrggbb only (users.rs validate_color): the shared hex range, no named project colours.
            An older record's name (cyan…) is shown as its colour. */}
        <ColorPopover color={user.color ? projectColor(user.color) : NO_COLOR} label={t("users.color")} data-user-color="">
          <ColorChoices value={user.color ? projectColor(user.color) : null} onChange={(c) => void patch({ color: c })} />
        </ColorPopover>
      </SettingRow>
      {!user.isOwner && <GrantEditor user={user} onSave={(grant) => patch({ grant })} />}
      {!user.isOwner && <IssueTokenHint userId={user.id} />}
      <PersonKeys user={user} list={list} write={write} />
      {!user.isOwner && (
        <SettingsGroup agents="access" source="host"><div className="flex items-center justify-end gap-2 pt-1">
          <span className="text-xs text-subtle">{t("users.delete")}</span>
          <ArmedRemove
            key={user.id}
            title={t("users.delete")}
            armedLabel={t("users.deleteArmed")}
            onRemove={() =>
              void write(() => api.deleteUser(user.id), setError, shownUserName(user)).then((r) => {
                if (r) onDeleted();
              })
            }
          />
        </div></SettingsGroup>
      )}
    </div>
  );
}

/** A user's person identities: known keys (remove), and unknown ones its devices (or this desktop, on the owner) presented (「记到此用户」). */
function PersonKeys({ user, list, write }: { user: UserRecord; list: UsersList; write: Write }) {
  const { t, locale } = useI18n();
  const tt = useT();
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const mine = usePersonIdentity();
  const [error, setError] = useState<string | null>(null);
  if (user.personKeys === undefined && list.tokenPersons === undefined) return null; // an older host
  const keys = user.personKeys ?? [];
  const owners = personKeyOwners(list.users);
  const unknown = unknownKeysOf(list, user.id);
  // The owner's row: this desktop's own key when no user has it yet (a claim normally puts it there —
  // the root credential's and the first device's go on owner — so this shows only when that did not happen).
  const self = user.isOwner && selfKeyUnknown(list.users, mine.publicKey) && !unknown.some((k) => k.publicKey === mine.publicKey) ? mine.publicKey : null;
  const tokenName = (id: string) => {
    const token = list.tokens.find((x) => x.tokenId === id);
    return token ? deviceName(token, tt) : id;
  };
  const add = (publicKey: string) => void write(() => changePersonKeys(api, hostId, user.id, user, (latest) => withPersonKey(latest, { publicKey })), setError, undefined, nameIn(list));
  const remove = (key: PersonKeyRecord) => void write(() => changePersonKeys(api, hostId, user.id, user, (latest) => withoutPersonKey(latest, key.publicKey)), setError, undefined, nameIn(list));
  const rows = keys.length + unknown.length + (self ? 1 : 0);
  return (
    <SettingsGroup agents="access" source="host"><SubList title={t("users.person.title")} empty={t("users.person.none")} count={rows}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {keys.map((key) => (
        <ListRow
          key={key.publicKey}
          leading={<Icon name="identityKey" size="md" className="shrink-0 text-subtle" />}
          title={
            <span className="flex items-center gap-2">
              <KeyPrint publicKey={key.publicKey} known={key.fingerprint} />
              {key.label && <span className="truncate">{key.label}</span>}
              {key.publicKey === mine.publicKey && <ThisComputerBadge />}
            </span>
          }
          detail={Number.isFinite(Date.parse(key.addedAt)) ? t("users.person.addedAt", { t: new Date(key.addedAt).toLocaleDateString(locale) }) : undefined}
          actions={<ArmedRemove title={t("users.person.remove")} armedLabel={t("users.person.removeArmed")} onRemove={() => remove(key)} />}
        />
      ))}
      {unknown.map((k) => (
        <ListRow
          key={k.publicKey}
          frame="bg-warn/5"
          leading={<Icon name="identityKey" size="md" className="shrink-0 text-subtle" />}
          title={<KeyPrint publicKey={k.publicKey} />}
          detail={t("users.person.fromDevices", { devices: k.tokenIds.map(tokenName).join(locale.startsWith("zh") ? "、" : ", ") })}
          actions={<Button onClick={() => add(k.publicKey)}>{t("users.person.add")}</Button>}
        />
      ))}
      {self && (
        <ListRow
          frame="bg-warn/5"
          leading={<Icon name="identityKey" size="md" className="shrink-0 text-subtle" />}
          title={<KeyPrint publicKey={self} known={mine.fingerprint} />}
          detail={t("users.person.selfUnknown")}
          actions={<Button onClick={() => add(self)}>{t("users.person.add")}</Button>}
        />
      )}
    </SubList></SettingsGroup>
  );
}

function SubList({ title, empty, count, children }: { title: string; empty: string; count: number; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted">{title}</div>
      {count ? <div className="px-4">{children}</div> : <p className="text-xs text-subtle">{empty}</p>}
    </div>
  );
}

function GrantEditor({ user, onSave }: { user: UserRecord; onSave(grant: UserGrant): Promise<unknown> }) {
  const { t } = useI18n();
  const sidebar = useTargetSidebar();
  // users-p2-access: the grant also opens read-only files, images and delegation commands.
  const p2 = useTargetFeatures().has(USERS_P2_ACCESS_FEATURE);
  const choices = useMemo(() => grantChoices(sidebar), [sidebar]);
  const saved = user.grant ?? EMPTY_GRANT;
  const [draft, setDraft] = useState<UserGrant>(saved);
  // The saved grant the draft started from: a newer one (this or another device wrote it) replaces an
  // untouched draft; an edited draft is kept (its 未保存 says so).
  const [base, setBase] = useState<UserGrant>(saved);
  if (!sameGrant(base, saved)) {
    setBase(saved);
    setDraft(rebaseGrantDraft(draft, base, saved));
  }
  // The project list 全部项目 replaced, restored when it is turned off again (ids not shown here —
  // archived or unknown projects — included).
  const [keptProjects, setKeptProjects] = useState<string[]>(saved.projects === "all" ? [] : [...saved.projects]);
  const [busy, setBusy] = useState(false);
  const dirty = !sameGrant(draft, saved);
  // Unsaved exactly while it differs from the saved grant (lib/settingsDrafts).
  const card = useSettingsCard(dirty);
  const all = draft.projects === "all";
  const projects = all ? [] : (draft.projects as string[]);
  const save = async () => {
    setBusy(true);
    await onSave(draft);
    setBusy(false);
  };
  return (
    <div ref={card.ref} className="rounded-lg border border-border px-3 py-2.5" data-testid="grant-editor">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <div>
          <div className="text-sm font-medium">{t("users.grant")}</div>
          <div className="text-xs text-subtle">{t(p2 ? "users.grantHintP2" : "users.grantHint")}</div>
        </div>
      </div>
      <SettingRow agents="access" source="host" label={t("users.grant.allProjects")} hint={t("users.grant.allProjectsHint")}>
        <Toggle checked={all} label={t("users.grant.allProjects")} onChange={(on) => {
            const next = toggleAllProjects(draft, on, keptProjects);
            setKeptProjects(next.kept);
            setDraft(next.draft);
          }} />
      </SettingRow>
      {!all && (
        <SettingsGroup agents="access" source="host"><div className="py-2">
          <div className="mb-1 text-xs text-muted">{t("users.grant.projects")}</div>
          {choices.projects.length ? <Checklist label={t("users.grant.projects")} choices={choices.projects} chosen={projects} onToggle={(id, on) => setDraft((d) => ({ ...d, projects: toggleId(d.projects === "all" ? [] : d.projects, id, on) }))} /> : <p className="text-xs text-subtle">{t("users.grant.noProjects")}</p>}
        </div></SettingsGroup>
      )}
      <SettingsGroup agents="access" source="host"><div className="py-2">
        <div className="mb-1 text-xs text-muted">{t("users.grant.standalone")}</div>
        {choices.standalone.length ? <Checklist label={t("users.grant.standalone")} choices={choices.standalone} chosen={draft.standaloneAgents} onToggle={(id, on) => setDraft((d) => ({ ...d, standaloneAgents: toggleId(d.standaloneAgents, id, on) }))} /> : <p className="text-xs text-subtle">{t("users.grant.noStandalone")}</p>}
      </div></SettingsGroup>
      <SettingRow agents="access" source="host" label={t("users.grant.send")} hint={t(p2 ? "users.grant.sendHintP2" : "users.grant.sendHint")}>
        <Toggle checked={draft.send} label={t("users.grant.send")} onChange={(on) => setDraft((d) => ({ ...d, send: on }))} />
      </SettingRow>
      <div className="flex items-center justify-end gap-2 pt-2">
        <span className="text-xs text-subtle">{dirty ? t("users.grant.unsaved") : t("users.grant.saved")}</span>
        <Button primary disabled={!dirty || busy} onClick={() => void save()}>{t("users.grant.save")}</Button>
      </div>
    </div>
  );
}
