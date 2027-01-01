// 项目 › 构筑 › 预演 (owner-approved design §3.3): who sends what to whom — or a recent event as it happened — computed
// against what is in use and against 关闭 / a draft / a saved version, side by side: the effect, the original gate,
// reasons, the rules that hit (they open in 规则), what stays to be confirmed, review, the chosen and excluded members of
// automatic addressing; then the effect of switching. Compute only: nothing is sent, started or reserved.
import { useEffect } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Button, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { Segmented, Select, TextInput } from "../../components/settings/Form";
import { Tag, type TagTone } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { withCode } from "../../lib/unknownCode";
import {
  ADDRESSES, AVAILABILITIES, WORK_MODE_CHANNEL_FAMILIES, type ChannelFamily, type Explanation, type Head, type Policy, type PreviewItem, type Saved,
} from "../../../../shared/workModes";
import { snapshotOf, useDraftStore } from "./drafts";
import { fenceOf, sameFence } from "./fence";
import { workModesErrorText } from "./errors";
import { ImpactLine } from "./Head";
import { ADDRESS_KEY, AVAILABILITY_KEY, channelText, effectText, FAMILY_KEY, gateText } from "./labels";
import { useMembers } from "./members";
import { savedPolicy, versionsOf, whenText } from "./model";
import { Party } from "./parts";
import {
  candidateOf, retirePreview, loadRecentEvents, runPreview, sampleOf, setPreviewForm, usePickedEvent, usePreviewForm, usePreviewResult, useRecentEvents, type Compare, type PreviewAsked,
} from "./previewing";
import { splitList } from "./edit";
import { useDetail } from "./store";

const EFFECT_TONE: Record<string, TagTone> = { unchanged: "ok", quiet: "neutral", recheck: "attention", hold: "attention", reject: "danger", seal: "danger" };

export function PreviewView({ hostId, projectId, head, saved, onOpenRule }: {
  hostId: string; projectId: string; head: Head; saved: readonly Saved[];
  /** Open a rule in 规则: the saved version it is in (null: the loadout's draft of `draftOf`). */
  onOpenRule(where: { version: number } | { draft: string }, ruleId: string): void;
}) {
  const { t, locale } = useI18n();
  const form = usePreviewForm(hostId, projectId);
  const result = usePreviewResult(hostId, projectId);
  const events = useRecentEvents(hostId, projectId);
  const picked = usePickedEvent(hostId, projectId);
  const members = useMembers(hostId, projectId);
  const drafts = useDraftStore((s) => s.drafts);
  const prefix = `${hostId}\n${projectId}\n`;
  const projectDrafts = Object.entries(drafts).filter(([k]) => k.startsWith(prefix)).map(([, d]) => d);
  const versions = versionsOf(head, saved);
  const set = (patch: Parameters<typeof setPreviewForm>[2]) => setPreviewForm(hostId, projectId, patch);
  useEffect(() => { if (!events) void loadRecentEvents(hostId, projectId); }, [events, hostId, projectId]);

  const draft = projectDrafts.find((d) => d.policy.id === form.draft) ?? projectDrafts[0] ?? null;
  // One choice for the select, the request and the check below: the version picked while it is still offered, else
  // the default (the first not in use) — never a version the select no longer shows.
  const version = (form.version !== null && versions.some((v) => v.version === form.version) ? form.version : null)
    ?? versions.find((v) => !v.inUse)?.version ?? versions[0]?.version ?? null;
  const effective = { ...form, version, draft: draft?.policy.id ?? null };
  const sample = sampleOf(effective, head.scope.host);
  const candidate = candidateOf(effective, draft?.policy ?? null);
  const compareLabel = (c: Compare) => (c === "disable" ? t("work-modes.preview.vsOff") : c === "draft" ? t("work-modes.preview.vsDraft") : t("work-modes.preview.vsVersion"));
  const rightLabel = form.compare === "disable" ? t("work-modes.preview.off")
    : form.compare === "draft" ? (draft ? t("work-modes.edit.draft", { name: draft.policy.name }) : "")
    : version !== null ? `${versions.find((v) => v.version === version)?.name ?? ""} · ${t("work-modes.head.version", { version })}` : "";
  // A result is for the head it was computed on (revision, roster, Director term) and for what the form shows: the
  // compared version, or the draft as it was sent. When any of them differs (someone wrote, the draft was edited, the
  // select now shows another version) it is retired — never shown against what is here now.
  const asked = result?.status === "ok" ? result.asked : null;
  const outdated = !!asked && (!sameFence(asked.fence, fenceOf(head))
    || (asked.compare === "version" && asked.version !== version)
    || (asked.compare === "draft" && (!draft || !asked.draft || draft.policy.id !== asked.draft.id || snapshotOf(draft.policy) !== snapshotOf(asked.draft))));
  useEffect(() => { if (outdated) retirePreview(hostId, projectId); }, [outdated, hostId, projectId]);
  const reason = !sample ? t("work-modes.preview.needSample") : !candidate ? t("work-modes.preview.needCandidate") : result?.status === "loading" ? t("work-modes.loading") : null;
  const ask = () => {
    if (!sample || !candidate) return;
    void runPreview(hostId, projectId, candidate, sample, {
      compare: form.compare, label: rightLabel,
      version: form.compare === "version" ? version : null,
      draft: form.compare === "draft" && draft ? structuredClone(draft.policy) : null,
    });
  };

  // An event's parties by their names (another host's keep @host; an unknown one its id).
  const nameOf = (ref: { host: string; session: string } | null) => (!ref ? "—" : `${members.find((m) => m.id === ref.session)?.name ?? ref.session}${ref.host === head.scope.host ? "" : `@${ref.host}`}`);
  const memberOptions = members.map((m) => ({ value: m.id, label: m.name, entity: { kind: "agent" as const, id: m.id, name: m.name } }));
  const channelOptions = (Object.entries(WORK_MODE_CHANNEL_FAMILIES) as [ChannelFamily, readonly string[]][])
    .flatMap(([family, cs]) => cs.map((c) => ({ value: c, label: channelText(t, c), group: t(FAMILY_KEY[family]) })));
  const recent = events?.status === "ok" ? events.rows : [];
  const eventRows = picked && !recent.some((r) => r.eventId === picked.eventId) ? [picked, ...recent] : recent;
  return (
    <div className="flex flex-col gap-4" data-work-mode-preview="">
      <p className="rounded-ctl bg-surface px-3 py-2 text-meta text-muted">{t("work-modes.preview.note")}</p>

      <section className="flex flex-col gap-2" data-work-mode-preview-form="">
        <div className="flex flex-wrap items-center gap-2 text-ui">
          <span className="text-muted">{t("work-modes.preview.event")}</span>
          <Select<string>
            size="sm"
            width="w-72"
            value={form.eventId ?? ""}
            label={t("work-modes.preview.event")}
            options={[
              { value: "", label: events?.status === "loading" ? t("work-modes.loading") : events?.status === "error" ? withCode(t, t("work-modes.preview.eventsFailed"), events.code) : t("work-modes.preview.eventNone") },
              ...eventRows.map((r) => ({ value: r.eventId, label: `${whenText(r.at, locale)} · ${nameOf(r.source)} → ${nameOf(r.target)} · ${channelText(t, r.channel)}` })),
            ]}
            onChange={(eventId) => set({ eventId: eventId || null })}
          />
        </div>
        {form.eventId === null && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-ui">
              <span className="text-muted">{t("work-modes.edit.source")}</span>
              <Select<string> size="sm" width="w-44" value={form.source ?? ""} label={t("work-modes.edit.source")} options={[{ value: "", label: t("work-modes.preview.pick") }, ...memberOptions]} onChange={(v) => set({ source: v || null })} />
              <span className="text-subtle">→</span>
              <Select<string> size="sm" width="w-44" value={form.target ?? ""} label={t("work-modes.edit.target")} options={[{ value: "", label: t("work-modes.preview.pick") }, ...memberOptions]} onChange={(v) => set({ target: v || null })} />
              <Select<string> size="sm" width="w-36" value={form.channel} label={t("work-modes.edit.channels")} options={channelOptions} onChange={(channel) => set({ channel })} />
              <Select<string> size="sm" width="w-32" value={form.address} label={t("work-modes.edit.addresses")} options={ADDRESSES.map((a) => ({ value: a, label: t(ADDRESS_KEY[a]) }))} onChange={(v) => set({ address: v as typeof form.address })} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-ui">
              <span className="text-muted">{t("work-modes.edit.categories")}</span>
              <TextInput value={form.category} onChange={(category) => set({ category })} label={t("work-modes.edit.categories")} width="w-32" />
              <span className="text-muted">{t("work-modes.preview.tags")}</span>
              <TextInput value={form.tags.join(", ")} onChange={(v) => set({ tags: splitList(v) })} label={t("work-modes.preview.tags")} placeholder={t("work-modes.edit.listHint")} width="w-40" />
              <span className="text-muted">{t("work-modes.preview.assume")}</span>
              <Select<string>
                size="sm"
                width="w-28"
                value={form.availability ?? ""}
                label={t("work-modes.preview.assume")}
                options={[{ value: "", label: t("work-modes.preview.asIs") }, ...AVAILABILITIES.map((a) => ({ value: a, label: t(AVAILABILITY_KEY[a]) }))]}
                onChange={(v) => set({ availability: (v || null) as typeof form.availability })}
              />
              <span className="text-muted">{t("work-modes.preview.queued")}</span>
              <TextInput
                value={form.queued === null ? "" : String(form.queued)}
                onChange={(v) => { const n = v.trim() === "" ? null : Number(v); if (n === null || (Number.isInteger(n) && n >= 0)) set({ queued: n }); }}
                label={t("work-modes.preview.queued")}
                placeholder={t("work-modes.preview.asIs")}
                width="w-20"
                mono
              />
            </div>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={form.compare}
            label={t("work-modes.preview.compare")}
            options={(["disable", "draft", "version"] as const).map((c) => ({ value: c, label: compareLabel(c) }))}
            onChange={(compare) => set({ compare })}
          />
          {form.compare === "version" && (
            <Select<string>
              size="sm"
              value={version === null ? "" : String(version)}
              label={t("work-modes.preview.vsVersion")}
              options={versions.map((v) => ({ value: String(v.version), label: `${v.name} · ${t("work-modes.head.version", { version: v.version })}${v.inUse ? ` · ${t("work-modes.switch.inUse")}` : ""}` }))}
              onChange={(v) => set({ version: Number(v) })}
            />
          )}
          {form.compare === "draft" && projectDrafts.length > 1 && (
            <Select<string> size="sm" value={draft?.policy.id ?? ""} label={t("work-modes.preview.vsDraft")} options={projectDrafts.map((d) => ({ value: d.policy.id, label: d.policy.name }))} onChange={(v) => set({ draft: v })} />
          )}
          {form.compare === "draft" && !projectDrafts.length && <span className="text-meta text-muted">{t("work-modes.preview.noDraft")}</span>}
          <span className="flex-1" />
          <ReasonButton className={btn({ size: "sm", variant: "primary" })} reason={reason} onClick={ask} data-work-mode-preview-run=""><Icon name="steps" size="xs" />{t("work-modes.preview.run")}</ReasonButton>
        </div>
      </section>

      {result?.status === "error" && <p className="text-ui text-warn-text" role="alert">{t("work-modes.preview.failed", { message: workModesErrorText(t, result.message, result.code) })}</p>}
      {result?.status === "loading" && <p className="text-ui text-subtle">{t("work-modes.loading")}</p>}
      {result?.status === "outdated" && <p className="text-ui text-subtle" data-work-mode-preview-outdated="">{t("work-modes.preview.outdated")}</p>}
      {result?.status === "ok" && !outdated && (
        <Results
          hostId={hostId}
          projectId={projectId}
          head={head}
          item={result.value.results[0]}
          asked={result.asked}
          onOpenRule={onOpenRule}
        />
      )}
      {result?.status === "ok" && !outdated && (
        <section className="flex flex-col gap-1.5" data-work-mode-preview-impact="">
          <h3 className="text-meta font-semibold text-muted">{result.asked.compare === "disable" ? t("work-modes.preview.impactOff") : t("work-modes.preview.impact", { name: result.asked.label })}</h3>
          <ImpactLine impact={result.value.impact} />
        </section>
      )}
    </div>
  );
}

/** A result as it was computed: its columns, words and rule links come from what was asked, not from the form now. */
function Results({ hostId, projectId, head, item, asked, onOpenRule }: {
  hostId: string; projectId: string; head: Head; item: PreviewItem | undefined; asked: PreviewAsked;
  onOpenRule(where: { version: number } | { draft: string }, ruleId: string): void;
}) {
  const { t } = useI18n();
  const { compare, version: rightVersion, draft: sentDraft, active } = asked;
  const current = useDetail(hostId, projectId, active);
  const other = useDetail(hostId, projectId, rightVersion);
  if (!item) return <p className="text-ui text-subtle">{t("work-modes.preview.noResult")}</p>;
  const currentPolicy = savedPolicy(current?.value?.command ?? null);
  const otherPolicy = sentDraft ?? savedPolicy(other?.value?.command ?? null);
  return (
    <section className="flex flex-col gap-2" data-work-mode-preview-result="">
      <div className="grid gap-3 md:grid-cols-2">
        <Column
          title={active === null ? t("work-modes.preview.nowOff") : t("work-modes.preview.now", { version: active })}
          exp={item.current}
          uncertain={item.uncertain}
          policy={currentPolicy}
          side="current"
          onHit={active === null ? undefined : (id) => onOpenRule({ version: active }, id)}
        />
        <Column
          title={asked.label}
          exp={item.candidate}
          uncertain={item.uncertain}
          policy={compare === "disable" ? null : otherPolicy}
          side="candidate"
          onHit={compare === "version" && rightVersion !== null ? (id) => onOpenRule({ version: rightVersion }, id) : compare === "draft" && sentDraft ? (id) => onOpenRule({ draft: sentDraft.id }, id) : undefined}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-meta">
        {item.requiresReview && <Tag tone="attention" data-work-mode-preview-review="">{t("work-modes.preview.review")}</Tag>}
        {item.chosen && <span className="inline-flex items-center gap-1">{t("work-modes.preview.chosen")} <Party selector={{ session: { host: item.chosen.host, id: item.chosen.session } }} hostId={hostId} scopeHost={head.scope.host} /></span>}
        {item.excluded.map((x) => (
          <span key={`${x.ref.host}/${x.ref.session}`} className="inline-flex items-center gap-1 text-muted">
            {t("work-modes.preview.excluded")} <Party selector={{ session: { host: x.ref.host, id: x.ref.session } }} hostId={hostId} scopeHost={head.scope.host} />
            <span className="font-mono text-caption">{x.reason}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

function Column({ title, exp, uncertain, policy, side, onHit }: {
  title: string; exp: Explanation | null; uncertain: readonly string[]; policy: Policy | null; side: "current" | "candidate"; onHit?(ruleId: string): void;
}) {
  const { t } = useI18n();
  const ruleName = (id: string) => policy?.rules.find((r) => r.id === id)?.name ?? id;
  // What still stops it comes first: the host cannot tell yet, the original answer refuses, needs review or waits; the
  // loadout's own effect is then said after it (never a green 「照常」 over a refusal).
  const gate = exp?.original.gate;
  const headline: { kind: string; tone: TagTone; text: string } | null = !exp ? null
    : uncertain.length > 0 ? { kind: "uncertain", tone: "attention", text: t("work-modes.preview.uncertain") }
    : gate === "denied" ? { kind: "denied", tone: "danger", text: t("work-modes.preview.stillDenied") }
    : gate === "pendingReview" ? { kind: "pendingReview", tone: "attention", text: t("work-modes.preview.stillReview") }
    : gate === "waiting" ? { kind: "waiting", tone: "attention", text: t("work-modes.preview.stillWaiting") }
    : gate === "unverified" ? { kind: "unverified", tone: "attention", text: t("work-modes.preview.uncertain") }
    : gate !== "eligible" && gate !== undefined ? { kind: "gate", tone: "attention", text: gateText(t, gate) }
    : null;
  return (
    <div className="flex flex-col gap-2 rounded-card bg-surface p-3" data-work-mode-preview-side={side}>
      <div className="text-meta font-semibold text-muted">{title}</div>
      {!exp ? <p className="text-ui text-subtle" data-work-mode-preview-effect="none">{t("work-modes.preview.noExplanation")}</p> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {headline ? <Tag tone={headline.tone} data-work-mode-preview-effect={headline.kind}>{headline.text}</Tag>
              : <Tag tone={EFFECT_TONE[exp.effect] ?? "neutral"} data-work-mode-preview-effect={exp.effect}>{effectText(t, exp.effect)}</Tag>}
            {headline && <span className="text-meta text-muted" data-work-mode-preview-loadout={exp.effect}>{exp.effect === "unchanged" ? t("work-modes.preview.loadoutKeeps") : t("work-modes.preview.loadoutDoes", { effect: effectText(t, exp.effect) })}</span>}
            <span className="text-meta text-muted">{t("work-modes.preview.gate", { gate: gateText(t, exp.original.gate) })}{exp.original.code ? <span className="ml-1 font-mono text-caption">{exp.original.code}</span> : null}</span>
          </div>
          {uncertain.length > 0 && <p className="text-meta text-warn-text">{t("work-modes.preview.uncertainWhy", { list: uncertain.join(", ") })}</p>}
          {exp.reasons.length > 0 && <p className="text-meta text-muted">{t("work-modes.preview.reasons")} <span className="font-mono text-caption">{exp.reasons.join(", ")}</span></p>}
          {exp.hits.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-ui">
              <span className="text-meta text-muted">{t("work-modes.preview.hits")}</span>
              {exp.hits.map((h, i) => onHit
                ? <Button key={`${h.rule}-${i}`} size="sm" variant="ghost" onClick={() => onHit(h.rule)} data-work-mode-preview-hit={h.rule}>{ruleName(h.rule)}</Button>
                : <span key={`${h.rule}-${i}`} data-work-mode-preview-hit={h.rule}>{ruleName(h.rule)}</span>)}
            </div>
          )}
          {!exp.hits.length && <p className="text-meta text-subtle">{t("work-modes.preview.noHits")}</p>}
          {exp.pools.length > 0 && <p className="text-meta text-muted">{t("work-modes.preview.pools", { list: exp.pools.map((p) => `${p.pool.id} r${p.pool.revision}`).join(", ") })}</p>}
          {exp.join && <p className="text-meta text-muted">{t("work-modes.preview.join", { value: exp.join })}</p>}
          {exp.escalation && <p className="text-meta text-muted">{t("work-modes.preview.escalation", { value: typeof exp.escalation.value === "string" ? exp.escalation.value : `${exp.escalation.value.plan.id} r${exp.escalation.value.plan.revision}` })}</p>}
        </>
      )}
    </div>
  );
}
