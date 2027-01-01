// The one list of {{owner}}变量 every entry shows (the conversation's quick list, 项目 › 设置, Settings), seen from one level:
// an agent (its own values, then its project's, then the whole host's), a project, or the whole host. One line per
// variable (owner 2026-12-17: 「太丑了，而且空间利用率极低」): the name, a small tag for where the value comes from (项目 /
// 主机 / 本智能体; one set for this agent alone stands out, with 恢复继承 beside it), the expiry when it has one, and the
// control. A 是 / 否 variable switches with one click and a 单选 one picks from its options, at the level the value in
// effect comes from (owner 2026-12-17: a project's value is changed in the project, never overridden for one agent by
// accident). Hover the name for its key, purpose and full source. The tag or ⋯ opens one row at a time below it: 改在
// (another level), every level's own value, 清除 / 恢复继承 / 修改. A change a narrower level still overrides says so with
// 恢复继承. The toast names the level and offers 撤销. 清除 (未设置 at that level, hiding the levels above — also over an
// inherited value) and 恢复继承 (this level's record removed) are undone the same way — no confirmation (memory
// feedback-confirm-only-irreversible). 撤销 puts the level back only while it still holds what this write made (store
// writeWithUndo). Values in effect come first (this agent's own first, then by name); the rest fold into 「另有 N 个未生效」;
// above 6 variables a filter by name, key or purpose sits in the header row. The list is per view: the conversation's
// keys it by host, agent and project (Views), so an editor never carries over to another agent. Closing an editor
// returns focus to its row. A row draws what useOwnerVariableRow knows (levels, the 改在 level, the writes).
// The conversation's popover (compact) groups the values in effect under their source instead of a tag per row and draws
// each with ./PopoverRow (direction A, owner 2026-12-18; docs/ui/popover-style.md); Settings and the project page keep Row.
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import {
  resolveOwnerVariable, sameOwnerVariableScope, type OwnerVariableContext, type OwnerVariableScope, type OwnerVariablesView, type ResolvedOwnerVariable,
} from "@cutex-desktop/cutex-client/ownerVariables";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { Segmented, SettingsGroup, Toggle } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { isImeComposing } from "../../lib/ime";
import { formatAt, useClock } from "../../lib/time";
import { useHostData } from "../../lib/useHostScope";
import { OwnerVariableEditor } from "./Editor";
import { EditorDialog } from "./EditorDialog";
import { byName, scopeText, shownValue, switchOn, valueText } from "./model";
import { PopoverRow, SourceHeading } from "./PopoverRow";
import { levelLabel, ROW_LINK, SOURCE_ORDER } from "./rowParts";
import { agentOnlyValue, recordAtLevel, useOwnerVariableRow } from "./useOwnerVariableRow";

/** An open editor: a variable (`key`) or a new one (null); `scope` the 改在 level it was opened at (else the record in effect). */
type Edit = { id: number; key: string | null; scope?: OwnerVariableScope };
type T = ReturnType<typeof useI18n>["t"];

/** Above this many variables the header row offers a filter (by name, key or purpose). */
export const FILTER_FROM = 7;

export function VariableList({ hostId, view, ctx, compact = false, off = false, head, intro, trail }: {
  hostId: string; view: OwnerVariablesView; ctx: OwnerVariableContext;
  /** The conversation's popover: tighter rows, the purpose on hover only, a list of bounded height. */
  compact?: boolean;
  /** Off for the agent shown (the conversation): it reads none of them, so the groups are 已设置 / 未设置, not 生效. */
  off?: boolean;
  /** The header row's start (the conversation's state line) and end (全部变量); the filter sits between. */
  head?: ReactNode; trail?: ReactNode;
  /** Under the header row (the conversation's switch while off). */
  intro?: ReactNode;
}) {
  const { t } = useI18n();
  const host = useHostData(hostId);
  const connected = host?.daemon.kind === "connected";
  const now = useClock();
  // Open editors, each its own instance (review 2026-12-18 P2): Settings and the project page keep several in place, so
  // starting another or filtering never drops a draft; a save that finishes late closes only the editor that sent it.
  const [editing, setEditing] = useState<readonly Edit[]>([]);
  const nextId = useRef(0);
  // Editors saving now: their dialog ignores Esc like their 取消 does.
  const saving = useRef(new Set<number>());
  const [open, setOpen] = useState<string | null>(null);
  const [showRest, setShowRest] = useState(false);
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const back = useRef<string | null>(null);
  // While filtering, the list keeps the height it had: matches appear without the popover jumping.
  const [hold, setHold] = useState<number | null>(null);
  const blocked = connected ? null : t("owner-variables.reason.offline");
  // The conversation edits in a dialog over the list (EditorDialog), one at a time; Settings and the project page in place of the row.
  const inPlace = !compact;
  const start = (e: Omit<Edit, "id">) => setEditing((all) => {
    if (all.some((x) => x.key === e.key)) return all;
    const next = { ...e, id: nextId.current++ };
    return inPlace ? [...all, next] : [next];
  });
  const close = (id: number) => {
    const done = editing.find((x) => x.id === id);
    if (!done) return;
    saving.current.delete(id);
    back.current = done.key !== null ? `[data-owner-variable="${done.key}"] [data-owner-variable-edit]` : "[data-owner-variable-new]";
    setEditing((all) => all.filter((x) => x.id !== id));
  };
  useEffect(() => {
    if (!back.current) return;
    (list.current?.querySelector(back.current) as HTMLElement | null)?.focus();
    back.current = null;
  }, [editing]);
  const editorProps = (e: Edit) => ({ onDone: () => close(e.id), onBusy: (b: boolean) => void (b ? saving.current.add(e.id) : saving.current.delete(e.id)) });
  const filterable = view.definitions.length >= FILTER_FROM;
  // The height is taken before the first keystroke narrows the list.
  const filter = (text: string) => {
    setHold(text.trim() ? (hold ?? scroll.current?.offsetHeight ?? null) : null);
    setQuery(text);
  };
  // A text box, not type=search: its own Esc would clear the text, also mid-composition.
  const filterProps = {
    type: "text", role: "searchbox", value: query, onChange: (e: ChangeEvent<HTMLInputElement>) => filter(e.target.value),
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => { if (e.key !== "Escape" || isImeComposing(e) || !query) return; e.preventDefault(); e.stopPropagation(); filter(""); },
    placeholder: t("owner-variables.filter"), "aria-label": t("owner-variables.filterHint"), "data-tip": t("owner-variables.filterHint"), spellCheck: false, "data-owner-variables-filter": "",
  };
  const q = filterable ? query.trim().toLocaleLowerCase() : "";
  const rows = [...view.definitions].sort(byName).map((d) => ({ d, r: resolveOwnerVariable(view, d, ctx, now) }));
  const editedHere = (key: string) => inPlace && editing.some((e) => e.key === key);
  // An editor in the list stays while filtered away (its draft lives in it).
  const matches = q ? rows.filter(({ d }) => editedHere(d.key) || [d.name, d.key, d.description].some((s) => s.toLocaleLowerCase().includes(q))) : rows;
  const first = (a: { r: ResolvedOwnerVariable }) => (agentOnlyValue(ctx, a.r) ? 0 : 1);
  const inEffect = matches.filter(({ r }) => r.status === "set").sort((a, b) => first(a) - first(b));
  const rest = matches.filter(({ r }) => r.status !== "set");
  // A row being edited stays in view even when folded away.
  const restShown = q !== "" || showRest || rest.some(({ d }) => editedHere(d.key));
  // One keyed list: a row (or its open editor) that moves between the two groups keeps its state.
  const shown: ((typeof rows)[number] | "fold")[] = [...inEffect, ...(rest.length > 0 && q === "" ? ["fold" as const] : []), ...(restShown ? rest : [])];
  // The popover groups the values in effect by where they come from (direction A, owner 2026-12-18): this agent alone,
  // its project, the whole host — each under a heading with that level's identity and count. Still one keyed list.
  type Heading = { heading: OwnerVariableScope; count: number };
  const popoverItems: ((typeof rows)[number] | "fold" | Heading)[] = !compact ? [] : [
    ...SOURCE_ORDER.flatMap((kind) => {
      const group = inEffect.filter(({ r }) => r.record!.scope.kind === kind);
      return group.length ? [{ heading: group[0]!.r.record!.scope, count: group.length }, ...group] : [];
    }),
    ...(rest.length > 0 && q === "" ? ["fold" as const] : []), ...(restShown ? rest : []),
  ];
  const restText = off ? (inEffect.length ? "owner-variables.restOff" : "owner-variables.restNoneOff") : (inEffect.length ? "owner-variables.rest" : "owner-variables.restNone");
  // An editor starts at its level (the row's 改在 one); it reads that level itself (useOwnerVariableEditor targetBasis).
  const recordAt = (key: string, scope: OwnerVariableScope | undefined, r: ResolvedOwnerVariable) => scope ? recordAtLevel(view, key, scope) : r.ownRecord ?? r.record;
  const newEdit = editing.find((e) => e.key === null);
  const dialogEdit = inPlace ? null : editing[0] ?? null;
  // Every value here is kept on the host and read by its agents at once (立即生效 · 主机). Settings and the project page
  // show that marker like every setting there; the conversation's popover names the host in its head when there are
  // several (Views).
  return (
    <SettingsGroup agents="now" source="host">
    {({ attributes, marker }) => (
    <div ref={list} {...attributes} className="flex min-w-0 flex-col gap-1" data-owner-variables-list={ctx.kind}>
      {!compact && marker}
      {(head || trail || (filterable && !compact)) && (
        <div className={`flex min-w-0 items-center gap-2 text-caption text-subtle ${compact ? "px-1.5 pt-1" : ""}`} data-owner-variables-head="">
          <span className="min-w-0 flex-1 truncate">{head}</span>
          {filterable && !compact && (
            <span className="relative w-28 shrink-0">
              <Icon name="search" size="xs" className="pointer-events-none absolute top-1/2 left-1.5 -translate-y-1/2 text-subtle" />
              <input {...filterProps} className="h-6 w-full rounded-md border border-border bg-background pr-1 pl-5 text-caption text-foreground outline-none placeholder:text-subtle focus:border-accent" />
            </span>
          )}
          {trail}
        </div>
      )}
      {/* The popover: the filter on its own row under the head (popover-style §6). */}
      {filterable && compact && (
        <label className="flex h-8 min-w-0 items-center gap-2 rounded-lg bg-surface-2/60 px-2.5 text-subtle focus-within:ring-1 focus-within:ring-accent">
          <Icon name="search" size="sm" className="shrink-0" />
          <input {...filterProps} className="min-w-0 flex-1 bg-transparent text-ui text-foreground outline-none placeholder:text-subtle" />
        </label>
      )}
      {intro}
      <div ref={scroll} className={`flex min-w-0 flex-col gap-px ${compact ? "max-h-80 overflow-y-auto overscroll-contain" : ""}`} style={hold ? { minHeight: hold } : undefined} data-owner-variables-rows="">
        {rows.length === 0 && !newEdit && <p className="px-1.5 py-1 text-xs text-subtle">{t("owner-variables.list.empty")}</p>}
        {q !== "" && matches.length === 0 && <p className="px-1.5 py-1 text-xs text-subtle" data-owner-variables-no-match="">{t("owner-variables.noMatch")}</p>}
        {(compact ? popoverItems : shown as typeof popoverItems).map((item) => {
          if (item === "fold") return (
            <button key=" rest" type="button" aria-expanded={restShown} onClick={() => setShowRest((x) => !x)} data-owner-variables-rest={rest.length}
              className={compact ? "flex items-center gap-1 self-start rounded-md px-2 pt-2 pb-1 text-caption text-subtle hover:text-foreground"
                : "flex items-center gap-1 self-start rounded-md px-1.5 py-1 text-caption text-subtle hover:bg-hover hover:text-muted"}>
              <Icon name={restShown ? "expand" : "collapsed"} size="xs" />
              {t(restText, { n: rest.length })}
            </button>
          );
          if ("heading" in item) return <SourceHeading key={` ${item.heading.kind}`} hostId={hostId} level={item.heading} count={item.count} />;
          if (compact) return (
            <PopoverRow key={item.d.key} hostId={hostId} view={view} ctx={ctx} r={item.r} now={now} blocked={blocked} open={open === item.d.key}
              onOpen={(on) => setOpen(on ? item.d.key : null)} onEdit={(scope) => start({ key: item.d.key, scope })} />
          );
          const e = inPlace ? editing.find((x) => x.key === item.d.key) : undefined;
          return e
            ? <OwnerVariableEditor key={item.d.key} hostId={hostId} view={view} ctx={ctx} definition={item.d} scope={e.scope} record={recordAt(item.d.key, e.scope, item.r)} {...editorProps(e)} />
            : <Row key={item.d.key} hostId={hostId} view={view} ctx={ctx} r={item.r} now={now} compact={compact} blocked={blocked} open={open === item.d.key}
                onOpen={(on) => setOpen(on ? item.d.key : null)} onEdit={(scope) => start({ key: item.d.key, scope })} />;
        })}
        {inPlace && newEdit && <OwnerVariableEditor hostId={hostId} view={view} ctx={ctx} {...editorProps(newEdit)} />}
      </div>
      {dialogEdit && (() => {
        const row = dialogEdit.key !== null ? rows.find(({ d }) => d.key === dialogEdit.key) : null;
        if (dialogEdit.key !== null && !row) return null;
        return (
          <EditorDialog label={row ? t("owner-variables.editor.edit", { name: row.d.name }) : t("owner-variables.editor.new")} onClose={() => close(dialogEdit.id)} canClose={() => !saving.current.has(dialogEdit.id)}>
            {row
              ? <OwnerVariableEditor key={dialogEdit.id} hostId={hostId} view={view} ctx={ctx} definition={row.d} scope={dialogEdit.scope} record={recordAt(row.d.key, dialogEdit.scope, row.r)} framed={false} {...editorProps(dialogEdit)} />
              : <OwnerVariableEditor key={dialogEdit.id} hostId={hostId} view={view} ctx={ctx} framed={false} {...editorProps(dialogEdit)} />}
          </EditorDialog>
        );
      })()}
      {!(inPlace && newEdit) && (
        <div>
          <ReasonButton className={compact ? "flex items-center gap-1 rounded-md px-2 py-1 text-caption text-subtle hover:text-foreground aria-disabled:opacity-50" : btn({ variant: "ghost", size: "sm" })}
            reason={blocked} onClick={() => { start({ key: null }); filter(""); }} data-owner-variable-new="">
            <Icon name="add" size={compact ? "xs" : "sm"} /> {t("owner-variables.new")}
          </ReasonButton>
        </div>
      )}
    </div>
    )}
    </SettingsGroup>
  );
}

/** The row's source tag: 本智能体 / 项目 / 主机. */
function sourceTag(t: T, scope: OwnerVariableScope): string {
  return t(scope.kind === "agent" ? "owner-variables.src.agent" : scope.kind === "project" ? "owner-variables.src.project" : "owner-variables.src.global");
}

const LINK = ROW_LINK;

function Row({ hostId, view, ctx, r, now, compact, blocked, open, onOpen, onEdit }: { hostId: string; view: OwnerVariablesView; ctx: OwnerVariableContext; r: ResolvedOwnerVariable; now: number; compact: boolean; blocked: string | null; open: boolean; onOpen(on: boolean): void; onEdit(scope: OwnerVariableScope): void }) {
  const { t } = useI18n();
  const {
    sidebar, busy, reason, levels, here, target, pickLevel, atTarget, rt, targetName, targetGlobal, targetAbove, agentOnly, showTag, expires, above, shadowed,
    canClear, readsElsewhere, levelRows, set, inheritHere, inheritAt, clearAt,
  } = useOwnerVariableRow({ hostId, view, ctx, r, now, blocked, open });
  const d = r.definition;
  const targetShown = shownValue(t, rt);
  const shown = shownValue(t, r);
  // Where the value in effect comes from: the full words on hover, a short tag on the row (useOwnerVariableRow showTag).
  const source = !r.record ? null : agentOnly ? t("owner-variables.tag.agentOwn") : r.own ? t("owner-variables.own") : t("owner-variables.inherited", { source: scopeText(t, r.record.scope, sidebar) });
  // Only a value with an end says when (长期 goes unsaid).
  const expiryText = expires === null ? null : r.status === "expired" ? t("owner-variables.expires.passed", { time: formatAt(expires, now) }) : t("owner-variables.expires.at", { time: formatAt(expires, now) });
  const tip = [d.name, d.key, d.description, source ?? shown, expiryText ?? (r.record ? t("owner-variables.expires.never") : null)].filter(Boolean).join("\n");
  return (
    <div className={`group/ov flex min-w-0 flex-col rounded-md ${open ? "bg-surface-2/50" : ""}`} data-owner-variable={d.key} data-owner-variable-target={target.kind} data-owner-variable-target-value={rt.status === "set" ? String(rt.record!.value) : ""} data-owner-variable-status={r.status} data-owner-variable-own={r.own ? "" : undefined}>
      <div className={`flex min-h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 ${compact ? "py-0.5" : "py-1"} ${open ? "" : "hover:bg-hover/60"}`}>
        <span className="min-w-0 shrink truncate text-ui" data-tip={tip} data-owner-variable-name="">{d.name}</span>
        {/* Settings and the project page: the key beside the name (the popover keeps it in the tooltip). */}
        {!compact && <span className="min-w-0 shrink-[3] truncate font-mono text-caption text-subtle" data-owner-variable-key="">{d.key}</span>}
        {showTag && (
          // Set for this agent alone: the accent tag (a fact, nothing to handle — not the attention colour); inherited: neutral.
          <button type="button" aria-expanded={open} aria-label={source!} data-tip={source!} onClick={() => onOpen(!open)} data-owner-variable-source={r.record!.scope.kind} className="flex shrink-0 rounded-chip">
            <Tag tone={agentOnly ? "accent" : "neutral"}>{sourceTag(t, r.record!.scope)}</Tag>
          </button>
        )}
        {agentOnly && above && (
          <ReasonButton className={LINK} reason={reason} title={t("owner-variables.action.inheritHint", { value: shownValue(t, above) })} aria-label={t("owner-variables.action.inheritNamed", { name: d.name })}
            onClick={inheritHere} data-owner-variable-to-inherit="">{t("owner-variables.action.toInherit")}</ReasonButton>
        )}
        {expiryText && <span className="min-w-0 shrink-[2] truncate text-caption text-subtle" data-owner-variable-expiry="">{expiryText}</span>}
        <span className="flex-1" />
        {d.type === "boolean" ? (
          <span className="flex shrink-0 items-center gap-1.5" data-tip={blocked ?? t("owner-variables.toggleHint", { scope: targetName, value: valueText(t, !switchOn(rt)) })}>
            {/* 是 / 否 is the switch itself; 未设置 / 已清除 / 已过期 are said. */}
            {rt.status !== "set" && <span className="text-caption text-subtle" data-owner-variable-value="">{targetShown}</span>}
            <Toggle checked={switchOn(rt)} disabled={busy || !!blocked} label={t("owner-variables.toggle", { name: d.name, value: targetShown })} onChange={(v) => set(v)} />
          </span>
        ) : (
          <select className="min-w-0 max-w-[9em] shrink-0 rounded-md border border-border bg-background px-1 py-px text-caption outline-none focus:border-accent disabled:opacity-50"
            aria-label={t("owner-variables.pickNamed", { name: d.name, scope: targetName })} title={blocked ?? t("owner-variables.pick", { scope: targetName })} disabled={busy || !!blocked}
            value={rt.status === "set" ? String(rt.record!.value) : ""} onChange={(e) => e.target.value && set(e.target.value)} data-owner-variable-value="">
            <option value="" disabled>{targetShown}</option>
            {d.options.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )}
        <button type="button" aria-expanded={open} aria-label={t("owner-variables.more", { name: d.name })} data-tip={t("owner-variables.moreHint")} onClick={() => onOpen(!open)} data-owner-variable-more=""
          className={`-mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-muted ${open ? "bg-hover text-muted" : ""}`}>
          <Icon name="more" size="xs" />
        </button>
      </div>
      {!compact && d.description && <p className="-mt-0.5 truncate px-1.5 pb-1 text-caption text-muted" title={d.description}>{d.description}</p>}
      {shadowed && r.record && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 px-1.5 pb-1 text-caption text-warn-text" data-owner-variable-shadowed="">
          <span className="min-w-0 [overflow-wrap:anywhere]">{t("owner-variables.shadowed", { scope: sameOwnerVariableScope(r.record.scope, here) ? levelLabel(t, here) : scopeText(t, r.record.scope, sidebar), value: shown })}</span>
          {sameOwnerVariableScope(r.record.scope, here) && (
            <ReasonButton className={LINK} reason={reason} onClick={inheritHere} data-owner-variable-shadow-inherit="">{t("owner-variables.action.toInherit")}</ReasonButton>
          )}
        </div>
      )}
      {open && (
        <div className="flex min-w-0 flex-col gap-1 px-1.5 pt-0.5 pb-1.5 text-caption" data-owner-variable-details="">
          {compact && d.description && <p className="text-muted [overflow-wrap:anywhere]">{d.description}</p>}
          {/* 改在: which level a change from this row goes to (by default where the value in effect comes from). */}
          {levels.length > 1 && (
            <div className="flex min-w-0 items-center gap-1.5 text-subtle" data-owner-variable-write-at={target.kind} data-owner-variable-level-kinds={levels.map((l) => l.kind).join(" ")}>
              <span className="w-[5.5em] shrink-0 whitespace-nowrap">{t("owner-variables.writeAt")}</span>
              <Segmented wrap value={target.kind} label={t("owner-variables.writeAt")} onChange={pickLevel}
                options={levels.map((l) => ({ value: l.kind, label: levelLabel(t, l), title: scopeText(t, l, sidebar) }))} />
            </div>
          )}
          {readsElsewhere && <p className="text-subtle" data-owner-variable-reads-here="">{t("owner-variables.readsHere", { here: levelLabel(t, here), value: shown })}</p>}
          {/* 各层取值: every level's own record (未设置 / 已清除 / value and expiry), each inherited or cleared on its own. */}
          {levels.length > 1 && (
            <div className="flex min-w-0 flex-col gap-0.5" aria-label={t("owner-variables.levels")} data-owner-variable-levels="">
              {levelRows.map(({ level: l, rec, until, expired, deciding }) => {
                const value = !rec ? t("owner-variables.status.unset") : rec.value === null ? t("owner-variables.status.cleared") : valueText(t, rec.value);
                const when = until === null ? null : expired ? t("owner-variables.expires.passed", { time: formatAt(until, now) }) : t("owner-variables.expires.at", { time: formatAt(until, now) });
                return (
                  <div key={l.kind} className="flex min-w-0 items-center gap-1.5" data-owner-variable-level-row={l.kind} data-owner-variable-level-value={!rec ? "unset" : rec.value === null ? "cleared" : String(rec.value)}>
                    <span className={`w-[5.5em] shrink-0 truncate whitespace-nowrap ${deciding ? "font-medium text-foreground" : "text-subtle"}`} title={scopeText(t, l, sidebar)}>{levelLabel(t, l)}</span>
                    <span className={`min-w-0 flex-1 truncate ${rec ? "text-foreground" : "text-subtle"}`}>{[value, when].filter(Boolean).join(" · ")}</span>
                    {/* The whole host has no level above: its record is removed (移除设定), never 恢复继承. */}
                    {rec && (
                      <ReasonButton className={LINK} reason={reason}
                        aria-label={l.kind === "global" ? t("owner-variables.action.removeGlobalNamed", { name: d.name }) : t("owner-variables.level.inheritNamed", { name: d.name, level: levelLabel(t, l) })}
                        onClick={() => inheritAt(l)}
                        data-owner-variable-level-inherit={l.kind}>{t(l.kind === "global" ? "owner-variables.action.removeGlobal" : "owner-variables.level.inherit")}</ReasonButton>
                    )}
                    {!(rec && rec.value === null) && (
                      <ReasonButton className={LINK} reason={reason} aria-label={t("owner-variables.action.clearNamed", { name: d.name })}
                        onClick={() => clearAt(l)} data-owner-variable-level-clear={l.kind}>{t("owner-variables.action.clear")}</ReasonButton>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {/* On the 改在 level (the agent's own value has its 恢复继承 by the tag). */}
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-0.5">
            {canClear && (
              <ReasonButton className={btn({ variant: "ghost", size: "sm" })} reason={reason} title={t("owner-variables.action.clearAtHint", { scope: targetName })} aria-label={t("owner-variables.action.clearNamed", { name: d.name })}
                onClick={() => clearAt(target)} data-owner-variable-clear="">{t("owner-variables.action.clear")}</ReasonButton>
            )}
            {atTarget && !(agentOnly && sameOwnerVariableScope(target, here)) && (
              <ReasonButton className={btn({ variant: "ghost", size: "sm" })} reason={reason}
                title={targetGlobal ? t("owner-variables.action.removeGlobalHint") : t("owner-variables.action.inheritAtHint", { scope: targetName, value: targetAbove ? shownValue(t, targetAbove) : "" })}
                aria-label={targetGlobal ? t("owner-variables.action.removeGlobalNamed", { name: d.name }) : t("owner-variables.action.inheritNamed", { name: d.name })}
                onClick={() => inheritAt(target)} data-owner-variable-inherit={target.kind}>{t(targetGlobal ? "owner-variables.action.removeGlobal" : "owner-variables.action.inherit")}</ReasonButton>
            )}
            <ReasonButton className={btn({ variant: "ghost", size: "sm" })} reason={reason} aria-label={t("owner-variables.action.editNamed", { name: d.name })} onClick={() => onEdit(target)} data-owner-variable-edit="">
              <Icon name="edit" size="xs" /> {t("owner-variables.action.edit")}
            </ReasonButton>
          </div>
        </div>
      )}
    </div>
  );
}
