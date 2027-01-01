// What one row of the {{owner}}变量 list (VariableList) knows and does, apart from how it looks (owner 2026-12-18: the
// look may change; what the row writes and where must not): the levels of the view, the level a change goes to (by
// default where the value in effect comes from; a 改在 pick while the row is open), what that level reads, and the
// writes (set / 清除 / 恢复继承 / 移除设定) with their 撤销.
import { useEffect, useState } from "react";
import {
  contextLevels, isExpired, resolveOwnerVariable, sameOwnerVariableScope, type OwnerVariableContext, type OwnerVariableRecord, type OwnerVariableScope, type OwnerVariableValue, type OwnerVariablesView, type ResolvedOwnerVariable,
} from "@cutex-desktop/cutex-client/ownerVariables";
import { useI18n } from "../../i18n";
import { offerUndo } from "../../lib/undoToast";
import { showShelfToast } from "../../lib/shelves";
import { useHostData } from "../../lib/useHostScope";
import { ownerVariablesErrorText } from "./errors";
import { scopeText, valueText } from "./model";
import { writeWithUndo, type WriteBody } from "./store";

/** Set for this agent alone (an agent's view with levels above): listed first, and its tag stands out. */
export function agentOnlyValue(ctx: OwnerVariableContext, r: ResolvedOwnerVariable): boolean {
  const levels = contextLevels(ctx);
  return !!r.ownRecord && r.own && levels[0]!.kind === "agent" && levels.length > 1;
}

/**
 * Where a change from this row goes (owner 2026-12-17: 「在 agent A 关闭项目变量…居然是断掉了 A 变量的继承」): the level the
 * value in effect comes from — a project's value is changed in the project, the whole host's on the whole host; only a
 * value already set for this agent alone is changed there. With no value anywhere: the project (an agent in one), else
 * the view's widest level. Another level only when the owner picks it in 改在.
 */
export function defaultWriteLevel(ctx: OwnerVariableContext, r: Pick<ResolvedOwnerVariable, "record">): OwnerVariableScope {
  const levels = contextLevels(ctx);
  if (r.record) return levels.find((l) => sameOwnerVariableScope(l, r.record!.scope)) ?? levels[0]!;
  if (ctx.kind === "agent") return levels.find((l) => l.kind === "project") ?? levels[levels.length - 1]!;
  return levels[0]!;
}

/** The view a level reads from: the agent's own context, a project, or the whole host. */
export function levelContext(ctx: OwnerVariableContext, level: OwnerVariableScope): OwnerVariableContext {
  return level.kind === "agent" ? ctx : level.kind === "project" ? { kind: "project", projectId: level.projectId } : { kind: "global" };
}

/** A level's own record (null: none). */
export function recordAtLevel(view: OwnerVariablesView, key: string, level: OwnerVariableScope): OwnerVariableRecord | null {
  return view.values.find((v) => v.key === key && sameOwnerVariableScope(v.scope, level)) ?? null;
}

/** What a level reads now: its own value, else the one it inherits (null: none in effect there). */
export function valueAtLevel(view: OwnerVariablesView, ctx: OwnerVariableContext, r: ResolvedOwnerVariable, level: OwnerVariableScope | undefined, now: number): OwnerVariableValue | null {
  const at = level ? resolveOwnerVariable(view, r.definition, levelContext(ctx, level), now) : r;
  return at.status === "set" ? at.record!.value : null;
}

export function useOwnerVariableRow({ hostId, view, ctx, r, now, blocked, open }: {
  hostId: string; view: OwnerVariablesView; ctx: OwnerVariableContext; r: ResolvedOwnerVariable; now: number;
  /** Why nothing can be written now (offline), else null. */
  blocked: string | null;
  /** The row's details are shown (a 改在 pick holds only then). */
  open: boolean;
}) {
  const { t } = useI18n();
  const sidebar = useHostData(hostId)?.sidebar ?? null;
  const [busy, setBusy] = useState(false);
  const d = r.definition;
  const levels = contextLevels(ctx);
  const here = levels[0]!;
  // The owner's pick in 改在, else the level the value in effect comes from. A pick holds only while the value in effect
  // still comes from where it came from when picked: 恢复继承, a write or another device moving the source returns the row
  // to 按来源 (review P1: after 恢复继承 a second 关 still went to the agent alone).
  const sourceKey = r.record ? JSON.stringify(r.record.scope) : "";
  const [pick, setPick] = useState<{ index: number; source: string } | null>(null);
  // The pick holds only while the row is open, where 改在 shows it (review 2026-12-18 P1: a collapsed row showed 项目 while
  // its switch still wrote to the agent alone). What the row shows is always where its control writes.
  const picked = open && pick && pick.source === sourceKey && levels[pick.index] ? pick.index : null;
  // Dropped for good once the source moves (not revived when it moves back, e.g. 本智能体 → 恢复继承 → the project again)
  // or the row closes.
  useEffect(() => {
    if (pick && (pick.source !== sourceKey || !open)) setPick(null);
  }, [pick, sourceKey, open]);
  const target = picked !== null ? levels[picked]! : defaultWriteLevel(ctx, r);
  const pickLevel = (kind: OwnerVariableScope["kind"]) => setPick({ index: levels.findIndex((l) => l.kind === kind), source: sourceKey });
  const atTarget = recordAtLevel(view, d.key, target);
  // What the target level itself reads (its own value, else what it inherits): the control shows and switches that, so
  // 改在 项目 changes the project's value whatever this agent has of its own (review P2).
  const rt = resolveOwnerVariable(view, d, levelContext(ctx, target), now);
  const targetName = scopeText(t, target, sidebar);
  const own = r.ownRecord;
  const run = async (w: WriteBody, undoText: string) => {
    setBusy(true);
    const { result, undo } = await writeWithUndo(hostId, w);
    setBusy(false);
    if (!result.ok) return void showShelfToast(t("owner-variables.actionFailed", { message: ownerVariablesErrorText(t, result.message, result.code) }));
    if (undo) offerUndo(undoText, async () => {
      const back = await undo();
      if (!back.ok) throw new Error(ownerVariablesErrorText(t, back.message, back.code));
    });
  };
  // A new value keeps the target level's expiry while that one is still ahead.
  const set = (value: boolean | string) => void run({ key: d.key, scope: target, action: "set", value, expiresAt: atTarget?.value !== null && atTarget?.expiresAt && Date.parse(atTarget.expiresAt) > Date.now() ? atTarget.expiresAt : null },
    t("owner-variables.undo.setAt", { name: d.name, value: valueText(t, value), scope: targetName }));
  const agentOnly = agentOnlyValue(ctx, r);
  // Where the value in effect comes from: a tag on the row when it comes from another level or is set for this agent alone.
  const showTag = !!r.record && (agentOnly || !r.own);
  const expires = r.record?.expiresAt ? Date.parse(r.record.expiresAt) / 1000 : null;
  // What 恢复继承 would give: the next level's value as an agent here would read it without this level.
  const above = own ? resolveOwnerVariable({ ...view, values: view.values.filter((v) => !(v.key === d.key && sameOwnerVariableScope(v.scope, here))) }, d, ctx, now) : null;
  // A change at a wider level than the record in effect does not reach this view: a narrower level keeps its own value.
  const decidingAt = r.record ? levels.findIndex((l) => sameOwnerVariableScope(l, r.record!.scope)) : -1;
  const shadowed = decidingAt >= 0 && levels.findIndex((l) => sameOwnerVariableScope(l, target)) > decidingAt;
  // 清除 writes a clear marker at the target level: offered unless that level already is one or nothing applies anywhere.
  const canClear = !(atTarget && atTarget.value === null) && (rt.status !== "unset" || !!atTarget);
  const reason = blocked ?? (busy ? t("owner-variables.reason.busy") : null);
  const targetGlobal = target.kind === "global";
  // What the target level reads once its own record is removed (the whole host has none above).
  const targetAbove = atTarget && !targetGlobal ? resolveOwnerVariable({ ...view, values: view.values.filter((v) => !(v.key === d.key && sameOwnerVariableScope(v.scope, target))) }, d, levelContext(ctx, target), now) : null;
  // This agent's own read, said apart when the control shows another level.
  const readsElsewhere = levels.length > 1 && !sameOwnerVariableScope(target, here) && rt.record !== r.record;
  // Every level's own record (各层取值), each inherited or cleared on its own.
  const levelRows = levels.map((level) => {
    const rec = recordAtLevel(view, d.key, level);
    return { level, rec, until: rec?.expiresAt ? Date.parse(rec.expiresAt) / 1000 : null, expired: !!rec && isExpired(rec, now), deciding: !!r.record && sameOwnerVariableScope(r.record.scope, level) };
  });
  // 恢复继承 by the 本智能体 tag / the override note: this agent's own value removed.
  const inheritHere = () => void run({ key: d.key, scope: here, action: "inherit" }, t("owner-variables.undo.inheritAt", { name: d.name, scope: scopeText(t, here, sidebar) }));
  // One level's record removed: 恢复继承, or on the whole host (nothing above) 移除设定.
  const inheritAt = (level: OwnerVariableScope) => void run({ key: d.key, scope: level, action: "inherit" },
    level.kind === "global" ? t("owner-variables.undo.removeGlobal", { name: d.name }) : t("owner-variables.undo.inheritAt", { name: d.name, scope: scopeText(t, level, sidebar) }));
  const clearAt = (level: OwnerVariableScope) => void run({ key: d.key, scope: level, action: "clear" }, t("owner-variables.undo.clearAt", { name: d.name, scope: scopeText(t, level, sidebar) }));
  return {
    sidebar, busy, reason, levels, here, target, pickLevel, atTarget, rt, targetName, targetGlobal, targetAbove, own, agentOnly, showTag, expires, above, shadowed,
    canClear, readsElsewhere, levelRows, set, inheritHere, inheritAt, clearAt,
  };
}
