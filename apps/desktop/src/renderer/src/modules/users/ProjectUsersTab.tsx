// 项目页 → 可见用户 (`project.tab`): which users of the project's host see this project. Every non-owner
// user with a switch: on = the project id is in that user's `grant.projects`. A switch writes that user's
// whole grant (`PATCH /v2/users/{id}`, as Settings → 用户's grant editor does) with only this project id
// added or removed (model grantWithProject). A user granted 全部项目 shows on and locked; that, the
// standalone agents and send are changed in Settings → 用户 (linked). Owner connections only: the
// module needs `users`, which a non-owner connection's feature set never has; checked here again.
import { useState } from "react";
import { isOwnerFeatures, shownUserName, type UserGrant, type UserRecord } from "../../../../shared/users";
import { ErrorNote, ListRow, Loading, RefreshButton, Section, SettingsGroup, Toggle } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { setSettingsHost } from "../../lib/settingsHost";
import { TargetHostContext, useTargetApi, useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useApp } from "../../store";
import type { ProjectTabProps } from "../slots";
import { message, useUsers } from "./hooks";
import { openUser, USERS_ANCHOR } from "./shared";
import { grantWithProject, projectAccess, refusalText, shownGrant, sortedUsers } from "./model";
import { UserDot } from "./UserDot";
import { ListPreview } from "../../components/ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../../components/ListSubPage";
import { ListPager } from "../../components/ListPager";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { failedAway, useUnreadLines, type FailedAwayNote } from "../../lib/failedAway";
import { FailedAwayLines, FailedAwayNotes } from "../../components/FailedAwayNotes";

export function ProjectUsersTab({ hostId, projectId }: ProjectTabProps) {
  return (
    <TargetHostContext.Provider value={hostId}>
      <ProjectUsers projectId={projectId} />
    </TargetHostContext.Provider>
  );
}

/** Settings → 用户 → 用户 list on the project's host (the settings host picker; reset when Settings closes); with a user,
 *  that user opened there, on the card or on 全部 at their page (review e86a1cf04 P2-2). */
function useOpenUsersSettings(user?: { users: readonly UserRecord[]; id: string }) {
  const hostId = useTargetHostId();
  return () => {
    if (hostId !== (useApp.getState().hosts?.active ?? "local")) setSettingsHost(hostId);
    if (user) openUser(user.users, user.id);
    else useApp.getState().openSettings("access", { anchor: USERS_ANCHOR });
  };
}

function SettingsLink({ user, children }: { user?: { users: readonly UserRecord[]; id: string }; children: React.ReactNode }) {
  const open = useOpenUsersSettings(user);
  return (
    <button onClick={open} className="text-accent hover:underline" data-testid="project-users-settings">
      {children}
    </button>
  );
}

function ProjectUsers({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const owner = isOwnerFeatures(useTargetFeatures());
  const { list, unsupported, error, load } = useUsers();
  /** Users whose write is in flight (their switch is disabled until the listing is read again). */
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  /** Inline errors by user id. */
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  /** Each user's grant as the last write returned it, until the listing has that revision. */
  const [fresh, setFresh] = useState<ReadonlyMap<string, { grant: UserGrant | null; revision: number }>>(new Map());
  // Long lists batch 2 (owner 2026-12-19): five users by name and 「全部（M）›」, which lists them all in place (filter +
  // pages, 返回).
  const [all, setAll] = useState(false);
  const users = list ? sortedUsers(list.users).filter((u) => !u.isOwner) : [];
  const paged = usePagedList(users, { id: "project.users", text: (u) => [shownUserName(u), u.name] });
  // Failures whose line under the row is drawn but not readable where it is (scrolled away, under the pager;
  // readableInList, as Maid 的身份): said above the list too, on the card as in 全部 (reviews 5e8bb1fa5, 5d2720432 P2-1).
  const unread = useUnreadLines(Object.keys(errors), "data-project-user-error");
  if (!owner || unsupported) return null;
  const title = t("users.project.title");
  if (error && !list) return <Section title={title}><ErrorNote>{error}</ErrorNote></Section>;
  if (!list) return <Section title={title}><Loading rows={2} /></Section>;

  const setError = (userId: string, text: string | null) =>
    setErrors((e) => {
      const next = { ...e };
      if (text) next[userId] = text;
      else delete next[userId];
      return next;
    });
  const toggle = async (user: UserRecord, on: boolean) => {
    // One user's grant is one record: a switch is locked while its write runs; other users' writes are independent.
    if (pending.has(user.id)) return;
    setPending((p) => new Set(p).add(user.id));
    setError(user.id, null);
    try {
      const grant = grantWithProject(shownGrant(user, list.revision, fresh), projectId, on);
      const r = await api.patchUser(user.id, { grant });
      if (r.ok) setFresh((f) => new Map(f).set(user.id, { grant: r.value.user.grant, revision: r.value.revision }));
      else setError(user.id, refusalText(r.error, (key, vars) => t(key as never, vars), shownUserName(user)));
    } catch (e) {
      setError(user.id, t("users.error.other", { message: message(e) }));
    }
    // Read the listing again (another write may have moved it too), then unlock.
    await load();
    setPending((p) => {
      const next = new Set(p);
      next.delete(user.id);
      return next;
    });
  };

  const userRow = (user: UserRecord) => {
    const access = projectAccess(shownGrant(user, list.revision, fresh), projectId);
    const busy = pending.has(user.id);
    const name = shownUserName(user);
    return (
      <ListRow
        key={user.id}
        leading={<UserDot user={user} />}
        title={name}
        detail={
          access === "all" ? (
            <span>
              {t("users.summary.all")} · <SettingsLink user={{ users: list.users, id: user.id }}>{t("users.project.changeInSettings")}</SettingsLink>
            </span>
          ) : (
            t(user.grant?.send ? "users.summary.send" : "users.summary.readOnly")
          )
        }
        below={errors[user.id] ? <div className="mt-1" data-project-user-error={user.id}><ErrorNote>{errors[user.id]}</ErrorNote></div> : undefined}
        actions={
          <span title={access === "all" ? t("users.project.allHint") : undefined} data-testid={`project-user-${user.id}`}>
            <Toggle checked={access !== "none"} disabled={busy || access === "all"} label={t("users.project.toggle", { name })} onChange={(on) => void toggle(user, on)} />
          </span>
        }
      />
    );
  };
  // A failed write whose row is not shown (another page, filtered out, past the card's five): said above the list with
  // the user's name until dismissed, so a page turn never hides that access did not change (review e86a1cf04 P2-1).
  const shownIds = new Set((all ? paged.rows : users.slice(0, ON_PAGE)).map((u) => u.id));
  const notes: FailedAwayNote[] = failedAway(Object.entries(errors), shownIds, unread).map(([id, text]) => {
    const user = users.find((u) => u.id === id);
    return { id, name: t("users.project.failedNamed", { name: user ? shownUserName(user) : id }), text, dismiss: t("users.project.dismiss"), onDismiss: () => setError(id, null) };
  });
  const AWAY = "data-project-user-failed-away";
  return (
    <Section title={title} hint={t("users.project.hint")} actions={<RefreshButton label={t("users.refresh")} onClick={() => load()} />}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {users.length === 0 && (
        <p className="py-2 text-xs text-subtle" data-testid="project-users-empty">
          {t("users.project.none")} <SettingsLink>{t("users.project.openSettings")}</SettingsLink>
        </p>
      )}
      {users.length > 0 && all && (
        // The in-place list with its 返回 above it, as InPlaceList draws it; opening it shows its start (review adabe3fc2 P3).
        <div data-in-place-list="project-users">
          <button type="button" className="mb-1 text-xs text-accent hover:underline" onClick={() => setAll(false)}>{t("settings.back")}</button>
          <SettingsGroup agents="access" source="host">
            <ListSubPage id="project-users-all" query={paged.query} onQuery={paged.setQuery} placeholder={t("users.filter")}
              order={t("list.order.name")} view={paged.view} notice={notes.length ? <FailedAwayLines notes={notes} attr={AWAY} /> : undefined}
              empty={paged.matched.length ? undefined : <ListSubPageEmpty filtered={!!paged.query.trim()}>{title}</ListSubPageEmpty>}
              pager={<ListPager list={paged} />}>
              {paged.rows.map(userRow)}
            </ListSubPage>
          </SettingsGroup>
        </div>
      )}
      {users.length > 0 && !all && (
        <ListPreview total={users.length} shown={Math.min(users.length, ON_PAGE)} effect={{ agents: "access", source: "host" }} basis={t("list.basis.name")} none={t("users.project.none")}
          summary={t("users.project.summary", { n: users.length, on: users.filter((u) => projectAccess(shownGrant(u, list.revision, fresh), projectId) !== "none").length })} onAll={() => setAll(true)}
          head={<FailedAwayNotes notes={notes} attr={AWAY} />}>
          <SettingsGroup agents="access" source="host">{users.slice(0, ON_PAGE).map(userRow)}</SettingsGroup>
        </ListPreview>
      )}
    </Section>
  );
}
