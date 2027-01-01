// 构筑 › 规则's editor (owner-approved design §3.2), opened under the row it edits: 谁 (direction, source → target),
// 当 (channels by family, addresses, states, queue, categories, tags), 则 (five dimensions, each 继承 first) and, under
// 高级, priority and order. Every change goes into the draft at once. Groups, pools and escalation plans a rule already
// names are shown and kept as they are; they are never created or guessed here. The host checks the whole loadout
// when it is saved; what it names comes back beside the field.
import { useState, type ReactNode } from "react";
import { Button } from "../../components/Button";
import { Checkbox, Details, Segmented, Select, TextInput, Toggle } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import {
  ADDRESSES, AVAILABILITIES, DELIVERIES, DIRECTIONS, JOINS, RELATIONS, ROLES, WAKES, WORK_MODE_CHANNEL_FAMILIES,
  type ChannelFamily, type Conditions, type Rule, type Selector, type VersionRef,
} from "../../../../shared/workModes";
import { splitList, tidyWhen, type Problem } from "./edit";
import { ADDRESS_KEY, AVAILABILITY_KEY, CHANNEL_KEY, DELIVERY_KEY, DIRECTION_KEY, FAMILY_KEY, JOIN_KEY, RELATION_KEY, ROLE_KEY, WAKE_KEY } from "./labels";
import type { Member } from "./members";

const PROBLEM_KEY: Record<Problem, MessageKey> = {
  name: "work-modes.edit.problem.name", id: "work-modes.edit.problem.id", then: "work-modes.edit.problem.then",
  queue: "work-modes.edit.problem.queue", list: "work-modes.edit.problem.list",
};

export function RuleEditor({ rule, members, scopeHost, problems, hostFields, onChange, onRemove }: {
  rule: Rule; members: readonly Member[]; scopeHost: string; problems: readonly Problem[];
  /** Field paths the host named for this rule (raw). */
  hostFields: readonly string[];
  onChange(rule: Rule): void; onRemove(): void;
}) {
  const { t } = useI18n();
  const set = (patch: Partial<Rule>) => onChange({ ...rule, ...patch });
  const when = (patch: Partial<Conditions>) => set({ when: tidyWhen({ ...rule.when, ...patch }) });
  return (
    <div className="flex flex-col gap-4 rounded-card bg-surface p-3" data-work-mode-editor={rule.id}>
      {(problems.length > 0 || hostFields.length > 0) && (
        <ul className="flex flex-col gap-0.5 text-meta text-warn-text" data-work-mode-problems="">
          {problems.map((p) => <li key={p}>{t(PROBLEM_KEY[p])}</li>)}
          {hostFields.map((f) => <li key={`host:${f}`} className="font-mono">{t("work-modes.edit.hostField", { field: f || rule.id })}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <TextInput value={rule.name} onChange={(name) => set({ name })} label={t("work-modes.edit.name")} placeholder={t("work-modes.edit.name")} width="w-64" />
        <span className="inline-flex items-center gap-2 text-ui">
          <Toggle checked={rule.enabled} onChange={(enabled) => set({ enabled })} size="sm" label={t("work-modes.edit.enabled")} />
          {t("work-modes.edit.enabled")}
        </span>
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={onRemove} data-work-mode-remove-rule={rule.id}>{t("work-modes.edit.remove")}</Button>
      </div>

      <Part title={t("work-modes.edit.who")}>
        <Segmented
          value={rule.direction}
          label={t("work-modes.rules.col.side")}
          options={DIRECTIONS.map((d) => ({ value: d, label: t(DIRECTION_KEY[d]) }))}
          onChange={(direction) => set({ direction })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SelectorPicker value={rule.source} members={members} scopeHost={scopeHost} label={t("work-modes.edit.source")} onChange={(source) => set({ source })} />
          <span className="text-subtle">→</span>
          <SelectorPicker value={rule.target} members={members} scopeHost={scopeHost} label={t("work-modes.edit.target")} onChange={(target) => set({ target })} />
        </div>
      </Part>

      <Part title={t("work-modes.edit.when")}>
        <ChannelPicker value={rule.when.channels ?? []} onChange={(channels) => when({ channels })} />
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Checks label={t("work-modes.edit.addresses")} all={ADDRESSES} keys={ADDRESS_KEY} value={rule.when.addresses ?? []} onChange={(addresses) => when({ addresses })} />
          <Checks label={t("work-modes.edit.availability")} all={AVAILABILITIES} keys={AVAILABILITY_KEY} value={rule.when.availability ?? []} onChange={(availability) => when({ availability })} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-ui">
          <span className="text-muted">{t("work-modes.edit.queue")}</span>
          <NumberField value={rule.when.minQueue ?? null} label={t("work-modes.edit.queueMin")} min={0} onChange={(minQueue) => when({ minQueue })} />
          <span className="text-subtle">–</span>
          <NumberField value={rule.when.maxQueue ?? null} label={t("work-modes.edit.queueMax")} min={0} onChange={(maxQueue) => when({ maxQueue })} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <ListField label={t("work-modes.edit.categories")} value={rule.when.categories ?? []} onChange={(categories) => when({ categories })} />
          <ListField label={t("work-modes.edit.tagsAll")} value={rule.when.tagsAll ?? []} onChange={(tagsAll) => when({ tagsAll })} />
          <ListField label={t("work-modes.edit.tagsAny")} value={rule.when.tagsAny ?? []} onChange={(tagsAny) => when({ tagsAny })} />
          <ListField label={t("work-modes.edit.tagsNone")} value={rule.when.tagsNone ?? []} onChange={(tagsNone) => when({ tagsNone })} />
        </div>
      </Part>

      <Part title={t("work-modes.edit.then")}>
        <ThenEditor then={rule.then} onChange={(next) => set({ then: next })} />
      </Part>

      <Details label={t("work-modes.edit.advanced")}>
        <div className="flex flex-wrap items-center gap-3 text-ui">
          <span className="text-muted">{t("work-modes.edit.priority")}</span>
          <NumberField value={rule.priority} label={t("work-modes.edit.priority")} min={-2147483648} max={2147483647} onChange={(v) => set({ priority: v ?? 0 })} />
          <span className="text-muted">{t("work-modes.edit.order")}</span>
          <NumberField value={rule.order} label={t("work-modes.edit.order")} min={0} max={4294967295} onChange={(v) => set({ order: v ?? 0 })} />
          <span className="font-mono text-caption text-subtle">{t("work-modes.edit.id", { id: rule.id })}</span>
        </div>
        <p className="mt-1 text-meta text-muted">{t("work-modes.edit.advancedInfo")}</p>
      </Details>
    </div>
  );
}

/**
 * A rule's five effects (则): delivery, wake, join — 继承 first, then their values — and destination / escalation, where a
 * named pool or plan is kept and shown (never made here). `stacked`: one labelled row each (the graph's line inspector).
 */
export function ThenEditor({ then: value, onChange, stacked = false, disabled }: { then: Rule["then"]; onChange(next: Rule["then"]): void; stacked?: boolean; /** Why it cannot be changed (hover); undefined: it can. */ disabled?: string }) {
  const { t } = useI18n();
  const then = <K extends keyof Rule["then"]>(k: K, v: Rule["then"][K] | null) => {
    const next = { ...value };
    if (v === null) delete next[k]; else next[k] = v;
    onChange(next);
  };
  return (
    <div className={stacked ? "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5" : "flex flex-wrap gap-x-4 gap-y-2"} data-tip={disabled} data-work-mode-then="">
      <Dim stacked={stacked} disabled={disabled !== undefined} label={t("work-modes.edit.delivery")} value={value.delivery ?? null} all={DELIVERIES} keys={DELIVERY_KEY} onChange={(v) => then("delivery", v)} />
      <Dim stacked={stacked} disabled={disabled !== undefined} label={t("work-modes.edit.wake")} value={value.wake ?? null} all={WAKES} keys={WAKE_KEY} onChange={(v) => then("wake", v)} />
      <Dim stacked={stacked} disabled={disabled !== undefined} label={t("work-modes.edit.join")} value={value.join ?? null} all={JOINS} keys={JOIN_KEY} onChange={(v) => then("join", v)} />
      <Kept<"normal", { pool: VersionRef }>
        stacked={stacked}
        disabled={disabled !== undefined}
        label={t("work-modes.edit.destination")}
        value={value.destination ?? null}
        plain={["normal"] as const}
        plainKeys={{ normal: "work-modes.destination.normal" }}
        kept={(v) => (typeof v === "object" ? t("work-modes.destination.pool", { id: v.pool.id, revision: v.pool.revision }) : null)}
        onChange={(v) => then("destination", v)}
      />
      <Kept<"normal" | "never", { plan: VersionRef }>
        stacked={stacked}
        disabled={disabled !== undefined}
        label={t("work-modes.edit.escalation")}
        value={value.escalation ?? null}
        plain={["normal", "never"] as const}
        plainKeys={{ normal: "work-modes.escalation.normal", never: "work-modes.escalation.never" }}
        kept={(v) => (typeof v === "object" ? t("work-modes.escalation.plan", { id: v.plan.id, revision: v.plan.revision }) : null)}
        onChange={(v) => then("escalation", v)}
      />
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-meta font-semibold text-muted">{title}</h4>
      {children}
    </section>
  );
}

type Kind = "any" | "session" | "role" | "relation" | "group";
const kindOf = (s: Selector): Kind => (s === "any" ? "any" : "session" in s ? "session" : "role" in s ? "role" : "relation" in s ? "relation" : "group");
const SEL_KIND_KEY: Record<Kind, MessageKey> = {
  any: "work-modes.sel.any", session: "work-modes.edit.sel.session", role: "work-modes.edit.sel.role", relation: "work-modes.edit.sel.relation", group: "work-modes.edit.sel.group",
};

/** One side of a rule: anyone, a member (with avatar), a role or a relation; a group it already names is kept and shown. */
function SelectorPicker({ value, members, scopeHost, label, onChange }: { value: Selector; members: readonly Member[]; scopeHost: string; label: string; onChange(v: Selector): void }) {
  const { t } = useI18n();
  const kind = kindOf(value);
  const kinds: Kind[] = ["any", "session", "role", "relation", ...(kind === "group" ? (["group"] as const) : [])];
  const pick = (k: Kind) => {
    if (k === kind) return;
    if (k === "any") onChange("any");
    else if (k === "session" && members[0]) onChange({ session: { host: scopeHost, id: members[0].id } });
    else if (k === "role") onChange({ role: "member" });
    else if (k === "relation") onChange({ relation: "otherProject" });
  };
  const current = typeof value === "object" && "session" in value ? value.session : null;
  const memberOptions = [
    ...members.map((m) => ({ value: m.id, label: m.name, entity: { kind: "agent" as const, id: m.id, name: m.name } })),
    ...(current && !members.some((m) => m.id === current.id) ? [{ value: current.id, label: current.host === scopeHost ? current.id : `${current.id}@${current.host}`, entity: null }] : []),
  ];
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-work-mode-selector={label}>
      <Select
        size="sm"
        width="w-32"
        value={kind}
        label={label}
        options={kinds.map((k) => ({ value: k, label: t(SEL_KIND_KEY[k]), disabled: k === "session" && !members.length && kind !== "session" }))}
        onChange={pick}
      />
      {current && (
        <Select
          size="sm"
          width="w-44"
          value={current.id}
          label={t("work-modes.edit.sel.session")}
          options={memberOptions}
          onChange={(id) => onChange({ session: { host: current.id === id ? current.host : scopeHost, id } })}
        />
      )}
      {typeof value === "object" && "role" in value && (
        <Select size="sm" width="w-36" value={value.role} label={t("work-modes.edit.sel.role")} options={ROLES.map((r) => ({ value: r, label: t(ROLE_KEY[r]) }))} onChange={(role) => onChange({ role })} />
      )}
      {typeof value === "object" && "relation" in value && (
        <Select size="sm" width="w-36" value={value.relation} label={t("work-modes.edit.sel.relation")} options={RELATIONS.map((r) => ({ value: r, label: t(RELATION_KEY[r]) }))} onChange={(relation) => onChange({ relation })} />
      )}
      {typeof value === "object" && "group" in value && (
        <Tag tone="neutral" data-tip={t("work-modes.edit.keptInfo")}>{t("work-modes.sel.group", { id: value.group.id, revision: value.group.revision })}</Tag>
      )}
    </span>
  );
}

/** Channels by family: a family's box picks all of it; each channel toggles on its own. None picked = any channel. */
function ChannelPicker({ value, onChange }: { value: readonly string[]; onChange(v: string[]): void }) {
  const { t } = useI18n();
  const on = new Set(value);
  const toggle = (cs: readonly string[], to: boolean) => {
    const next = new Set(on);
    for (const c of cs) if (to) next.add(c); else next.delete(c);
    onChange([...next]);
  };
  return (
    <div className="flex flex-col gap-1.5" data-work-mode-channels="">
      <span className="text-meta text-muted">{value.length ? t("work-modes.edit.channels") : t("work-modes.edit.channelsAny")}</span>
      {(Object.entries(WORK_MODE_CHANNEL_FAMILIES) as [ChannelFamily, readonly string[]][]).map(([family, channels]) => {
        const all = channels.every((c) => on.has(c));
        return (
          <div key={family} className="flex flex-wrap items-center gap-1.5" data-work-mode-family={family}>
            <label className="inline-flex w-28 shrink-0 items-center gap-1.5 text-ui">
              <Checkbox checked={all} onChange={(v) => toggle(channels, v)} label={t("work-modes.family.all", { family: t(FAMILY_KEY[family]) })} />
              {t(FAMILY_KEY[family])}
            </label>
            {channels.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={on.has(c)}
                onClick={() => toggle([c], !on.has(c))}
                data-work-mode-channel={c}
                className={`rounded-full border px-2 py-0.5 text-meta ${on.has(c) ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:bg-hover"}`}
              >
                {t(CHANNEL_KEY[c as keyof typeof CHANNEL_KEY])}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Checks<V extends string>({ label, all, keys, value, onChange }: { label: string; all: readonly V[]; keys: Record<V, MessageKey>; value: readonly V[]; onChange(v: V[]): void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui" role="group" aria-label={label}>
      <span className="text-muted">{label}</span>
      {all.map((v) => (
        <label key={v} className="inline-flex items-center gap-1.5">
          <Checkbox checked={value.includes(v)} onChange={(to) => onChange(to ? [...value, v] : value.filter((x) => x !== v))} label={t(keys[v])} />
          {t(keys[v])}
        </label>
      ))}
    </div>
  );
}

/** One effect dimension: 继承 first, then its values. */
function Dim<V extends string>({ label, value, all, keys, onChange, stacked = false, disabled }: { label: string; value: V | null; all: readonly V[]; keys: Record<V, MessageKey>; onChange(v: V | null): void; stacked?: boolean; disabled?: boolean }) {
  const { t } = useI18n();
  return (
    <span className={stacked ? "contents text-ui" : "inline-flex items-center gap-1.5 text-ui"}>
      <span className={stacked ? "text-meta text-muted" : "text-muted"}>{label}</span>
      <Select<string>
        size="sm"
        width={stacked ? "w-full" : "w-32"}
        disabled={disabled}
        data-work-mode-then-dim={label}
        value={value ?? ""}
        label={label}
        options={[{ value: "", label: t("work-modes.rules.inherit") }, ...all.map((v) => ({ value: v, label: t(keys[v]) }))]}
        onChange={(v) => onChange(v === "" ? null : (v as V))}
      />
    </span>
  );
}

/** A dimension whose value may name a pool or plan: 继承 and the plain values can be picked; a named one is kept and shown. */
function Kept<P extends string, O extends object>({ label, value, plain, plainKeys, kept, onChange, stacked = false, disabled }: {
  label: string; value: P | O | null; plain: readonly P[]; plainKeys: Record<P, MessageKey>; kept(v: O): string | null; onChange(v: P | O | null): void; stacked?: boolean; disabled?: boolean;
}) {
  const { t } = useI18n();
  const named = value !== null && typeof value === "object" ? value : null;
  const [held] = useState(named);
  const options = [{ value: "", label: t("work-modes.rules.inherit") }, ...plain.map((v) => ({ value: v as string, label: t(plainKeys[v]) })), ...(held ? [{ value: "\u0000kept", label: kept(held) ?? "" }] : [])];
  return (
    <span className={stacked ? "contents text-ui" : "inline-flex items-center gap-1.5 text-ui"}>
      <span className={stacked ? "text-meta text-muted" : "text-muted"}>{label}</span>
      <Select<string>
        size="sm"
        width={stacked ? "w-full" : "w-40"}
        disabled={disabled}
        data-work-mode-then-dim={label}
        value={named ? "\u0000kept" : (value as string | null) ?? ""}
        label={label}
        options={options}
        onChange={(v) => onChange(v === "" ? null : v === "\u0000kept" ? held : (v as P))}
      />
    </span>
  );
}

/** A whole number typed in; empty = unset. Kept as typed until it leaves the field. */
function NumberField({ value, label, min, max, onChange }: { value: number | null; label: string; min?: number; max?: number; onChange(v: number | null): void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const n = text.trim() === "" ? null : Number(text);
    setText(null);
    if (n === null) return onChange(null);
    if (!Number.isInteger(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) return;
    onChange(n);
  };
  return <TextInput value={text ?? (value === null ? "" : String(value))} onChange={setText} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} label={label} placeholder="—" width="w-20" mono />;
}

/** Words as a list (comma or new line between them); applied when the field is left. */
function ListField({ label, value, onChange }: { label: string; value: readonly string[]; onChange(v: string[]): void }) {
  const { t } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    setText(null);
    onChange(splitList(text));
  };
  return (
    <span className="flex flex-col gap-1 text-ui">
      <span className="text-muted">{label}</span>
      <TextInput value={text ?? value.join(", ")} onChange={setText} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} label={label} placeholder={t("work-modes.edit.listHint")} width="w-full" />
    </span>
  );
}
