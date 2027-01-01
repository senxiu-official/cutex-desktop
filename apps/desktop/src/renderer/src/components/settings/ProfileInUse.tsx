// Settings → Profile → 删除 refused with `profile_in_use`, in the overview card. cutex counts every
// agent configured on the profile or launched on it, archived ones included (lib/profileRefs). One
// row per agent: 打开 (in use) / 查看历史 (archived; the archive page's path) and a click-twice
// permanent delete; two or more archived: delete them all at once. Agents the desktop doesn't list
// can't be opened, only deleted. A deleted row goes away; when none are left the card offers 删除
// right here (no auto-retry). cutex `profile-delete-detach-archived`: archived agents don't have to
// be deleted (one in a project can't be) — when only archived ones are left, 改用默认 Profile 并删除
// deletes the profile with ?archived=detach (cutex clears their profile; a restore uses the default).
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { CutexRefusal } from "../../../../shared/ipc";
import { useI18n } from "../../i18n";
import { ARMED_FORM_BUTTON, useArmed } from "../../lib/armedConfirm";
import { deleteAgentResult, SESSION_FEATURES } from "../../lib/menus";
import { refusalText } from "../../lib/profileCreate";
import { bulkArchivedRefs, canDetachArchived, PROFILE_DETACH_ARCHIVED_FEATURE, profileInUseCount, profileInUseMessage, profileRefs, type DeleteProfileOptions, type ProfileRef } from "../../lib/profileRefs";
import { agentFeaturesOf, lacks } from "../../lib/agentFeatures";
import { Avatar } from "../Avatar";
import { Button, IconButton, ListRow } from "./Form";
import { confirmPermanentDelete } from "../../lib/contextMenu";
import { useTargetFeatures, useTargetHostId, useTargetSelect, useTargetSidebar } from "../../lib/targetHost";
import { Tag } from "../../components/Tag";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { failedAway, useUnreadLines, type FailedAwayNote } from "../../lib/failedAway";
import { FailedAwayLines, FailedAwayNotes } from "../FailedAwayNotes";
import { ListPreview } from "../ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../ListSubPage";
import { ListPager } from "../ListPager";
import { keepsRecoveryCopy } from "../../lib/deleteRecoveryCopy";

/** Names listed in the batch-delete dialog before 「等 N 个」. */
const BULK_NAMES = 5;

const without = <V,>(record: Record<string, V>, key: string) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

export function ProfileInUse({ refusal, color, profile, onDeleteProfile }: { refusal: CutexRefusal; color?: string | null; profile: string; onDeleteProfile(options?: DeleteProfileOptions): Promise<void> }) {
  const { t } = useI18n();
  const sidebar = useTargetSidebar();
  // The profile's host (the settings host): its agents are deleted there.
  const hostId = useTargetHostId();
  const features = useTargetFeatures();
  const canDelete = features.has(SESSION_FEATURES.delete);
  const canDetach = features.has(PROFILE_DETACH_ARCHIVED_FEATURE);
  // Per refusal (a new delete attempt starts over): deleted here, per-row refusals, rows in flight.
  const [shownFor, setShownFor] = useState(refusal);
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  // Long lists batch 2 (owner 2026-12-19): five agents here and 「全部（M）›」 to every one, filtered and paged. The full
  // list opens in place (back with 返回): the rows' deletes and errors belong to this refusal, which a settings sub-page
  // would not have.
  const [all, setAll] = useState(false);
  if (shownFor !== refusal) {
    setShownFor(refusal);
    setGone(new Set());
    setErrors({});
    setAll(false);
  }
  const refs = refusal.sessions ? profileRefs(refusal.sessions, sidebar, gone) : [];
  const tagOf = (ref: ProfileRef) => (ref.archived ? t("settings.profile.refs.tagArchived") : t("settings.profile.refs.tagActive"));
  const paged = usePagedList(refs, { id: "profiles.inUse", text: (ref) => [ref.name, tagOf(ref), ref.session ? null : t("settings.profile.refs.unlisted")] });
  // A row's refusal whose line is not readable where it is (not among the rows drawn — past the five, another page,
  // filtered out — or scrolled away, under the pager): named above the list too (review 5d2720432: every card with row
  // writes). 全部 删除已归档 can refuse rows the card does not show.
  const unread = useUnreadLines(Object.keys(errors), "data-profile-ref-error");
  if (!refusal.sessions) return <p className="text-danger">{refusalText(refusal, t)}</p>;
  const deletableRefs = refs.filter(ref => !lacks(agentFeaturesOf(ref.session), "threadDelete"));
  const bulk = bulkArchivedRefs(deletableRefs, canDelete);

  const remove = async (ref: ProfileRef) => {
    setBusy((b) => new Set(b).add(ref.id));
    setErrors((e) => without(e, ref.id));
    try {
      const result = await deleteAgentResult({ cutexSessionId: ref.id, displayName: ref.name }, t, ref.session?.revision, hostId);
      if (result?.ok) setGone((g) => new Set(g).add(ref.id));
      else if (result) setErrors((e) => ({ ...e, [ref.id]: refusalText(result.error, t) }));
    } catch (e) {
      setErrors((prev) => ({ ...prev, [ref.id]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(ref.id);
        return next;
      });
    }
  };
  // Permanent delete (high risk): the agent menu's dialog for one; for all, the same dialog with the count, the scope
  // (this Profile's archived agents) and their names. Rows still fail one by one with their own error.
  const confirmRemove = async (ref: ProfileRef) => {
    if (await confirmPermanentDelete(t(keepsRecoveryCopy(hostId, [ref.session], features) ? "menu.deleteConfirmKept" : "menu.deleteConfirm", { name: ref.name }), { ok: t("menu.delete"), cancel: t("dialog.cancel") })) await remove(ref);
  };
  const removeAll = async () => {
    const names = bulk.slice(0, BULK_NAMES).map((ref) => ref.name).join(t("settings.profile.refs.nameSep")) + (bulk.length > BULK_NAMES ? t("settings.profile.refs.namesMore", { n: bulk.length - BULK_NAMES }) : "");
    if (!(await confirmPermanentDelete(t(keepsRecoveryCopy(hostId, bulk.map((ref) => ref.session), features) ? "settings.profile.refs.deleteArchivedConfirmKept" : "settings.profile.refs.deleteArchivedConfirm", { n: bulk.length, profile, names }), { ok: t("settings.profile.refs.deleteArchivedOk", { n: bulk.length }), cancel: t("dialog.cancel") }))) return;
    for (const ref of bulk) await remove(ref);
  };

  if (refs.length === 0)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-accent">{t(profileInUseMessage(refs, canDelete))}</p>
        <ArmedButton label={t("settings.profile.refs.deleteNow", { name: profile })} armedLabel={t("settings.profile.refs.deleteNowArmed", { name: profile })} disabled={busy.size > 0} onConfirm={() => onDeleteProfile()} />
      </div>
    );
  const detach = canDetachArchived(refs, canDetach);
  const archivedCount = refs.filter((ref) => ref.archived).length;
  const shownIds = new Set((all ? paged.rows : refs.slice(0, ON_PAGE)).map((ref) => ref.id));
  const notes: FailedAwayNote[] = failedAway(Object.entries(errors), shownIds, unread).map(([id, text]) => ({
    id, name: t("list.failedNamed", { name: refs.find((ref) => ref.id === id)?.name ?? id }), text, dismiss: t("list.dismiss"), onDismiss: () => setErrors((e) => without(e, id)),
  }));
  const AWAY = "data-profile-ref-failed-away";
  const refRow = (ref: ProfileRef) => (
    <RefRow key={ref.id} entry={ref} color={color} canDelete={canDelete && !lacks(agentFeaturesOf(ref.session), "threadDelete")} busy={busy.has(ref.id)} error={errors[ref.id]} onDelete={() => void confirmRemove(ref)} />
  );
  return (
    <div data-in-place-list={all ? "profile-in-use" : undefined}>
      <div className="mb-1 flex items-start gap-2">
        <p className="min-w-0 flex-1 text-danger">{t(profileInUseMessage(refs, canDelete, canDetach), { n: profileInUseCount(refs, canDetach) })}</p>
        {all && <Button onClick={() => setAll(false)}>{t("settings.back")}</Button>}
      </div>
      {all ? (
        <ListSubPage id="profile-in-use-all" query={paged.query} onQuery={paged.setQuery} placeholder={t("settings.profile.refs.filter")}
          order={t("settings.profile.refs.basis")} view={paged.view} notice={notes.length ? <FailedAwayLines notes={notes} attr={AWAY} /> : undefined}
          empty={paged.matched.length ? undefined : <ListSubPageEmpty filtered={!!paged.query.trim()}>{t("settings.profile.refs.title")}</ListSubPageEmpty>}
          pager={<ListPager list={paged} />}>
          {paged.rows.map(refRow)}
        </ListSubPage>
      ) : (
        <ListPreview head={<FailedAwayNotes notes={notes} attr={AWAY} />} total={refs.length} shown={Math.min(refs.length, ON_PAGE)} basis={t("settings.profile.refs.basis")} none={t("settings.profile.refs.title")}
          summary={archivedCount ? t("settings.profile.refs.summary", { n: refs.length, archived: archivedCount }) : undefined} onAll={() => setAll(true)}>
          {refs.slice(0, ON_PAGE).map(refRow)}
        </ListPreview>
      )}
      {(bulk.length > 0 || detach) && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          {bulk.length > 0 && <BulkDelete n={bulk.length} disabled={busy.size > 0} onConfirm={() => void removeAll()} />}
          {detach && (
            <ArmedButton
              label={t("settings.profile.refs.detachDelete", { name: profile })}
              armedLabel={t("settings.profile.refs.detachDeleteArmed", { name: profile })}
              title={t("settings.profile.refs.detachHint")}
              disabled={busy.size > 0}
              onConfirm={() => onDeleteProfile({ archived: "detach" })}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Deletes the profile itself (click twice); disabled while it runs. */
function ArmedButton({ label, armedLabel, title, disabled, onConfirm }: { label: string; armedLabel: string; title?: string; disabled: boolean; onConfirm(): Promise<void> }) {
  const [armed, setArmed] = useArmed();
  const [running, setRunning] = useState(false);
  return armed ? (
    <button disabled={disabled || running} onClick={() => (setRunning(true), void onConfirm().finally(() => (setRunning(false), setArmed(false))))} className={`${ARMED_FORM_BUTTON} max-w-full text-left`}>
      {armedLabel}
    </button>
  ) : (
    <Button wrap disabled={disabled || running} title={title} onClick={() => setArmed(true)}>
      {label}
    </Button>
  );
}

function RefRow({ entry, color, canDelete, busy, error, onDelete }: { entry: ProfileRef; color?: string | null; canDelete: boolean; busy: boolean; error?: string; onDelete(): void }) {
  const { t } = useI18n();
  const select = useTargetSelect();
  const tag = entry.archived ? t("settings.profile.refs.tagArchived") : t("settings.profile.refs.tagActive");
  return (
    <ListRow
      leading={<Avatar name={entry.name} avatar={entry.session?.avatar} seed={entry.id} color={color} size={20} />}
      title={
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{entry.name}</span>
          <Tag tone={entry.archived ? "neutral" : "accent"}>{tag}</Tag>
        </span>
      }
      detail={entry.session ? undefined : t("settings.profile.refs.unlisted")}
      actions={
        <>
          {/* Only agents the desktop lists: select() of any other id opens an empty conversation. */}
          {entry.session && (
            <Button disabled={busy} onClick={() => void select(entry.id)}>
              {entry.archived ? t("settings.profile.refs.history") : t("settings.profile.refs.open")}
            </Button>
          )}
          {canDelete && (
            <IconButton label={t("settings.profile.refs.delete")} danger disabled={busy} onClick={onDelete}>
              <Icon name="delete" />
            </IconButton>
          )}
        </>
      }
      below={error ? <p className="mt-1 text-xs text-danger" data-profile-ref-error={entry.id}>{error}</p> : undefined}
    />
  );
}

/** 永久删除这 N 个已归档的: the permanent-delete dialog with the count and scope (removeAll). */
function BulkDelete({ n, disabled, onConfirm }: { n: number; disabled: boolean; onConfirm(): void }) {
  const { t } = useI18n();
  return (
    <Button wrap disabled={disabled} onClick={onConfirm}>
      <Icon name="delete" className="mr-1 -ml-0.5 inline align-[-2px]" />
      {t("settings.profile.refs.deleteArchived", { n })}
    </Button>
  );
}
