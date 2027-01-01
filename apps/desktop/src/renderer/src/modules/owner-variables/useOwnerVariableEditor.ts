// The 新建 / 修改 editor's state and actions (Editor.tsx draws them): the draft against what it opened with, the level,
// value and expiry, what another device changed meanwhile, and 保存 / 删除变量 / settling an option in use. Kept apart
// from the look so the editor can be redrawn without touching what it writes (owner 2026-12-18).
import { useEffect, useMemo, useRef, useState } from "react";
import {
  isExpired, isOwnerVariableKey, readOptionInUse, resolveOwnerVariable, sameOwnerVariableScope, OWNER_VARIABLE_OPTION_IN_USE, validOwnerVariableText, OWNER_VARIABLE_DESCRIPTION_MAX, OWNER_VARIABLE_NAME_MAX, OWNER_VARIABLE_OPTION_MAX, OWNER_VARIABLE_OPTIONS_MAX, OWNER_VARIABLE_OPTIONS_MIN,
  type OwnerVariableContext, type OwnerVariableDefinition, type OwnerVariableOptionUse, type OwnerVariableRecord, type OwnerVariableScope, type OwnerVariableType, type OwnerVariableValue, type OwnerVariablesView,
} from "@cutex-desktop/cutex-client/ownerVariables";
import { useI18n } from "../../i18n";
import { offerUndo } from "../../lib/undoToast";
import { showShelfToast } from "../../lib/shelves";
import { useHostData } from "../../lib/useHostScope";
import { ownerVariablesErrorText } from "./errors";
import { expiryOf, localInputValue, scopeText, valueText, type ExpiryChoice } from "./model";
import { CHANGED_SINCE, defineOwnerVariable, deleteOwnerVariable, editOwnerVariable, isRecord, ownerVariablesEpoch, restoreOwnerVariable, useOwnerVariablesStore, writeWithUndo, type RecordGuard } from "./store";

export type ScopeKind = OwnerVariableScope["kind"];
type T = ReturnType<typeof useI18n>["t"];
export type DefField = "name" | "description" | "options";
export type DefDraft = Record<DefField, string>;
const DEF_FIELDS: readonly DefField[] = ["name", "description", "options"];
const draftOf = (d: OwnerVariableDefinition | undefined): DefDraft => ({ name: d?.name ?? "", description: d?.description ?? "", options: d?.options.join("\n") ?? "" });
const optionList = (text: string) => text.split("\n").map((o) => o.trim()).filter(Boolean);
export const recordAt = (view: OwnerVariablesView, key: string, scope: OwnerVariableScope): OwnerVariableRecord | null => view.values.find((r) => r.key === key && sameOwnerVariableScope(r.scope, scope)) ?? null;

export const scopeId = (s: OwnerVariableScope) => JSON.stringify(s);
/** An option's use as refused: the record that held it then (null: not in the store shown then). */
export type InUse = OwnerVariableOptionUse & { record: OwnerVariableRecord | null };
/** Still that use: the scope holds the option, and the same record as when it was listed when that one was known. */
export const stillUses = (u: InUse): RecordGuard => (r) => !!r && r.value === u.option && (!u.record || r.revision === u.record.revision);

/** Offer 撤销 for a write that has one; its failure names the reason (the record changed since: nothing was sent). */
function offer(t: T, text: string, undo: (() => Promise<{ ok: boolean; code?: string; message?: string }>) | undefined) {
  if (!undo) return;
  offerUndo(text, async () => {
    const r = await undo();
    if (!r.ok) throw new Error(ownerVariablesErrorText(t, (r as { message: string }).message, (r as { code: string }).code));
  });
}

export interface OwnerVariableEditorProps {
  hostId: string; view: OwnerVariablesView; ctx: OwnerVariableContext;
  /** In the list: a card of its own (default); in a dialog (EditorDialog) the dialog is the frame. */
  framed?: boolean;
  /** Existing: its definition can be edited and its value set; absent: a new variable. */
  definition?: OwnerVariableDefinition;
  /** The record in effect where the editor was opened from: the form starts at its level when `scope` is absent. */
  record?: OwnerVariableRecord | null;
  /** The level the form starts at (the row's 改在 level, review 2026-12-18 P3). */
  scope?: OwnerVariableScope;
  onDone(): void;
  /** Saving or not (the dialog ignores Esc while saving, like 取消). */
  onBusy?(busy: boolean): void;
}

/** The context a target level reads from (an agent's own value is bound to its project). */
function targetContext(s: OwnerVariableScope): OwnerVariableContext {
  return s.kind === "agent" ? { kind: "agent", sessionId: s.sessionId, projectId: s.projectId ?? null } : s.kind === "project" ? { kind: "project", projectId: s.projectId } : { kind: "global" };
}

/**
 * What the form shows for a target while the owner has not changed that part (review 2026-12-18 r3, the invariant):
 * the value that level reads now (its own, else the inherited one; null: none in effect) and its own record's expiry
 * (the exact time, not the minute the field shows; none: 长期). Read again from the target picked, every render.
 */
export interface TargetBasis {
  value: OwnerVariableValue | null;
  expiry: ExpiryChoice;
  /** The stored expiry, sent as it is when the expiry was not changed. */
  expiresAt: string | null;
  /** The target's own record (null: none). */
  own: OwnerVariableRecord | null;
  /**
   * What the shown parts rest on: `key` the own record and the record the value is read from (while the value is the
   * target's); `ownKey` the own record alone (the owner set the value). A different key later (another device, a reread
   * before a retry): the owner looks again before anything is sent.
   */
  key: string;
  ownKey: string;
}

/** The key the shown parts rest on: the own record alone once the owner set the value. */
export const basisKey = (b: TargetBasis, valueOwn: boolean) => (valueOwn ? b.ownKey : b.key);

export function targetBasis(view: OwnerVariablesView, definition: OwnerVariableDefinition, s: OwnerVariableScope, now: number): TargetBasis {
  const own = recordAt(view, definition.key, s);
  const r = resolveOwnerVariable(view, definition, targetContext(s), now);
  const value = r.status === "set" ? r.record!.value : null;
  const timed = !!own && own.expiresAt !== null && !isExpired(own, now);
  const from = r.record ? [scopeId(r.record.scope), r.record.revision, r.status, String(r.record.value)] : null;
  const ownKey = JSON.stringify([scopeId(s), own ? own.revision : null]);
  return { value, expiry: timed ? "custom" : "never", expiresAt: timed ? own!.expiresAt : null, own, key: JSON.stringify([ownKey, from]), ownKey };
}

export function useOwnerVariableEditor({ hostId, view, ctx, definition, record, scope: startScope, onDone, onBusy }: OwnerVariableEditorProps) {
  const { t } = useI18n();
  const host = useHostData(hostId);
  const sidebar = host?.sidebar ?? null;
  const connected = host?.daemon.kind === "connected";
  const now = Date.now();
  const start: OwnerVariableScope = startScope ?? record?.scope ?? (ctx.kind === "agent" ? (ctx.projectId ? { kind: "agent", sessionId: ctx.sessionId, projectId: ctx.projectId } : { kind: "agent", sessionId: ctx.sessionId }) : ctx.kind === "project" ? { kind: "project", projectId: ctx.projectId } : { kind: "global" });
  const [key, setKey] = useState("");
  // The definition as it was when opened (or last adopted / saved): what the owner changed is measured against it.
  const [base, setBase] = useState<DefDraft>(() => draftOf(definition));
  const [draft, setDraft] = useState<DefDraft>(() => draftOf(definition));
  const [type, setType] = useState<OwnerVariableType>("boolean");
  const [scopeKind, setScopeKindRaw] = useState<ScopeKind>(start.kind);
  const [agent, setAgentRaw] = useState(start.kind === "agent" ? start.sessionId : ctx.kind === "agent" ? ctx.sessionId : "");
  const [project, setProjectRaw] = useState(start.kind === "project" ? start.projectId : ctx.kind === "project" ? ctx.projectId : ctx.kind === "agent" ? ctx.projectId ?? "" : "");
  // Only what the owner changed at the target picked (null: not changed, read from the target). A new variable has no
  // target to read from: its value starts at 是 and is always written.
  const [valueEdit, setValueEdit] = useState<{ value: OwnerVariableValue | null } | null>(definition ? null : { value: true });
  const [expiryEdit, setExpiryEdit] = useState<{ choice: ExpiryChoice; custom: string } | null>(null);
  const [notify, setNotifyRaw] = useState(false);
  const [defaultCustom] = useState(() => localInputValue(now + 3600_000));
  // Changes dropped by picking another target (said under the scope; review r3: never carried over silently).
  const [dropped, setDropped] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyCallback = useRef(onBusy);
  busyCallback.current = onBusy;
  useEffect(() => { busyCallback.current?.(busy); }, [busy]);
  const [error, setError] = useState<string | null>(null);
  const [inUse, setInUse] = useState<{ uses: InUse[]; truncated: boolean } | null>(null);
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const setField = (f: DefField) => (v: string) => setDraft((d) => ({ ...d, [f]: v }));

  // Another device's change to a field the owner did not touch is taken in (draft and base move together).
  const latest = useMemo(() => draftOf(definition), [definition]);
  useEffect(() => {
    if (!definition) return;
    const take = DEF_FIELDS.filter((f) => latest[f] !== base[f] && draft[f] === base[f]);
    if (!take.length) return;
    setBase((b) => ({ ...b, ...Object.fromEntries(take.map((f) => [f, latest[f]])) }));
    setDraft((d) => ({ ...d, ...Object.fromEntries(take.map((f) => [f, latest[f]])) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new definition from the host moves the base
  }, [latest]);
  /** Fields both sides changed since the editor opened: the owner picks before anything is sent. */
  const defConflicts = definition ? DEF_FIELDS.filter((f) => latest[f] !== base[f]) : [];

  const kind: OwnerVariableType = definition?.type ?? type;
  const options = useMemo(() => optionList(draft.options), [draft.options]);
  const agents = useMemo(() => (sidebar?.active ?? []).map((s) => ({ value: s.cutexSessionId, label: s.displayName || s.cutexSessionId, entity: { kind: "agent" as const, id: s.cutexSessionId, name: s.displayName } })), [sidebar]);
  const projects = useMemo(() => (sidebar?.projects?.projects ?? []).map((p) => ({ value: p.project_id, label: p.presentation.display_name || p.project_id })), [sidebar]);

  const scopeFor = (kind: ScopeKind, agentId: string, projectId: string): OwnerVariableScope | null => {
    if (kind === "global") return { kind: "global" };
    if (kind === "project") return projectId ? { kind: "project", projectId } : null;
    if (!agentId) return null;
    // cutex binds an agent's own value to its current project (null: none).
    const pid = sidebar?.hostRows[agentId]?.projectId ?? null;
    return pid ? { kind: "agent", sessionId: agentId, projectId: pid } : { kind: "agent", sessionId: agentId };
  };
  const s0 = scopeFor(scopeKind, agent, project);
  const variableKey = definition?.key ?? key;
  const basis = definition && s0 ? targetBasis(view, definition, s0, now) : null;
  // What the form shows: the owner's change, else the target's own.
  const value = valueEdit ? valueEdit.value : basis?.value ?? null;
  const expiry = expiryEdit?.choice ?? basis?.expiry ?? "never";
  const custom = expiryEdit?.custom ?? (basis?.expiresAt ? localInputValue(Date.parse(basis.expiresAt)) : defaultCustom);
  const expiresAt = expiryEdit ? expiryOf(expiryEdit.choice, expiryEdit.custom, now) : basis ? basis.expiresAt : null;
  const touched = !!valueEdit || !!expiryEdit || notify;

  // A target is picked: what was changed at the previous one is dropped and the form reads the new one (existing
  // variables; a new one keeps its value — nothing is stored for it yet).
  const retarget = (kind: ScopeKind, agentId: string, projectId: string) => {
    const next = scopeFor(kind, agentId, projectId);
    if (definition && !(next && s0 && sameOwnerVariableScope(next, s0))) {
      if (valueEdit || expiryEdit || notify) setDropped(true);
      setValueEdit(null);
      setExpiryEdit(null);
      setNotifyRaw(false);
      setSeenKey(null);
    }
    setScopeKindRaw(kind);
    setAgentRaw(agentId);
    setProjectRaw(projectId);
  };
  const setScopeKind = (k: ScopeKind) => retarget(k, agent, project);
  const setAgent = (a: string) => retarget(scopeKind, a, project);
  const setProject = (p: string) => retarget(scopeKind, agent, p);
  const changed = () => setDropped(false);
  const setValue = (v: OwnerVariableValue | null) => { changed(); setValueEdit({ value: v }); };
  const setExpiry = (choice: ExpiryChoice) => { changed(); setExpiryEdit({ choice, custom }); };
  const setCustom = (c: string) => { changed(); setExpiryEdit({ choice: expiry, custom: c }); };
  const setNotify = (on: boolean) => { changed(); setNotifyRaw(on); };

  // What the shown parts rested on when the owner first changed one of them at this target. It moving since (another
  // device; a reread while saving) stops the save until the owner looks again (review r3 P2: never sent over it).
  const [seen, setSeenKey] = useState<TargetBasis | null>(null);
  useEffect(() => {
    if (touched && seen === null && basis) setSeenKey(basis);
    if (!touched && seen !== null) setSeenKey(null);
  }, [touched, seen, basis]);
  const valueConflict = !!definition && !!basis && touched && seen !== null && basisKey(seen, !!valueEdit) !== basisKey(basis, !!valueEdit);
  /** 用最新值: the owner's changes at this target dropped; the form reads the target as it is now. */
  const takeLatest = () => { setValueEdit(null); setExpiryEdit(null); setNotifyRaw(false); setSeenKey(null); };
  /** 保留我的: the owner's changes stay, on what the target holds now. */
  const keepMine = () => { if (basis) setSeenKey(basis); };

  /** The fields the owner changed (nothing: null). */
  const edit = (() => {
    if (!definition) return null;
    const e: { name?: string; description?: string; options?: string[] } = {};
    if (draft.name !== base.name) e.name = draft.name;
    if (draft.description !== base.description) e.description = draft.description;
    if (kind === "enum" && options.join("\n") !== optionList(base.options).join("\n")) e.options = options;
    return Object.keys(e).length ? e : null;
  })();
  // A value is written only when the owner changed a part of it at this target, and only when it differs from the
  // target's own record (same value, same exact expiry, no reminder: nothing to send).
  const own = basis?.own ?? null;
  const sameAsOwn = !!own && own.value === value && (own.expiresAt ?? null) === (expiresAt ?? null) && !notify;
  const writesValue = definition ? touched && !sameAsOwn : true;
  const remote = basis ? (basis.value === null ? null : { value: basis.value }) : null;

  const reason = (() => {
    if (!connected) return t("owner-variables.reason.offline");
    if (!definition) {
      if (!isOwnerVariableKey(key)) return t("owner-variables.reason.key");
      if (view.definitions.some((d) => d.key === key)) return t("owner-variables.reason.keyTaken", { key });
    }
    if (!validOwnerVariableText(draft.name, OWNER_VARIABLE_NAME_MAX)) return t("owner-variables.reason.name");
    if (!validOwnerVariableText(draft.description, OWNER_VARIABLE_DESCRIPTION_MAX)) return t("owner-variables.reason.description");
    if (kind === "enum" && (options.length < OWNER_VARIABLE_OPTIONS_MIN || options.length > OWNER_VARIABLE_OPTIONS_MAX || new Set(options).size !== options.length || !options.every((o) => validOwnerVariableText(o, OWNER_VARIABLE_OPTION_MAX)))) return t("owner-variables.reason.options");
    if (defConflicts.length || valueConflict) return t("owner-variables.reason.conflict");
    if (writesValue) {
      if (value === null || (kind === "enum" && !options.includes(value as string))) return t("owner-variables.reason.value");
      if (scopeKind === "agent" && !agent) return t("owner-variables.reason.agent");
      if (scopeKind === "project" && !project) return t("owner-variables.reason.project");
      if (expiresAt === undefined || (expiresAt !== null && Date.parse(expiresAt) <= Date.now())) return t("owner-variables.reason.expiry");
    }
    if (definition && !edit && !writesValue) return t("owner-variables.reason.unchanged");
    return null;
  })();

  const failed = (r: { code: string; message: string }) => t("owner-variables.actionFailed", { message: ownerVariablesErrorText(t, r.message, r.code) });

  const save = async () => {
    const s = s0;
    if (reason) return;
    // What the owner saw at the target (its own record and, for a value read from it, where it is read from): the value
    // step is sent only while that still holds — checked each time it is sent, also after a reread on a stale revision.
    const valueOwn = !!valueEdit;
    const expected = basis ? basisKey(basis, valueOwn) : null;
    const guard = (_r: OwnerVariableRecord | null, v: OwnerVariablesView) => !definition || !s || basisKey(targetBasis(v, definition, s, Date.now()), valueOwn) === expected;
    setBusy(true);
    setError(null);
    setInUse(null);
    if (!definition) {
      const d = await defineOwnerVariable(hostId, { key, name: draft.name, description: draft.description, type, ...(type === "enum" ? { options } : {}) });
      if (!d.ok) {
        setBusy(false);
        return setError(failed(d));
      }
    } else if (edit) {
      const e = await editOwnerVariable(hostId, definition.key, edit);
      if (!e.ok) {
        setBusy(false);
        const uses = e.code === OWNER_VARIABLE_OPTION_IN_USE ? readOptionInUse((e as { details?: unknown }).details) : null;
        if (uses?.uses.length) {
          const shown = useOwnerVariablesStore.getState().views[hostId]?.value ?? view;
          setHandled(new Set());
          return setInUse({ truncated: uses.truncated, uses: uses.uses.map((u) => {
            const r = recordAt(shown, definition.key, u.scope);
            return { ...u, record: r && r.value === u.option ? r : null };
          }) });
        }
        return setError(failed(e));
      }
      // Saved: what is sent next is measured from here (a retry of the value alone sends only the value).
      setBase(draft);
    }
    if (writesValue && s && value !== null && expiresAt !== undefined) {
      const { result: w, undo } = await writeWithUndo(hostId, { key: variableKey, scope: s, action: "set", value, expiresAt, notify }, definition ? guard : isRecord(null));
      if (!w.ok) {
        setBusy(false);
        const message = ownerVariablesErrorText(t, w.message, w.code);
        if (!definition) {
          // The variable exists now; its value can be set from its row.
          onDone();
          return showShelfToast(t("owner-variables.editor.definedOnly", { message }));
        }
        // What the target holds moved meanwhile: nothing was sent; the editor shows the latest and the owner picks.
        if (w.code === CHANGED_SINCE) return setError(edit ? t("owner-variables.editor.partial", { message: t("owner-variables.editor.valueMoved") }) : t("owner-variables.editor.valueMoved"));
        return setError(edit ? t("owner-variables.editor.partial", { message }) : t("owner-variables.actionFailed", { message }));
      }
      offer(t, t("owner-variables.undo.setAt", { name: definition?.name ?? draft.name, value: valueText(t, value), scope: scopeText(t, s, sidebar) }), undo);
    }
    setBusy(false);
    onDone();
  };

  /** Delete the variable with every value; the toast's 撤销 restores them (with the deletion's revision). */
  const remove = async () => {
    if (!definition) return;
    setBusy(true);
    setError(null);
    const r = await deleteOwnerVariable(hostId, definition.key);
    setBusy(false);
    if (!r.ok) return setError(failed(r));
    onDone();
    const deletedRevision = r.value.revision;
    const epoch = ownerVariablesEpoch(hostId);
    offerUndo(t("owner-variables.undo.delete", { name: definition.name }), async () => {
      const back = await restoreOwnerVariable(hostId, definition.key, deletedRevision, epoch);
      if (!back.ok) throw new Error(ownerVariablesErrorText(t, back.message, back.code));
    });
  };

  /** Clear an option's use at its exact level, or return that level to its inherited value. */
  const settle = async (u: InUse, action: "clear" | "inherit") => {
    if (!definition) return;
    setBusy(true);
    setError(null);
    // Only while that level still holds the option as listed (checked again after a stale revision's read).
    const { result, undo } = await writeWithUndo(hostId, { key: definition.key, scope: u.scope, action }, stillUses(u));
    setBusy(false);
    if (!result.ok) return result.code === CHANGED_SINCE ? undefined : setError(failed(result));
    setHandled((h) => new Set([...h, scopeId(u.scope)]));
    // The whole host has no level above: its record is removed (移除设定).
    offer(t, action === "clear" ? t("owner-variables.undo.clearAt", { name: definition.name, scope: scopeText(t, u.scope, sidebar) })
      : u.scope.kind === "global" ? t("owner-variables.undo.removeGlobal", { name: definition.name }) : t("owner-variables.undo.inheritAt", { name: definition.name, scope: scopeText(t, u.scope, sidebar) }), undo);
  };

  const scopeOptions: { value: ScopeKind; label: string }[] = [
    // 本智能体 while the agent picked below is this conversation's (one name with the list); another one picked, or
    // outside a conversation: 单个智能体, with the name below (review 2026-12-18 r2 P2).
    { value: "agent", label: t(ctx.kind === "agent" && agent === ctx.sessionId ? "owner-variables.level.agent" : "owner-variables.editor.scope.agent") },
    { value: "project", label: t("owner-variables.editor.scope.project") },
    { value: "global", label: t("owner-variables.editor.scope.global") },
  ];
  const typeName = t(kind === "boolean" ? "owner-variables.editor.type.boolean" : "owner-variables.editor.type.enum");
  const fieldLabel = (f: DefField) => t(f === "name" ? "owner-variables.editor.name" : f === "description" ? "owner-variables.editor.description" : "owner-variables.editor.options");
  // What the target reads now, as the conflict note says it.
  const remoteValueText = remote ? valueText(t, remote.value) : t("owner-variables.status.unset");

  return {
    t, sidebar, connected, key, setKey, setBase, draft, setDraft, type, setType, value, setValue, scopeKind, setScopeKind, agent, setAgent, project, setProject,
    expiry, setExpiry, custom, setCustom, notify, setNotify, valueEdited: !!valueEdit, touched, dropped, busy, error, inUse, handled, setField, latest, defConflicts, kind, options,
    agents, projects, s0, valueConflict, takeLatest, keepMine, reason, save, remove, settle, scopeOptions, typeName, fieldLabel, remoteValueText,
  };
}
