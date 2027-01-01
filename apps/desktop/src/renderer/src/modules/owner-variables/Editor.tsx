// 新建 / 修改 a {{owner}}变量, inline under the list it was opened from (the conversation's quick list, 项目 › 设置, Settings).
// New: key, name, purpose, type (是 / 否 or 单选 with its options), then the value. Existing: the name, purpose and 单选
// options can be edited (cutex keeps the key and type), and the value is set only when its part was changed; 删除变量
// removes it with every value (撤销 restores them; no confirmation, memory feedback-confirm-only-irreversible).
// Another device's change while the editor is open: a field the owner did not touch takes the new value; a field both
// changed (or the value at the chosen level) shows the latest and the owner picks — nothing is sent over it. Only the
// fields the owner changed are sent. When the definition saved but the value did not, the editor stays open and says so;
// saving again sends only the value. A value save offers 撤销 (version-checked, store writeWithUndo).
// Removing an option a saved value uses is refused (owner_variable_option_in_use): the editor lists those values with
// their exact level (an agent's earlier project included) and can clear each or return it to its inherited value.
// Save says why it cannot act on hover (ReasonButton). This file draws the form; its state and writes are useOwnerVariableEditor.
import { Button, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { EntitySelect } from "../../components/EntitySelect";
import { InfoTip, Segmented, TextArea, TextInput, Toggle } from "../../components/settings/Form";
import { agentName, projectName, scopeText, valueText, zoneName } from "./model";
import { recordAt, scopeId, stillUses, useOwnerVariableEditor, type OwnerVariableEditorProps } from "./useOwnerVariableEditor";

const FIELD = "w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent";

function Field({ label, hint, info, children }: { label: string; hint?: string; info?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex items-center gap-1 text-xs font-medium text-muted">{label}{info && <InfoTip>{info}</InfoTip>}</span>
      {children}
      {hint && <span className="text-caption text-subtle">{hint}</span>}
    </div>
  );
}

export function OwnerVariableEditor(props: OwnerVariableEditorProps) {
  const { view, definition, framed = true, onDone } = props;
  const {
    t, sidebar, connected, key, setKey, setBase, draft, setDraft, type, setType, value, setValue, scopeKind, setScopeKind, agent, setAgent, project, setProject,
    expiry, setExpiry, custom, setCustom, notify, setNotify, valueEdited, touched, dropped, busy, error, inUse, handled, setField, latest, defConflicts, kind, options,
    agents, projects, s0, valueConflict, takeLatest, keepMine, reason, save, remove, settle, scopeOptions, typeName, fieldLabel, remoteValueText,
  } = useOwnerVariableEditor(props);
  return (
    <div className={`flex min-w-0 flex-col gap-3 ${framed ? "overflow-hidden rounded-lg border border-border bg-surface p-3" : ""}`} data-owner-variable-editor={definition ? "edit" : "new"} data-owner-variable-editor-for={definition?.key}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <h4 className="min-w-0 text-ui font-semibold [overflow-wrap:anywhere]">{definition ? t("owner-variables.editor.edit", { name: definition.name }) : t("owner-variables.editor.new")}</h4>
        {definition && <span className="min-w-0 font-mono text-caption text-subtle [overflow-wrap:anywhere]">{definition.key}</span>}
      </div>
      {/* Frozen while saving (review 2026-12-18 r2 P2: typing on during a save was dropped when it closed). */}
      <fieldset disabled={busy} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0" data-owner-variable-fields="">
      {definition ? (
        <p className="text-caption text-subtle" data-owner-variable-fixed="">{t("owner-variables.editor.typeFixed", { type: typeName })}</p>
      ) : (
        <Field label={t("owner-variables.editor.key")} hint={t("owner-variables.editor.keyHint")}>
          <TextInput mono width="w-full" value={key} onChange={(v) => setKey(v.trim())} maxLength={48} label={t("owner-variables.editor.key")} placeholder="extra_checks" autoFocus />
        </Field>
      )}
      <Field label={t("owner-variables.editor.name")}>
        <TextInput width="w-full" value={draft.name} onChange={setField("name")} label={t("owner-variables.editor.name")} autoFocus={!!definition} />
      </Field>
      <Field label={t("owner-variables.editor.description")}>
        <TextArea width="w-full" rows={2} value={draft.description} onChange={setField("description")} label={t("owner-variables.editor.description")} placeholder={t("owner-variables.editor.descriptionPlaceholder")} />
      </Field>
      {!definition && (
        <Field label={t("owner-variables.editor.type")} hint={t("owner-variables.editor.fixed")}>
          <Segmented wrap value={type} label={t("owner-variables.editor.type")} options={[{ value: "boolean", label: t("owner-variables.editor.type.boolean") }, { value: "enum", label: t("owner-variables.editor.type.enum") }]}
            onChange={(v) => { setType(v); setValue(v === "boolean" ? true : null); }} />
        </Field>
      )}
      {kind === "enum" && (
        <Field label={t("owner-variables.editor.options")} hint={t("owner-variables.editor.optionsHint")}>
          <TextArea width="w-full" rows={3} value={draft.options} onChange={setField("options")} label={t("owner-variables.editor.options")} />
        </Field>
      )}
      {defConflicts.map((f) => (
        <div key={f} className="flex flex-col gap-1 rounded-md border border-warn/40 bg-warn/5 p-2 text-xs" data-owner-variable-conflict={f}>
          <span>{t("owner-variables.editor.remoteChanged", { field: fieldLabel(f) })}</span>
          <span className="whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{latest[f]}</span>
          <span className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={() => { setBase((b) => ({ ...b, [f]: latest[f] })); setDraft((d) => ({ ...d, [f]: latest[f] })); }} data-owner-variable-take="">{t("owner-variables.editor.useLatest")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setBase((b) => ({ ...b, [f]: latest[f] }))} data-owner-variable-keep="">{t("owner-variables.editor.keepMine")}</Button>
          </span>
        </div>
      ))}
      <div className="contents" data-owner-variable-editor-value={value === null ? "" : String(value)} data-owner-variable-editor-scope={scopeKind} data-owner-variable-editor-value-dirty={valueEdited ? "" : undefined}>
      <Field label={t("owner-variables.editor.value")} hint={definition && !touched ? t("owner-variables.editor.valueKept") : undefined}>
        {kind === "boolean" ? (
          <Segmented wrap value={value === null ? "" : value === false ? "false" : "true"} label={t("owner-variables.editor.value")} options={[{ value: "true", label: valueText(t, true) }, { value: "false", label: valueText(t, false) }]} onChange={(v: string) => setValue(v === "true")} />
        ) : options.length ? (
          <select className={FIELD} aria-label={t("owner-variables.editor.value")} value={typeof value === "string" ? value : ""} onChange={(e) => setValue(e.target.value || null)} data-owner-variable-value="">
            <option value="" disabled>{t("owner-variables.reason.value")}</option>
            {options.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        ) : <span className="text-caption text-subtle">{t("owner-variables.editor.optionsHint")}</span>}
      </Field>
      </div>
      <Field label={t("owner-variables.editor.scope")}>
        <Segmented wrap value={scopeKind} label={t("owner-variables.editor.scope")} options={scopeOptions} onChange={setScopeKind} />
        {scopeKind === "agent" && (
          <EntitySelect value={agent} options={agents} onChange={setAgent} label={t("owner-variables.editor.agentPick")} placeholder={agent ? agentName(sidebar, agent) : t("owner-variables.editor.agentPick")} width="w-full" testId="owner-variable-agent" />
        )}
        {scopeKind === "project" && (
          <EntitySelect value={project} options={projects} onChange={setProject} label={t("owner-variables.editor.projectPick")} placeholder={project ? projectName(sidebar, project) : t("owner-variables.editor.projectPick")} width="w-full" testId="owner-variable-project" />
        )}
        {dropped && <p className="text-caption text-subtle" data-owner-variable-retargeted="">{t("owner-variables.editor.retargeted")}</p>}
      </Field>
      <Field label={t("owner-variables.editor.expires")} hint={t("owner-variables.editor.zone", { zone: zoneName() })}>
        <Segmented wrap value={expiry} label={t("owner-variables.editor.expires")} onChange={setExpiry}
          options={[{ value: "never", label: t("owner-variables.editor.expires.never") }, { value: "today", label: t("owner-variables.editor.expires.today") }, { value: "custom", label: t("owner-variables.editor.expires.custom") }]} />
        {expiry === "custom" && <input type="datetime-local" className={FIELD} aria-label={t("owner-variables.editor.expires.custom")} value={custom} onChange={(e) => setCustom(e.target.value)} data-owner-variable-expiry="" />}
      </Field>
      <label className="flex min-w-0 items-center gap-2 text-xs">
        <Toggle size="sm" checked={notify} onChange={setNotify} label={t("owner-variables.editor.notify")} />
        <span className="min-w-0">{t("owner-variables.editor.notify")}</span>
        <InfoTip>{t("owner-variables.editor.notifyInfo")}</InfoTip>
      </label>
      </fieldset>
      {valueConflict && s0 && (
        <div className="flex flex-col gap-1 rounded-md border border-warn/40 bg-warn/5 p-2 text-xs" data-owner-variable-conflict="value">
          <span>{t("owner-variables.editor.remoteValue", { scope: scopeText(t, s0, sidebar), value: remoteValueText })}</span>
          <span className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={takeLatest} data-owner-variable-take="">{t("owner-variables.editor.useLatest")}</Button>
            <Button size="sm" variant="ghost" onClick={keepMine} data-owner-variable-keep="">{t("owner-variables.editor.keepMine")}</Button>
          </span>
        </div>
      )}
      {inUse && (
        <div className="flex flex-col gap-1 text-xs" role="alert" data-owner-variable-in-use="">
          <span className="text-danger">{t("owner-variables.optionInUse.title")}</span>
          {inUse.uses.map((u) => {
            const id = scopeId(u.scope);
            const done = handled.has(id);
            const moved = !done && !stillUses(u)(recordAt(view, definition?.key ?? "", u.scope), view);
            return (
              <div key={`${u.option}\n${id}`} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-owner-variable-use={u.scope.kind}>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t("owner-variables.optionUse", { option: u.option, scope: scopeText(t, u.scope, sidebar) })}</span>
                {done ? <span className="text-subtle">{t("owner-variables.optionInUse.done")}</span> : moved ? <span className="text-subtle" data-owner-variable-use-moved="">{t("owner-variables.optionInUse.moved")}</span> : <>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void settle(u, "clear")} data-owner-variable-use-clear="">{t("owner-variables.action.clear")}</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void settle(u, "inherit")} data-owner-variable-use-inherit="">{t(u.scope.kind === "global" ? "owner-variables.action.removeGlobal" : "owner-variables.action.inherit")}</Button>
                </>}
              </div>
            );
          })}
          {inUse.truncated && <span className="text-subtle">{t("owner-variables.optionInUse.truncated")}</span>}
          <span className="text-subtle">{t("owner-variables.optionInUse.next")}</span>
        </div>
      )}
      {error && <p className="text-xs text-danger [overflow-wrap:anywhere]" role="alert" data-owner-variable-error="">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {definition && (
          <ReasonButton className={`${btn({ variant: "ghost", size: "sm", danger: "hover" })} mr-auto`} reason={connected ? null : t("owner-variables.reason.offline")} disabled={busy}
            title={t("owner-variables.editor.deleteHint")} onClick={() => void remove()} data-owner-variable-delete="">
            {t("owner-variables.editor.delete")}
          </ReasonButton>
        )}
        <Button size="sm" variant="ghost" onClick={onDone} disabled={busy} data-owner-variable-cancel="">{t("owner-variables.editor.cancel")}</Button>
        <ReasonButton className={btn({ variant: "primary", size: "sm" })} reason={reason} disabled={busy} onClick={() => void save()} data-owner-variable-save="">
          {busy ? t("owner-variables.editor.saving") : t("owner-variables.editor.save")}
        </ReasonButton>
      </div>
    </div>
  );
}
