// 构筑 › 规则 › 成员 (design §3.1 inspector, in list form until the graph, G3): each member's state in the loadout and
// its 「收到时默认」 (delivery / wake / join, each 继承 first). The defaults are one rule per member under the desktop's
// id `node.<sessionId>.receive`; a rule under that id with another shape is the owner's own and is edited in the table.
// Listed: the members the loadout sets (a state or a default) and those added here; 添加成员 picks another.
import { Fragment, useState } from "react";
import { Select } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { FIELD_W } from "../../lib/fieldWidths";
import { DELIVERIES, JOINS, NODE_STATES, WAKES, type NodeState, type Policy, type Subject } from "../../../../shared/workModes";
import { nodeDefaultOf, setNodeDefault, setNodeState, type DefaultDim, type DefaultValue } from "./edit";
import { DELIVERY_KEY, JOIN_KEY, NODE_STATE_KEY, WAKE_KEY } from "./labels";
import type { Member } from "./members";
import { nodeOf, subjectKey } from "./model";
import { SubjectName } from "./parts";

const DIMS = [
  ["delivery", DELIVERIES, DELIVERY_KEY, "work-modes.edit.delivery"],
  ["wake", WAKES, WAKE_KEY, "work-modes.edit.wake"],
  ["join", JOINS, JOIN_KEY, "work-modes.edit.join"],
] as const;

export function NodeEditor({ policy, members, hostId, scopeHost, onChange, onOpenRule }: {
  policy: Policy; members: readonly Member[]; hostId: string; scopeHost: string; onChange(p: Policy): void; onOpenRule(id: string): void;
}) {
  const { t } = useI18n();
  const [added, setAdded] = useState<string[]>([]);
  const sets = (id: string) => !!nodeOf(policy, { session: id }) || nodeDefaultOf(policy, scopeHost, id).kind !== "none";
  // Members the loadout sets or that were added here, then subjects it names that are not members now (kept, editable).
  const shown = members.filter((m) => sets(m.id) || added.includes(m.id));
  const listed = new Set(shown.map((m) => subjectKey({ session: m.id })));
  const memberKeys = new Set(members.map((m) => subjectKey({ session: m.id })));
  const subjects: Subject[] = [
    ...shown.map((m): Subject => ({ session: m.id })),
    ...policy.nodes.map((n) => n.subject).filter((s) => !listed.has(subjectKey(s)) && !memberKeys.has(subjectKey(s))),
  ];
  const rest = members.filter((m) => !listed.has(subjectKey({ session: m.id })));
  const addPicker = rest.length > 0 && (
    <Select<string>
      size="sm"
      width="w-48"
      value=""
      label={t("work-modes.edit.addMember")}
      options={[{ value: "", label: t("work-modes.edit.addMember") }, ...rest.map((m) => ({ value: m.id, label: m.name, entity: { kind: "agent" as const, id: m.id, name: m.name } }))]}
      onChange={(id) => { if (id) setAdded((a) => [...a, id]); }}
    />
  );
  if (!members.length && !subjects.length) return <p className="text-ui text-subtle">{t("work-modes.edit.noMembers")}</p>;
  if (!subjects.length) return <div className="flex flex-wrap items-center gap-2"><span className="text-ui text-subtle">{t("work-modes.rules.noNodes")}</span>{addPicker}</div>;
  return (
    <div className="flex flex-col gap-2 overflow-x-auto">
      <table className="w-full border-collapse text-ui" data-work-mode-node-editor="">
        <thead>
          <tr className="text-left text-caption text-subtle">
            <th className="border-b border-border px-2 py-1.5 font-semibold">{t("work-modes.edit.member")}</th>
            <th className="border-b border-border px-2 py-1.5 font-semibold">{t("work-modes.edit.state")}</th>
            <th className="border-b border-border px-2 py-1.5 font-semibold">{t("work-modes.edit.receiveDefault")}</th>
          </tr>
        </thead>
        <tbody>
          {subjects.map((s) => {
            const state = nodeOf(policy, s)?.state ?? null;
            const sid = s === "director" ? null : s.session;
            return (
              <tr key={subjectKey(s)} className="border-b border-border align-middle" data-work-mode-node={subjectKey(s)}>
                <td className="px-2 py-1.5"><SubjectName subject={s} hostId={hostId} /></td>
                <td className="px-2 py-1.5">
                  <Select<string>
                    size="sm"
                    width="w-36"
                    value={state ?? ""}
                    label={t("work-modes.edit.state")}
                    options={[{ value: "", label: t("work-modes.node.normal") }, ...NODE_STATES.map((n) => ({ value: n, label: t(NODE_STATE_KEY[n]) }))]}
                    onChange={(v) => onChange(setNodeState(policy, s, v === "" ? null : (v as NodeState)))}
                  />
                </td>
                <td className="px-2 py-1.5">
                  {sid === null ? <span className="text-meta text-subtle">{t("work-modes.edit.directorDefault")}</span>
                    : <ReceiveDefaults policy={policy} scopeHost={scopeHost} sessionId={sid} name={memberName(members, sid)} onChange={onChange} onOpenRule={onOpenRule} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {addPicker && <div>{addPicker}</div>}
      <p className="text-meta text-muted">{t("work-modes.edit.nodeInfo")}</p>
    </div>
  );
}

const memberName = (members: readonly Member[], id: string) => members.find((m) => m.id === id)?.name ?? id;

/**
 * A member's 「收到时默认」: delivery / wake / join, each 继承 first (its convention rule, edit.ts). A rule under that id
 * with another shape is the owner's own: a link to it in the table instead. `stacked`: one labelled row per dimension
 * (the graph's inspector); else the three in a row (the member table).
 */
export function ReceiveDefaults({ policy, scopeHost, sessionId, name, onChange, onOpenRule, stacked = false, disabled }: {
  policy: Policy; scopeHost: string; sessionId: string; name: string; onChange(p: Policy): void; onOpenRule(id: string): void; stacked?: boolean;
  /** Why it cannot be changed here (shown on hover); undefined: it can. */
  disabled?: string;
}) {
  const { t } = useI18n();
  const def = nodeDefaultOf(policy, scopeHost, sessionId);
  if (def.kind === "custom") {
    return (
      <button type="button" className="text-left text-meta text-accent hover:underline" onClick={() => onOpenRule(def.rule.id)} data-work-mode-custom-default="">
        {t("work-modes.edit.customDefault", { name: def.rule.name })}
      </button>
    );
  }
  return (
    <span className={stacked ? "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5" : "inline-flex flex-wrap items-center gap-1.5"} data-tip={disabled}>
      {DIMS.map(([dim, all, keys, label]) => {
        const value = def.kind === "ok" ? (def.rule.then[dim] ?? null) : null;
        const select = (
          <Select<string>
            key={dim}
            size="sm"
            // Wide enough for 「Delivery · Inherit」 in English; the row wraps when it runs out of room.
            width={stacked ? "w-full" : FIELD_W.short}
            data-work-mode-node-default={dim}
            value={value ?? ""}
            label={t(label)}
            disabled={disabled !== undefined}
            options={[{ value: "", label: stacked ? t("work-modes.rules.inherit") : `${t(label)} · ${t("work-modes.rules.inherit")}` }, ...all.map((v) => ({ value: v, label: t((keys as Record<string, Parameters<typeof t>[0]>)[v]!) }))]}
            onChange={(v) => {
              const next = setNodeDefault(policy, scopeHost, sessionId, dim as DefaultDim, v === "" ? null : (v as DefaultValue), t("work-modes.edit.defaultName", { name }));
              if (next) onChange(next);
            }}
          />
        );
        return stacked ? <Fragment key={dim}><span className="text-meta text-muted">{t(label)}</span>{select}</Fragment> : select;
      })}
    </span>
  );
}
