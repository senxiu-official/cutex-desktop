// 项目 › 构筑 › 规则 (design §3.2): one saved version's member states and rules in the host's order, edited in place
// (G2). An edit goes into the loadout's draft (shown here instead of the saved version, the page's draft line counts
// the changes); a row opens its editor below it. A version with content this desktop cannot read, a record from
// another host or a write not confirmed yet is shown read-only, saying why.
import { Icon } from "@cutex-desktop/ui-icons";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { offerUndo } from "../../lib/undoToast";
import type { Head, Policy, Rule, Saved } from "../../../../shared/workModes";
import { editDraft } from "./drafts";
import { blankRule, dropRule, putRule, ruleProblems } from "./edit";
import { useInvalid, type Editing } from "./editing";
import { workModesErrorText } from "./errors";
import { useMembers } from "./members";
import { NodeEditor } from "./NodeEditor";
import { NodeStates, RulesTable, VersionPick } from "./parts";
import { RuleEditor } from "./RuleEditor";

export function RulesView({ hostId, projectId, head, saved, editing, onPick, open, setOpen }: {
  hostId: string; projectId: string; head: Head; saved: readonly Saved[]; editing: Editing; onPick(version: number): void;
  /** The rule whose editor is open (the page's: 预演 opens one here). */
  open: string | null; setOpen(id: string | null): void;
}) {
  const { t } = useI18n();
  const members = useMembers(hostId, projectId);
  const { revision, detail, policy, blocked, draft } = editing;
  const invalid = useInvalid(hostId, projectId, policy);
  if (revision === null) return <p className="text-ui text-subtle">{t("work-modes.rules.none")}</p>;
  const value = detail?.value;
  const canEdit = blocked === null && !!policy && !!editing.saved;
  const edit = (fn: (p: Policy) => Policy) => editDraft(hostId, projectId, { base: revision, policy: editing.saved! }, fn);
  const addRule = () => {
    const rule = blankRule(policy!, t("work-modes.edit.newRule"));
    edit((p) => putRule(p, rule));
    setOpen(rule.id);
  };
  const removeRule = (rule: Rule) => {
    edit((p) => dropRule(p, rule.id));
    setOpen(null);
    offerUndo(t("work-modes.edit.removed", { name: rule.name }), () => edit((p) => putRule(p, rule)));
  };
  const marked = new Set<string>([...(policy?.rules.filter((r) => ruleProblems(r, policy).length).map((r) => r.id) ?? []), ...(invalid?.rules ?? [])]);
  return (
    <div className="flex flex-col gap-4" data-work-mode-rules-view={canEdit ? "edit" : "read"}>
      <div className="flex flex-wrap items-center gap-2">
        <VersionPick hostId={hostId} projectId={projectId} head={head} saved={saved} revision={revision} policyId={policy?.id} onPick={(v) => { setOpen(null); onPick(v); }} />
        {draft && <span className="text-meta text-accent" data-work-mode-showing-draft="">{t("work-modes.edit.showingDraft")}</span>}
        {blocked === "uncertain" && <span className="text-meta text-muted">{t("work-modes.edit.blockedUncertain")}</span>}
      </div>
      {detail?.status === "error" && <p className="text-ui text-warn-text">{t("work-modes.rules.loadFailed", { message: workModesErrorText(t, detail.message, detail.code) })}</p>}
      {!value && detail?.status !== "error" && <p className="text-ui text-subtle">{t("work-modes.loading")}</p>}
      {value && value.unread.length > 0 && (
        <p className="rounded-ctl bg-attention-soft px-3 py-2 text-ui" data-work-mode-unread="">{t("work-modes.rules.unread", { paths: value.unread.slice(0, 3).join(", ") + (value.unread.length > 3 ? "…" : "") })}</p>
      )}
      {invalid && (
        <div role="alert" className="flex flex-col gap-0.5 rounded-ctl bg-attention-soft px-3 py-2 text-ui" data-work-mode-invalid={invalid.code}>
          <span>{t("work-modes.edit.invalid", { message: workModesErrorText(t, invalid.message, invalid.code) })}</span>
          {invalid.rules.size > 0 && <span className="text-meta text-muted">{t("work-modes.edit.invalidRules", { count: invalid.rules.size })}</span>}
          {(invalid.fields.get("") ?? []).map((f) => <span key={f} className="font-mono text-caption text-muted">{f}</span>)}
        </div>
      )}
      {policy && (
        <>
          <section className="flex flex-col gap-2">
            <h3 className="text-meta font-semibold text-muted">{t("work-modes.rules.nodes")}</h3>
            {canEdit
              ? <NodeEditor policy={policy} members={members} hostId={hostId} scopeHost={head.scope.host} onChange={(next) => edit(() => next)} onOpenRule={setOpen} />
              : <NodeStates nodes={policy.nodes} hostId={hostId} />}
          </section>
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 text-meta text-muted">{t("work-modes.rules.order")}</p>
              {canEdit && <Button size="sm" onClick={addRule} data-work-mode-add-rule=""><Icon name="add" size="xs" />{t("work-modes.edit.addRule")}</Button>}
            </div>
            <RulesTable
              policy={policy}
              hostId={hostId}
              scopeHost={head.scope.host}
              selected={canEdit ? open : null}
              marked={marked}
              onSelect={canEdit ? (id) => setOpen(open === id ? null : id) : undefined}
              expanded={canEdit ? (rule) => (
                <RuleEditor
                  rule={rule}
                  members={members}
                  scopeHost={head.scope.host}
                  problems={ruleProblems(rule, policy)}
                  hostFields={invalid?.fields.get(rule.id) ?? []}
                  onChange={(next) => edit((p) => putRule(p, next))}
                  onRemove={() => removeRule(rule)}
                />
              ) : undefined}
            />
          </section>
        </>
      )}
      <p className="text-meta text-muted">{t("work-modes.rules.narrowOnly")}</p>
    </div>
  );
}
