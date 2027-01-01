import { isImeComposing } from "../../lib/ime";
import { ON_PAGE, usePagedList } from "../../lib/listPages";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { ListPreview } from "../ListPreview";
import { ListSubPage, ListSubPageEmpty } from "../ListSubPage";
import { ListPager } from "../ListPager";
import { Icon } from "@cutex-desktop/ui-icons";
// Settings → 主机 → 分组 (multi-host P2, RFC §7.5): create / rename / recolor / reorder / delete host
// groups and edit their members. Every edit sends the whole list (`saveHostGroups`, main validates
// with the same shared rules; lib/hostGroups checks first so errors show inline). Not folded (owner
// rule): one row per group, in switcher order.
import { useEffect, useState } from "react";
import { groupOnCard, revealHostGroup, useHostGroupReveal } from "../../lib/hostGroupReveal";
import { flashElement } from "../../lib/focusRequest";
import { useOwnerWindow } from "../../lib/ownerContext";
import { HOST_PALETTE, sameScope, type HostGroup, type HostGroupError } from "../../../../shared/hosts";
import { useI18n, type MessageKey } from "../../i18n";
import { applyGroupEdit, checkGroupDrafts, freeGroupName, type GroupEdit } from "../../lib/hostGroups";
import type { HostLook } from "../../lib/hostScope";
import { settingsAnchorId } from "../../lib/settingsNav";
import { offerUndo } from "../../lib/undoToast";
import { saveHostGroups, setViewScope, useHostScope } from "../../lib/useHostScope";
import { settingsControlChanged, useSettingsCard } from "../../lib/settingsDrafts";
import { useApp } from "../../store";
import { HostDot } from "../HostMark";
import { Button, InfoTip, Section, TextInput, SettingsGroup } from "./Form";
import { ColorChoices, Swatch } from "../ColorChoices";
import { ColorPopover, NO_COLOR } from "../ColorPopover";
import { HOST_CYAN_BLUE } from "../../lib/colorRange";
import { Tag } from "../../components/Tag";

/** DOM id of a group's row (host card tags scroll here). */
export const hostGroupRowId = (groupId: string) => `${settingsAnchorId("hostGroups")}-${groupId}`;


/**
 * A host / host group colour (owner 2026-12-03: the shared picker, components/ColorChoices): `onNone`'s 「无」 first, the
 * colours hosts get by default (HOST_PALETTE), then the shared range without its cyan and blue hues (project colours use
 * those; HOST_CYAN_BLUE), then any custom colour — a custom one may be anything. The reason is in the (i).
 */
export function SwatchPicker({ value, onChange, onNone, label, customLabel, noneLabel }: { value: string | null; onChange(color: string): unknown; onNone?(): unknown; label: string; customLabel: string; noneLabel?: string }) {
  const { t } = useI18n();
  const current = value?.toLowerCase() ?? null;
  return (
    <ColorPopover color={current ?? NO_COLOR} label={label} state={current === null ? noneLabel : undefined} data-host-color-picker="">
      <ColorChoices value={current} hide={[...HOST_PALETTE, ...HOST_CYAN_BLUE]} fallback="#888888" onChange={(c, el) => settingsControlChanged(el, onChange(c))}
        presets={<>
          {onNone && <Swatch color="linear-gradient(135deg,transparent 45%,var(--color-subtle) 45%,var(--color-subtle) 55%,transparent 55%)" label={noneLabel ?? ""} selected={current === null} aria-pressed={current === null} onClick={(e) => settingsControlChanged(e.currentTarget, onNone())} />}
          {HOST_PALETTE.map((c) => (
            <Swatch key={c} color={c} label={`${label} ${c}`} selected={current === c} aria-pressed={current === c} data-host-default-color={c} onClick={(e) => settingsControlChanged(e.currentTarget, onChange(c))} />
          ))}
          <span className="flex h-6 w-6 items-center justify-center"><InfoTip>{t("host.colorHint")}</InfoTip></span>
        </>} />
    </ColorPopover>
  );
}

/** Member toggles: one chip per host (dot + name), pressed = member. Long lists batch 2 (owner 2026-12-19, list inventory
 *  8): the members first, five chips, then 「+N」 shows the rest (收起 folds them again). */
function MemberChips({ hosts, members, onToggle }: { hosts: readonly HostLook[]; members: readonly string[]; onToggle(hostId: string): void }) {
  const { t } = useI18n();
  const [unfolded, setUnfolded] = useState(false);
  const ordered = [...hosts.filter((h) => members.includes(h.id)), ...hosts.filter((h) => !members.includes(h.id))];
  const more = ordered.length - ON_PAGE;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {(unfolded ? ordered : ordered.slice(0, ON_PAGE)).map((h) => {
        const on = members.includes(h.id);
        return (
          <button
            key={h.id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(h.id)}
            className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-caption/[inherit] ${on ? "border-accent/60 bg-accent/10 text-foreground" : "border-border text-subtle hover:text-foreground"}`}
          >
            <HostDot color={h.color} status={h.indicator.status} size={7} />
            <span className="max-w-32 truncate">{h.label}</span>
          </button>
        );
      })}
      {more > 0 && (
        <button type="button" className="rounded-md px-1.5 py-0.5 text-caption/[inherit] text-accent hover:underline" data-group-members-more="" onClick={() => setUnfolded((v) => !v)}>
          {unfolded ? t("list.fold") : t("list.moreN", { n: more })}
        </button>
      )}
    </span>
  );
}

function useGroupEdits() {
  const hostsState = useApp((s) => s.hosts);
  const scope = useHostScope();
  const groups = hostsState?.groups ?? [];
  const hostIds = scope.hosts.map((h) => h.id);
  /** Apply an edit: null = sent (or nothing to do), else the inline error. */
  const apply = async (edit: GroupEdit): Promise<{ error: HostGroupError; index: number } | null> => {
    const drafts = applyGroupEdit(groups, edit, hostIds);
    const check = checkGroupDrafts(drafts, hostIds);
    if (!check.ok) return check;
    await saveHostGroups(drafts);
    return null;
  };
  return { groups, scope, apply };
}

function GroupRow({ group, index, count, apply }: { group: HostGroup; index: number; count: number; apply(edit: GroupEdit): Promise<{ error: HostGroupError; index: number } | null> }) {
  const { t } = useI18n();
  const scope = useHostScope();
  const [name, setName] = useState(group.name);
  const [error, setError] = useState<HostGroupError | null>(null);
  // The name saves on Enter / blur: unsaved until that rename succeeded (lib/settingsDrafts).
  const nameCard = useSettingsCard();
  const shown = sameScope(scope.scope, { kind: "group", id: group.id });
  const known = group.hosts.filter((id) => scope.host(id));
  const run = async (edit: GroupEdit) => {
    const r = await apply(edit);
    setError(r && r.index === index ? r.error : null);
    return r;
  };
  // Deletes at once; 撤销 saves the groups as they were before (owner 2026-12-05: undo, not click-twice).
  const remove = async () => {
    const snapshot = useApp.getState().hosts?.groups ?? [];
    if (await run({ kind: "delete", id: group.id })) return;
    offerUndo(t("undoToast.deleted", { name: group.name }), () => saveHostGroups(snapshot));
  };
  const commitName = async () => {
    if (name.trim() === group.name) return setName(group.name);
    const upTo = nameCard.revision();
    if (!(await run({ kind: "rename", id: group.id, name }))) nameCard.saved(upTo);
  };
  return (
    <SettingsGroup agents="none" source="local"><div id={hostGroupRowId(group.id)} className="-mx-4 scroll-mt-4 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex items-center gap-2">
        <Icon name="hostGroup" className="shrink-0 text-muted" style={group.color ? { color: group.color } : undefined} />
        <TextInput
          inputRef={nameCard.ref}
          width="w-48"
          value={name}
          label={t("hostGroups.name")}
          maxLength={64}
          onChange={(v) => {
            setName(v);
            setError(null);
          }}
          onBlur={() => void commitName()}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Enter") void commitName();
            else if (e.key === "Escape") {
              setName(group.name);
              setError(null);
            }
          }}
        />
        {shown && <Tag tone="accent">{t("host.active")}</Tag>}
        {known.length === 0 && <span className="text-caption/[inherit] text-subtle">{t("hostGroups.noMembers")}</span>}
        <span className="flex-1" />
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" title={t("hostGroups.moveUp")} aria-label={t("hostGroups.moveUp")} disabled={index === 0} onClick={() => void run({ kind: "move", id: group.id, delta: -1 })} className="rounded p-1 text-subtle hover:bg-surface-2 hover:text-foreground disabled:opacity-30">
            <Icon name="send" />
          </button>
          <button type="button" title={t("hostGroups.moveDown")} aria-label={t("hostGroups.moveDown")} disabled={index === count - 1} onClick={() => void run({ kind: "move", id: group.id, delta: 1 })} className="rounded p-1 text-subtle hover:bg-surface-2 hover:text-foreground disabled:opacity-30">
            <Icon name="moveDown" />
          </button>
          <Button onClick={() => void remove()}>{t("hostGroups.delete")}</Button>
          {!shown && (
            <Button primary disabled={known.length === 0} onClick={() => void setViewScope({ kind: "group", id: group.id })}>
              {t("hostGroups.show")}
            </Button>
          )}
        </div>
      </div>
      {error && <div className="mt-1 pl-6 text-xs text-danger">{t(`hostGroups.error.${error}` as MessageKey)}</div>}
      <div className="mt-2 flex flex-col gap-2 pl-6 text-xs text-muted">
        <span className="flex items-start gap-2">
          <span className="shrink-0 pt-0.5">{t("hostGroups.members")}</span>
          <MemberChips hosts={scope.hosts} members={group.hosts} onToggle={(hostId) => void run({ kind: "toggleMember", id: group.id, hostId })} />
        </span>
        <span className="flex items-center gap-2">
          <span className="shrink-0">{t("hostGroups.color")}</span>
          <SwatchPicker
            value={group.color ?? null}
            label={t("hostGroups.color")}
            customLabel={t("host.colorCustom")}
            noneLabel={t("hostGroups.colorNone")}
            onNone={() => run({ kind: "recolor", id: group.id, color: null }).then((refused) => !refused)}
            onChange={(color) => run({ kind: "recolor", id: group.id, color }).then((refused) => !refused)}
          />
        </span>
      </div>
    </div></SettingsGroup>
  );
}

function NewGroupForm({ groups, apply, onDone }: { groups: readonly HostGroup[]; apply(edit: GroupEdit): Promise<{ error: HostGroupError; index: number } | null>; onDone(createdAfter?: ReadonlySet<string>): void }) {
  const { t } = useI18n();
  const scope = useHostScope();
  const [name, setName] = useState(() => freeGroupName(groups, t("hostGroups.defaultName")));
  const [members, setMembers] = useState<string[]>([]);
  const [color, setColor] = useState<string | null>(null);
  const [error, setError] = useState<HostGroupError | null>(null);
  // Unsaved from the first change until the group is created, which closes it (lib/settingsDrafts).
  const card = useSettingsCard();
  const create = async () => {
    // The groups before this one (read before the write: the store may list the new group as the write resolves).
    const prior = new Set(groups.map((g) => g.id));
    const r = await apply({ kind: "create", name, hosts: members, color });
    if (r) setError(r.error);
    else onDone(prior);
  };
  return (
    <SettingsGroup agents="none" source="local"><div ref={card.ref} className="-mx-4 border-b border-border bg-surface-2/40 px-4 py-3">
      <div className="flex items-center gap-2">
        <Icon name="hostGroup" className="shrink-0 text-muted" style={color ? { color } : undefined} />
        <TextInput
          width="w-48"
          autoFocus
          value={name}
          label={t("hostGroups.name")}
          maxLength={64}
          onChange={(v) => {
            setName(v);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Enter") void create();
            else if (e.key === "Escape") onDone();
          }}
        />
        <span className="flex-1" />
        <Button onClick={() => onDone()}>{t("dialog.cancel")}</Button>
        <Button primary disabled={!name.trim()} onClick={() => void create()}>
          {t("hostGroups.create")}
        </Button>
      </div>
      {error && <div className="mt-1 pl-6 text-xs text-danger">{t(`hostGroups.error.${error}` as MessageKey)}</div>}
      <div className="mt-2 flex flex-col gap-2 pl-6 text-xs text-muted">
        <span className="flex items-start gap-2">
          <span className="shrink-0 pt-0.5">{t("hostGroups.members")}</span>
          <MemberChips hosts={scope.hosts} members={members} onToggle={(id) => (card.changed(), setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id])))} />
        </span>
        <span className="flex items-center gap-2">
          <span className="shrink-0">{t("hostGroups.color")}</span>
          <SwatchPicker value={color} label={t("hostGroups.color")} customLabel={t("host.colorCustom")} noneLabel={t("hostGroups.colorNone")} onNone={() => setColor(null)} onChange={setColor} />
        </span>
      </div>
    </div></SettingsGroup>
  );
}

/** 分组. Long lists (owner 2026-12-19, docs/ui/long-list.md §0): the card shows the first five in your order and
 *  「全部（M）›」; the sub-page lists them all, paged, with the same rows (moving a group works on the whole order). */
export function HostGroupsSection() {
  const { t } = useI18n();
  const { groups, apply } = useGroupEdits();
  const [adding, setAdding] = useState(false);
  const shown = groups.slice(0, ON_PAGE);
  // A group just created goes last in your order: shown where it is, on the card or on 全部 at its page (review e86a1cf04
  // P3). The groups before it are kept until the new one is listed.
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  const win = useOwnerWindow();
  const created = before ? groups.find((g) => !before.has(g.id)) : undefined;
  useEffect(() => {
    if (!created) return;
    setBefore(null);
    if (!groupOnCard(groups.indexOf(created))) {
      revealHostGroup(created.id);
      return void useApp.getState().openSettings("hosts", { sub: "groups" });
    }
    const frame = win.requestAnimationFrame(() => {
      const row = win.document.getElementById(hostGroupRowId(created.id));
      row?.scrollIntoView({ block: "nearest" });
      if (row) flashElement(row);
    });
    return () => win.cancelAnimationFrame(frame);
  }, [created, groups, win]);
  return (
    <Section
      id={settingsAnchorId("hostGroups")}
      title={t("hostGroups.title")}
      hint={t("hostGroups.hint")}
      actions={
        <SettingsGroup agents="none" source="local"><Button disabled={adding} onClick={() => setAdding(true)}>
          {t("hostGroups.new")}
        </Button></SettingsGroup>
      }
    >
      {adding && <NewGroupForm groups={groups} apply={apply} onDone={(prior) => { setAdding(false); if (prior) setBefore(prior); }} />}
      {groups.length > 0 && (
        <ListPreview total={groups.length} shown={shown.length} effect={{ agents: "none", source: "local" }} basis={t("list.basis.yourOrder")} none={t("hostGroups.empty")}
          summary={t("hostGroups.summary", { n: groups.length })} onAll={() => useApp.getState().openSettings("hosts", { sub: "groups" })}>
          {shown.map((g, i) => (
            // Keyed by id + name: a rename from elsewhere resets the row's draft name.
            <GroupRow key={`${g.id}:${g.name}`} group={g} index={i} count={groups.length} apply={apply} />
          ))}
        </ListPreview>
      )}
      {groups.length === 0 && !adding && <p className="py-2 text-xs text-subtle">{t("hostGroups.empty")}</p>}
    </Section>
  );
}

/** 主机 → 分组: every group in your order, paged; a row's position is its place in the whole order. A group link
 *  (lib/hostGroupReveal) turns to the group's page, clears a filter that hides it, and scrolls to its row. */
export function HostGroupsSubPage() {
  const { t } = useI18n();
  useScrollToSettingsAnchor();
  const { groups, apply } = useGroupEdits();
  const reveal = useHostGroupReveal();
  const list = usePagedList(groups, { id: "hosts.groups", text: (g) => [g.name], reveal: (g) => g.id === reveal.id, revealKey: reveal.id ? `${reveal.id}#${reveal.n}` : null });
  const win = useOwnerWindow();
  useEffect(() => {
    if (!reveal.id) return;
    const frame = win.requestAnimationFrame(() => {
      const row = win.document.getElementById(hostGroupRowId(reveal.id!));
      if (!row) return;
      row.scrollIntoView({ block: "center" });
      flashElement(row);
      useHostGroupReveal.setState({ id: null }); // once per link: opening 全部 later starts at page 1
    });
    return () => win.cancelAnimationFrame(frame);
  }, [reveal.id, reveal.n, win]);
  return (
    <ListSubPage id={settingsAnchorId("hostGroups-all")} query={list.query} onQuery={list.setQuery} placeholder={t("hostGroups.filter")}
      order={t("list.basis.yourOrder")} view={list.view}
      empty={list.matched.length ? undefined : <ListSubPageEmpty filtered={!!list.query.trim()}>{t("hostGroups.empty")}</ListSubPageEmpty>}
      pager={<ListPager list={list} />}>
      {list.rows.map((g) => <GroupRow key={`${g.id}:${g.name}`} group={g} index={groups.indexOf(g)} count={groups.length} apply={apply} />)}
    </ListSubPage>
  );
}
