// One row of the conversation's {{owner}}变量 popover (direction A 「按来源分组」, owner 2026-12-18; docs/ui/popover-style.md).
// The group heading above says where the value comes from (this agent alone, its project, the whole host), so the row
// holds only the name, a second line when there is something to say (what this agent's own value hides with 恢复继承,
// the expiry), and the control: a small switch, or the value as text opening a menu of the options. ⋯ (shown on hover
// or focus) or the name opens one row at a time: the purpose and key, 改在, every level's own value with the one in use
// marked, and 清除 / 恢复继承 / 修改. What a row writes and where is useOwnerVariableRow's, as in Settings.
import { Icon } from "@cutex-desktop/ui-icons";
import { sameOwnerVariableScope, type OwnerVariableContext, type OwnerVariableScope, type OwnerVariablesView, type ResolvedOwnerVariable } from "@cutex-desktop/cutex-client/ownerVariables";
import { btn, REVEAL_ON_FOCUS } from "../../components/Button";
import { EntityIcon } from "../../components/EntityIcon";
import { ReasonButton } from "../../components/ReasonButton";
import { Segmented, Toggle } from "../../components/settings/Form";
import { CountBadge } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { openMenuFrom } from "../../lib/contextMenu";
import { formatAt } from "../../lib/time";
import { useHostData } from "../../lib/useHostScope";
import { agentName, projectName, scopeText, shownValue, switchOn, valueText } from "./model";
import { levelLabel, ROW_LINK } from "./rowParts";
import { useOwnerVariableRow } from "./useOwnerVariableRow";

/** A level's identity: the agent's avatar, the project's badge, the host's mark. */
export function LevelMark({ hostId, level }: { hostId: string; level: OwnerVariableScope }) {
  const sidebar = useHostData(hostId)?.sidebar;
  if (level.kind === "agent") return <EntityIcon entity={{ kind: "agent", id: level.sessionId, name: agentName(sidebar, level.sessionId) }} />;
  if (level.kind === "project") return <EntityIcon entity={{ kind: "project", id: level.projectId, hostId }} />;
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-chip bg-surface-2 text-muted" aria-hidden>
      <Icon name="computer" size="xs" />
    </span>
  );
}

/** A group's heading: where its values come from, with that level's identity and the number of values. */
export function SourceHeading({ hostId, level, count }: { hostId: string; level: OwnerVariableScope; count: number }) {
  const { t } = useI18n();
  const sidebar = useHostData(hostId)?.sidebar;
  const label = level.kind === "agent" ? t("owner-variables.group.agent", { name: agentName(sidebar, level.sessionId) })
    : level.kind === "project" ? t("owner-variables.group.project", { name: projectName(sidebar, level.projectId) })
    : t("owner-variables.group.global");
  return (
    <h3 className="flex min-w-0 items-center gap-1.5 px-2 pt-2 pb-1 text-caption font-medium text-subtle" data-owner-variables-group={level.kind}>
      <LevelMark hostId={hostId} level={level} />
      <span className="min-w-0 truncate">{label}</span>
      {/* Set for this agent alone: the accent count (a fact, not the attention colour). */}
      <CountBadge count={count} tone={level.kind === "agent" ? "accent" : "neutral"} />
    </h3>
  );
}

export function PopoverRow({ hostId, view, ctx, r, now, blocked, open, onOpen, onEdit }: { hostId: string; view: OwnerVariablesView; ctx: OwnerVariableContext; r: ResolvedOwnerVariable; now: number; blocked: string | null; open: boolean; onOpen(on: boolean): void; onEdit(scope: OwnerVariableScope): void }) {
  const { t } = useI18n();
  const {
    sidebar, busy, reason, levels, here, target, pickLevel, atTarget, rt, targetName, targetGlobal, targetAbove, agentOnly, expires, above, shadowed,
    canClear, readsElsewhere, levelRows, set, inheritHere, inheritAt, clearAt,
  } = useOwnerVariableRow({ hostId, view, ctx, r, now, blocked, open });
  const d = r.definition;
  const targetShown = shownValue(t, rt);
  const shown = shownValue(t, r);
  const source = !r.record ? null : agentOnly ? t("owner-variables.tag.agentOwn") : r.own ? t("owner-variables.own") : t("owner-variables.inherited", { source: scopeText(t, r.record.scope, sidebar) });
  const expiryText = expires === null ? null : r.status === "expired" ? t("owner-variables.expires.passed", { time: formatAt(expires, now) }) : t("owner-variables.expires.at", { time: formatAt(expires, now) });
  const tip = [d.name, d.key, d.description, source ?? shown, expiryText ?? (r.record ? t("owner-variables.expires.never") : null)].filter(Boolean).join("\n");
  // This agent's own value hides what it would read without it: said on the second line, with 恢复继承 beside it.
  const hides = agentOnly && above?.status === "set" ? t("owner-variables.overrides", { scope: scopeText(t, above.record!.scope, sidebar), value: shownValue(t, above) }) : null;
  const toInherit = agentOnly && !!above;
  const current = rt.status === "set" ? String(rt.record!.value) : "";
  const pickValue = (el: HTMLElement) => openMenuFrom(el, d.options.map((o) => ({ label: o, checked: o === current, onSelect: () => set(o) })), { owner: `owner-variable:${d.key}` });
  return (
    <div className="group/ov flex min-w-0 flex-col" data-owner-variable={d.key} data-owner-variable-target={target.kind} data-owner-variable-target-value={current} data-owner-variable-status={r.status} data-owner-variable-own={r.own ? "" : undefined}>
      <div className={`flex min-h-8 min-w-0 items-center gap-2 rounded-lg px-2 py-1 ${open ? "bg-hover/50" : "hover:bg-hover/50"}`}>
        <span className="flex min-w-0 flex-1 flex-col">
          {/* The name opens the row like ⋯; it carries where the value comes from (its group heading says it in words). */}
          <button type="button" aria-expanded={open} onClick={() => onOpen(!open)} data-owner-variable-source={r.record?.scope.kind}
            className="min-w-0 self-start truncate rounded-md text-left text-ui text-foreground">
            <span data-tip={tip} data-owner-variable-name="">{d.name}</span>
          </button>
          {(hides || expiryText || toInherit) && (
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-subtle">
              {hides && <span className="min-w-0 truncate">{hides}</span>}
              {hides && expiryText && <span aria-hidden>·</span>}
              {expiryText && <span className="min-w-0 truncate tabular-nums" data-owner-variable-expiry="">{expiryText}</span>}
              {toInherit && (
                <>
                  {(hides || expiryText) && <span aria-hidden>·</span>}
                  <ReasonButton className={ROW_LINK} reason={reason} title={t("owner-variables.action.inheritHint", { value: shownValue(t, above!) })} aria-label={t("owner-variables.action.inheritNamed", { name: d.name })}
                    onClick={inheritHere} data-owner-variable-to-inherit="">{t("owner-variables.action.toInherit")}</ReasonButton>
                </>
              )}
            </span>
          )}
        </span>
        {d.type === "boolean" ? (
          <span className="flex shrink-0 items-center gap-1.5" data-tip={blocked ?? t("owner-variables.toggleHint", { scope: targetName, value: valueText(t, !switchOn(rt)) })}>
            {rt.status !== "set" && <span className="text-xs text-subtle" data-owner-variable-value="">{targetShown}</span>}
            <Toggle size="sm" checked={switchOn(rt)} disabled={busy || !!blocked} label={t("owner-variables.toggle", { name: d.name, value: targetShown })} onChange={(v) => set(v)} />
          </span>
        ) : (
          // Not a native select (popover-style §4): the value as text, its options in a menu.
          <ReasonButton reason={reason} aria-haspopup="menu" aria-label={t("owner-variables.pickNamed", { name: d.name, scope: targetName })} title={t("owner-variables.pick", { scope: targetName })}
            onClick={(e) => pickValue(e.currentTarget)} data-owner-variable-value={current}
            className={`inline-flex max-w-[9em] shrink-0 items-center gap-0.5 rounded-md py-0.5 pr-1 pl-1.5 text-ui hover:bg-hover aria-disabled:opacity-50 ${rt.status === "set" ? "text-foreground" : "text-subtle"}`}>
            <span className="min-w-0 truncate">{targetShown}</span>
            <Icon name="expand" size="xs" className="shrink-0 text-subtle" />
          </ReasonButton>
        )}
        <button type="button" aria-expanded={open} aria-label={t("owner-variables.more", { name: d.name })} data-tip={t("owner-variables.moreHint")} onClick={() => onOpen(!open)} data-owner-variable-more=""
          className={`-mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-muted ${REVEAL_ON_FOCUS} ${open ? "bg-hover text-muted" : "opacity-0 group-hover/ov:opacity-100"}`}>
          <Icon name="more" size="xs" />
        </button>
      </div>
      {shadowed && r.record && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 px-2 pb-1 text-xs text-warn-text" data-owner-variable-shadowed="">
          <span className="min-w-0 [overflow-wrap:anywhere]">{t("owner-variables.shadowed", { scope: sameOwnerVariableScope(r.record.scope, here) ? levelLabel(t, here) : scopeText(t, r.record.scope, sidebar), value: shown })}</span>
          {sameOwnerVariableScope(r.record.scope, here) && (
            <ReasonButton className={ROW_LINK} reason={reason} onClick={inheritHere} data-owner-variable-shadow-inherit="">{t("owner-variables.action.toInherit")}</ReasonButton>
          )}
        </div>
      )}
      {open && (
        <div className="mt-1 mb-1.5 flex min-w-0 flex-col gap-1.5 rounded-lg bg-surface-2/50 px-2.5 py-2 text-xs" data-owner-variable-details="">
          <p className="text-muted [overflow-wrap:anywhere]">
            {d.description}
            <span className={`font-mono text-caption text-subtle ${d.description ? "ml-1.5" : ""}`}>{d.key}</span>
          </p>
          {/* 改在: which level a change from this row goes to (by default where the value in effect comes from). */}
          {levels.length > 1 && (
            <div className="flex min-w-0 items-center gap-2 text-subtle" data-owner-variable-write-at={target.kind} data-owner-variable-level-kinds={levels.map((l) => l.kind).join(" ")}>
              <span className="shrink-0 whitespace-nowrap">{t("owner-variables.writeAt")}</span>
              <Segmented wrap value={target.kind} label={t("owner-variables.writeAt")} onChange={pickLevel}
                options={levels.map((l) => ({ value: l.kind, label: levelLabel(t, l), title: scopeText(t, l, sidebar) }))} />
            </div>
          )}
          {readsElsewhere && <p className="text-subtle" data-owner-variable-reads-here="">{t("owner-variables.readsHere", { here: levelLabel(t, here), value: shown })}</p>}
          {/* 各层取值: every level's own record, the one in use marked; its 恢复继承 / 清除 on hover or focus. */}
          {levels.length > 1 && (
            <div className="flex min-w-0 flex-col" aria-label={t("owner-variables.levels")} data-owner-variable-levels="">
              {levelRows.map(({ level: l, rec, until, expired, deciding }) => {
                const value = !rec ? t("owner-variables.status.unset") : rec.value === null ? t("owner-variables.status.cleared") : valueText(t, rec.value);
                const when = until === null ? null : expired ? t("owner-variables.expires.passed", { time: formatAt(until, now) }) : t("owner-variables.expires.at", { time: formatAt(until, now) });
                return (
                  <div key={l.kind} className="group/lv flex min-h-7 min-w-0 items-center gap-2" data-owner-variable-level-row={l.kind} data-owner-variable-level-value={!rec ? "unset" : rec.value === null ? "cleared" : String(rec.value)}>
                    <LevelMark hostId={hostId} level={l} />
                    <span className="min-w-0 flex-1 truncate text-muted" data-tip={scopeText(t, l, sidebar)}>{levelLabel(t, l)}</span>
                    {deciding && <span className="shrink-0 rounded-chip bg-accent-soft px-1.5 text-caption leading-[18px] text-accent" data-owner-variable-in-use="">{t("owner-variables.inUse")}</span>}
                    <span className="flex shrink-0 items-center gap-1.5 opacity-0 group-hover/lv:opacity-100 has-[:focus-visible]:opacity-100">
                      {rec && (
                        <ReasonButton className={ROW_LINK} reason={reason}
                          aria-label={l.kind === "global" ? t("owner-variables.action.removeGlobalNamed", { name: d.name }) : t("owner-variables.level.inheritNamed", { name: d.name, level: levelLabel(t, l) })}
                          onClick={() => inheritAt(l)} data-owner-variable-level-inherit={l.kind}>{t(l.kind === "global" ? "owner-variables.action.removeGlobal" : "owner-variables.level.inherit")}</ReasonButton>
                      )}
                      {!(rec && rec.value === null) && (
                        <ReasonButton className={ROW_LINK} reason={reason} aria-label={t("owner-variables.action.clearNamed", { name: d.name })}
                          onClick={() => clearAt(l)} data-owner-variable-level-clear={l.kind}>{t("owner-variables.action.clear")}</ReasonButton>
                      )}
                    </span>
                    <span className={`max-w-[45%] shrink-0 truncate text-right ${rec ? "text-foreground" : "text-subtle"}`}>{[value, when].filter(Boolean).join(" · ")}</span>
                  </div>
                );
              })}
            </div>
          )}
          {/* On the 改在 level (this agent's own value has its 恢复继承 on the second line). */}
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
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
            <ReasonButton className={btn({ size: "sm" })} reason={reason} aria-label={t("owner-variables.action.editNamed", { name: d.name })} onClick={() => onEdit(target)} data-owner-variable-edit="">
              <Icon name="edit" size="xs" /> {t("owner-variables.action.edit")}
            </ReasonButton>
          </div>
        </div>
      )}
    </div>
  );
}
