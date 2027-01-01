// 构筑's shared pieces: the phase tag, a count that may be unknown, a rule's party (agents with their own avatar and
// name, docs/ui/identity.md), and the read-only rule table and member states.
import { Fragment, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Tag } from "../../components/Tag";
import { Who, WhoHost } from "../../components/Parties";
import { useI18n } from "../../i18n";
import { Select } from "../../components/settings/Form";
import type { Head, Policy, PolicyNode, Rule, Saved, Selector, Subject } from "../../../../shared/workModes";
import { useDraftStore } from "./drafts";
import { actionsText, channelsText, conditionsText, DIRECTION_KEY, NODE_STATE_KEY, phaseText, RELATION_KEY, ROLE_KEY } from "./labels";
import { phaseTone, ruleOrder, versionsOf } from "./model";

export function PhaseTag({ phase }: { phase: string }) {
  const { t } = useI18n();
  return <Tag tone={phaseTone(phase)} data-work-mode-phase={phase}>{phaseText(t, phase)}</Tag>;
}

/** A count the host may not know: null shows 「—」 with why (never 0). */
export function Count({ value }: { value: number | null }) {
  const { t } = useI18n();
  if (value === null) return <span data-tip={t("work-modes.head.unknownCountTip")} data-unknown-count="">{t("work-modes.head.unknownCount")}</span>;
  return <span className="tabular-nums">{value}</span>;
}

/** One side of a rule: anyone, an agent (avatar + name; another host's session keeps its @host), a role, a relation or a versioned group (shown as given: never resolved or guessed here). */
export function Party({ selector, hostId, scopeHost }: { selector: Selector; hostId: string; /** The project's host as cutex names it (head.scope.host). */ scopeHost?: string }) {
  const { t } = useI18n();
  if (selector === "any") return <span className="text-muted">{t("work-modes.sel.any")}</span>;
  if ("session" in selector) return <span className="inline-flex items-center"><Who id={selector.session.id} name={null} hostId={hostId} size={16} />{scopeHost && selector.session.host !== scopeHost && <WhoHost host={selector.session.host} />}</span>;
  if ("role" in selector) return <span>{t(ROLE_KEY[selector.role])}</span>;
  if ("relation" in selector) return <span>{t(RELATION_KEY[selector.relation])}</span>;
  return <Tag tone="neutral" data-tip={t("work-modes.sel.unresolved")}>{t("work-modes.sel.group", { id: selector.group.id, revision: selector.group.revision })}</Tag>;
}

export function SubjectName({ subject, hostId }: { subject: Subject; hostId: string }) {
  const { t } = useI18n();
  return subject === "director" ? <span>{t("work-modes.sel.director")}</span> : <Who id={subject.session} name={null} hostId={hostId} size={16} />;
}

const COLUMNS = ["work-modes.rules.col.on", "work-modes.rules.col.name", "work-modes.rules.col.side", "work-modes.rules.col.who", "work-modes.rules.col.when", "work-modes.rules.col.then", "work-modes.rules.col.priority"] as const;

/** The rules of one version, in the host's order (display only). With `onSelect` a row opens `expanded` below it; `marked` rows need a fix. */
export function RulesTable({ policy, hostId, scopeHost, selected, onSelect, marked, expanded }: {
  policy: Policy; hostId: string; scopeHost?: string; selected?: string | null; onSelect?(id: string): void; marked?: ReadonlySet<string>; expanded?(rule: Rule): ReactNode;
}) {
  const { t } = useI18n();
  const rules = ruleOrder(policy.rules);
  if (!rules.length) return <p className="text-ui text-subtle" data-work-mode-rules="empty">{t("work-modes.rules.none")}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-ui" data-work-mode-rules="">
        <thead>
          <tr className="text-left text-caption text-subtle">
            {COLUMNS.map((c) => (
              <th key={c} className="border-b border-border px-2 py-1.5 font-semibold whitespace-nowrap">{t(c)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rules.map((r) => (
            <Fragment key={r.id}>
              <RuleRow rule={r} hostId={hostId} scopeHost={scopeHost} selected={selected === r.id} onSelect={onSelect} marked={marked?.has(r.id) ?? false} />
              {selected === r.id && expanded && (
                <tr data-work-mode-rule-editor-row={r.id}>
                  <td colSpan={COLUMNS.length} className="border-b border-border px-1 pb-3">{expanded(r)}</td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RuleRow({ rule: r, hostId, scopeHost, selected, onSelect, marked }: { rule: Rule; hostId: string; scopeHost?: string; selected: boolean; onSelect?(id: string): void; marked: boolean }) {
  const { t } = useI18n();
  const conditions = conditionsText(t, r.when);
  return (
    <tr
      data-work-mode-rule={r.id}
      aria-selected={selected || undefined}
      aria-expanded={onSelect ? selected : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect ? () => onSelect(r.id) : undefined}
      onKeyDown={onSelect ? (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(r.id); } } : undefined}
      data-marked={marked || undefined}
      className={`border-b border-border align-top ${selected ? "bg-selected" : ""} ${onSelect ? "cursor-pointer hover:bg-hover" : ""} ${r.enabled ? "" : "text-subtle"}`}
    >
      <td className="px-2 py-1.5 whitespace-nowrap">{r.enabled ? <Icon name="checked" size="xs" label={t("work-modes.rules.on")} /> : <span className="text-meta">{t("work-modes.rules.off")}</span>}</td>
      <td className="px-2 py-1.5 font-semibold [overflow-wrap:anywhere]">{r.name}{marked && <> <Tag tone="attention">{t("work-modes.edit.problemTag")}</Tag></>}</td>
      <td className="px-2 py-1.5 whitespace-nowrap text-muted">{t(DIRECTION_KEY[r.direction])}</td>
      <td className="px-2 py-1.5">
        <span className="inline-flex flex-wrap items-center gap-1">
          <Party selector={r.source} hostId={hostId} scopeHost={scopeHost} />
          <span className="text-subtle">→</span>
          <Party selector={r.target} hostId={hostId} scopeHost={scopeHost} />
        </span>
      </td>
      <td className="px-2 py-1.5">
        <div>{channelsText(t, r.when.channels)}</div>
        {conditions.length > 0 && <div className="text-meta text-muted">{conditions.join(" · ")}</div>}
      </td>
      <td className="px-2 py-1.5">{actionsText(t, r.then).join(" · ")}</td>
      <td className="px-2 py-1.5 font-mono text-meta whitespace-nowrap text-muted">{r.priority} · {r.order}</td>
    </tr>
  );
}

export function NodeStates({ nodes, hostId }: { nodes: readonly PolicyNode[]; hostId: string }) {
  const { t } = useI18n();
  if (!nodes.length) return <p className="text-ui text-subtle">{t("work-modes.rules.noNodes")}</p>;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-ui" data-work-mode-nodes="">
      {nodes.map((n) => (
        <li key={n.subject === "director" ? "director" : n.subject.session} className="inline-flex items-center gap-1.5">
          <SubjectName subject={n.subject} hostId={hostId} />
          <Tag tone={n.state === "focus" ? "attention" : "danger"}>{t(NODE_STATE_KEY[n.state])}</Tag>
        </li>
      ))}
    </ul>
  );
}

/** Which saved version is shown (规则, 图): the one in use first, then each loadout's newest; a loadout with a draft says so. */
export function VersionPick({ hostId, projectId, head, saved, revision, policyId, onPick }: {
  hostId: string; projectId: string; head: Head; saved: readonly Saved[]; revision: number; /** The shown version's loadout id (known once read). */ policyId?: string; onPick(version: number): void;
}) {
  const { t } = useI18n();
  const drafts = useDraftStore((s) => s.drafts);
  const isDraftOf = (v: { version: number }) => {
    const id = saved.find((s) => s.version === v.version)?.id ?? (v.version === revision ? policyId : undefined);
    return !!id && Object.keys(drafts).some((k) => k === `${hostId}\n${projectId}\n${id}`);
  };
  return (
    <>
      <span className="text-meta text-muted">{t("work-modes.rules.pick")}</span>
      <Select
        size="sm"
        value={String(revision)}
        label={t("work-modes.rules.pick")}
        options={versionsOf(head, saved).map((v) => ({
          value: String(v.version),
          label: `${v.name} · ${t("work-modes.head.version", { version: v.version })}${v.inUse ? ` · ${t("work-modes.switch.inUse")}` : ""}${isDraftOf(v) ? ` · ${t("work-modes.edit.hasDraft")}` : ""}`,
        }))}
        onChange={(v) => onPick(Number(v))}
      />
    </>
  );
}
