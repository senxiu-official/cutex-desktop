// 构筑 › 图's side panel (design §3.1): a member (its state, 收到时默认, the rules naming it, 连线, 预演), a line (the host's
// answer per channel, the rules it hit, and the five effects of the rule made for this pair — or 新建 one), and an
// aggregate node (其他项目 / 远端主机: why its line follows the member's state only, and the rules naming it). Every change
// goes into the draft; a version that cannot be edited here says why.
import { Icon } from "@cutex-desktop/ui-icons";
import { Button, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { Segmented } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { NODE_STATES, type Head, type NodeState, type Policy, type Rule } from "../../../../shared/workModes";
import { ruleProblems } from "./edit";
import { memberRules, memberState, pairRules, refusedByLoadout, relationRules, type Aggregate, type Line, type NodeSymbol } from "./graph";
import type { MemberLook } from "./graphLook";
import { MemberFace, SymbolIcon, SymbolMark } from "./graphParts";
import { lineWords, perChannelWords, ruleNames, STATE_HINT, statusWord, SYMBOL_KEY } from "./graphWords";
import { NODE_STATE_KEY } from "./labels";
import { ReceiveDefaults } from "./NodeEditor";
import { ThenEditor } from "./RuleEditor";

const INSPECTOR_AVATAR = 32;

function Heading({ children }: { children: string }) {
  return <h3 className="text-meta font-semibold text-muted">{children}</h3>;
}

function RuleLink({ rule, onOpen, attr }: { rule: Rule; onOpen(id: string): void; attr: Record<string, string> }) {
  const { t } = useI18n();
  return (
    <button type="button" className="rounded-ctl border border-border px-2.5 py-1.5 text-left hover:bg-hover" onClick={() => onOpen(rule.id)} {...attr}>
      <div className="truncate text-ui font-medium">{rule.name}</div>
      {!rule.enabled && <div className="text-caption text-muted">{t("work-modes.rules.off")}</div>}
    </button>
  );
}

export function MemberInspector({ head, id, name, look, policy, symbols, pending, more, readOnly, onState, onChange, onOpenRule, onTry, onConnect }: {
  head: Head; id: string; name: string; look: MemberLook | undefined; policy: Policy | null; symbols: readonly NodeSymbol[]; pending: number | null; more: boolean;
  /** Why nothing can be changed here (undefined: it can). */
  readOnly: string | undefined;
  onState(state: NodeState | null): void; onChange(p: Policy): void; onOpenRule(id: string): void; onTry(): void; onConnect(): void;
}) {
  const { t } = useI18n();
  const { state, seat } = memberState(policy, id, !!look?.director);
  const own = seat ? null : state;
  const rules = policy ? memberRules(policy, head.scope.host, id) : [];
  const status = statusWord(t, look);
  return (
    <div className="flex flex-col gap-4" data-work-mode-inspector={id}>
      <div className="flex items-center gap-3">
        <span className="relative"><MemberFace id={id} name={name} look={look} size={INSPECTOR_AVATAR} />{symbols[0] && <SymbolMark symbol={symbols[0]} />}</span>
        <div className="min-w-0">
          <div className="truncate text-ui font-semibold">{name}</div>
          <div className="flex flex-wrap items-center gap-1 text-meta text-muted">
            {symbols.map((s) => <SymbolIcon key={s} symbol={s} />)}
            <span>{[status, ...symbols.map((s) => s === "pending" ? t("work-modes.graph.sym.pendingCount", { count: `${pending ?? 0}${more ? "+" : ""}` }) : t(SYMBOL_KEY[s]))].filter(Boolean).join(" · ") || t("work-modes.node.normal")}</span>
          </div>
        </div>
      </div>
      <section className="flex flex-col gap-1.5">
        <Heading>{t("work-modes.graph.thisMember")}</Heading>
        <div data-tip={readOnly}>
          <Segmented<string>
            value={own ?? ""}
            label={t("work-modes.edit.state")}
            disabled={readOnly !== undefined}
            wrap
            options={[{ value: "", label: t("work-modes.node.normal") }, ...NODE_STATES.map((n) => ({ value: n, label: t(NODE_STATE_KEY[n]) }))]}
            onChange={(v) => onState(v === "" ? null : (v as NodeState))}
          />
        </div>
        <p className="text-meta text-muted" data-work-mode-state-hint="">{t(STATE_HINT[own ?? "normal"])}</p>
        {seat && state && <p className="text-meta text-muted">{t("work-modes.graph.seatState", { state: t(NODE_STATE_KEY[state]) })}</p>}
      </section>
      {policy && (
        <section className="flex flex-col gap-1.5">
          <Heading>{t("work-modes.edit.receiveDefault")}</Heading>
          <ReceiveDefaults policy={policy} scopeHost={head.scope.host} sessionId={id} name={name} onChange={onChange} onOpenRule={onOpenRule} stacked disabled={readOnly} />
        </section>
      )}
      <section className="flex flex-col gap-1.5">
        <Heading>{t("work-modes.graph.exceptions", { count: rules.length })}</Heading>
        {rules.length === 0 ? <p className="text-meta text-subtle">{t("work-modes.graph.noExceptions")}</p> : rules.map((r) => <RuleLink key={r.id} rule={r} onOpen={onOpenRule} attr={{ "data-work-mode-exception": r.id }} />)}
      </section>
      {readOnly && <p className="text-meta text-muted" data-work-mode-inspector-read="">{readOnly}</p>}
      <div className="flex flex-wrap gap-2">
        <ReasonButton className={btn({ size: "sm" })} reason={readOnly ?? null} onClick={onConnect} data-work-mode-connect="">
          <Icon name="linked" size="xs" />{t("work-modes.graph.connect")}
        </ReasonButton>
        <Button size="sm" onClick={onTry} data-work-mode-try="">{t("work-modes.graph.try")}</Button>
      </div>
    </div>
  );
}

/**
 * A selected line: from → to (as drawn), each channel's answer, the rules the host says decided it, and the rule made for
 * exactly this pair with its five effects (the first of them when there are several), or 新建 one.
 */
export function LineInspector({ head, from, to, line, filter, policy, director, readOnly, onRule, onCreate, onOpenRule, onBack }: {
  head: Head; from: { id: string; name: string }; to: { id: string; name: string }; line: Line | undefined; filter: string; policy: Policy | null; director: string | null;
  readOnly: string | undefined;
  onRule(rule: Rule): void; onCreate(): void; onOpenRule(id: string): void; onBack(): void;
}) {
  const { t } = useI18n();
  const pair = policy ? pairRules(policy, head.scope.host, from.id, to.id) : [];
  const rule = pair[0];
  // No rule decided it: when the loadout refused it, a member's own 双向孤立 did (review r49 P3-3); 仅外部孤立 leaves
  // lines inside the project alone (g3c P3-a), so it is never named here.
  const isolated = line && refusedByLoadout(line.worst)
    ? [from, to].map((m) => ({ ...m, state: memberState(policy, m.id, m.id === director).state })).find((m) => m.state === "isolation")
    : undefined;
  return (
    <div className="flex flex-col gap-4" data-work-mode-line-inspector={`${from.id}>${to.id}`}>
      <div className="flex flex-col gap-1">
        <button type="button" className="inline-flex w-fit items-center gap-1 text-meta text-accent hover:underline" onClick={onBack} data-work-mode-line-back="">
          <Icon name="back" size="xs" />{t("work-modes.graph.lineBack", { name: from.name })}
        </button>
        <div className="text-ui font-semibold">{t("work-modes.graph.lineTitle", { from: from.name, to: to.name })}</div>
        <div className="text-meta text-muted" data-work-mode-line-words="">{line ? lineWords(t, line, filter) : t("work-modes.graph.computing")}</div>
      </div>
      {line && line.total > 1 && (
        <section className="flex flex-col gap-0.5" data-work-mode-line-channels="">
          <Heading>{t("work-modes.graph.perChannel")}</Heading>
          {perChannelWords(t, line).map((w) => <span key={w} className="text-meta">{w}</span>)}
        </section>
      )}
      <section className="flex flex-col gap-1.5">
        <Heading>{t("work-modes.graph.hitRules", { count: line?.rules.length ?? 0 })}</Heading>
        {!line || line.rules.length === 0 ? <p className="text-meta text-subtle" data-work-mode-no-hits="">{isolated ? t("work-modes.graph.noHitsState", { name: isolated.name, state: t(NODE_STATE_KEY[isolated.state!]) }) : t("work-modes.graph.noHits")}</p>
          : line.rules.map((id) => {
            const r = policy?.rules.find((x) => x.id === id);
            return r ? <RuleLink key={id} rule={r} onOpen={onOpenRule} attr={{ "data-work-mode-hit": id }} /> : <span key={id} className="font-mono text-meta text-muted" data-work-mode-hit={id}>{ruleNames(t, policy, [id])}</span>;
          })}
      </section>
      <section className="flex flex-col gap-1.5">
        <Heading>{t("work-modes.graph.pairRule")}</Heading>
        {rule ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 truncate text-ui font-medium" data-work-mode-pair-rule={rule.id}>{rule.name}</span>
              {!rule.enabled && <span className="text-caption text-muted">{t("work-modes.rules.off")}</span>}
              <button type="button" className="text-meta text-accent hover:underline" onClick={() => onOpenRule(rule.id)}>{t("work-modes.graph.openRule")}</button>
            </div>
            <ThenEditor key={rule.id} then={rule.then} stacked disabled={readOnly} onChange={(then) => onRule({ ...rule, then })} />
            {policy && ruleProblems(rule, policy).includes("then") && <p className="text-meta text-warn-text" role="status">{t("work-modes.edit.problem.then")}</p>}
            {pair.length > 1 && <p className="text-meta text-muted">{t("work-modes.graph.morePair", { count: pair.length - 1 })}</p>}
          </>
        ) : (
          <>
            <p className="text-meta text-subtle">{t("work-modes.graph.noPair")}</p>
            <ReasonButton className={`${btn({ size: "sm" })} w-fit`} reason={readOnly ?? null} onClick={onCreate} data-work-mode-pair-create="">
              <Icon name="add" size="xs" />{t("work-modes.graph.pairCreate")}
            </ReasonButton>
          </>
        )}
      </section>
      {readOnly && <p className="text-meta text-muted" data-work-mode-inspector-read="">{readOnly}</p>}
    </div>
  );
}

const AGGREGATE_KEY = { otherProject: "work-modes.graph.agg.otherProject", remote: "work-modes.graph.agg.remote" } as const;
const AGGREGATE_RELATION = { otherProject: "otherProject", remote: "remote" } as const;

/** 其他项目 / 远端主机: nothing can be asked of the host for them; the line follows the member's own state, and the rules naming them are listed. */
export function AggregateInspector({ which, member, refused, policy, onOpenRule, onBack }: {
  which: Aggregate; member: { name: string } | null; refused: boolean; policy: Policy | null; onOpenRule(id: string): void; onBack(): void;
}) {
  const { t } = useI18n();
  const rules = policy ? relationRules(policy, AGGREGATE_RELATION[which]) : [];
  return (
    <div className="flex flex-col gap-4" data-work-mode-aggregate-inspector={which}>
      <div className="flex flex-col gap-1">
        {member && (
          <button type="button" className="inline-flex w-fit items-center gap-1 text-meta text-accent hover:underline" onClick={onBack}>
            <Icon name="back" size="xs" />{t("work-modes.graph.lineBack", { name: member.name })}
          </button>
        )}
        <div className="text-ui font-semibold">{t(AGGREGATE_KEY[which])}</div>
        <p className="text-meta text-muted">{t("work-modes.graph.agg.why")}</p>
        {member && <p className="text-meta" data-work-mode-aggregate-line="">{refused ? t("work-modes.graph.agg.refused", { name: member.name }) : t("work-modes.graph.agg.open", { name: member.name })}</p>}
      </div>
      <section className="flex flex-col gap-1.5">
        <Heading>{t("work-modes.graph.agg.rules", { count: rules.length })}</Heading>
        {rules.length === 0 ? <p className="text-meta text-subtle">{t("work-modes.graph.agg.noRules")}</p> : rules.map((r) => <RuleLink key={r.id} rule={r} onOpen={onOpenRule} attr={{ "data-work-mode-aggregate-rule": r.id }} />)}
      </section>
    </div>
  );
}
