// 权限 (owner 2026-11-25: authority is configurable per assistant). The four levels, the four operations, and the
// optional 完整主人权限. Levels and operations this host can't carry out yet (./readiness) can't be chosen (one already
// set stays shown and can be cleared); the full grant needs a native confirmation dialog (plan phase 4), so here it can
// only be revoked, never granted. Two lines say what is set (assistant, host, level, operations) and what takes effect:
// r299 hosts say it for the saved grants (`capabilityDetails`, with the reason when the assistant itself can't act);
// for a draft or an older host only what the host can carry out at most. One PATCH at the revision shown.
import { useEffect, useState } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { ArmedButton } from "../../components/ArmedButton";
import { btnFace, btnShape } from "../../components/Button";
import { Tag } from "../../components/Tag";
import { Check } from "lucide-react";
import { Button, Section, SettingRow } from "../../components/settings/Form";
import { PA_OPERATIONS, PA_TIERS, type PaGrants, type PaOperation, type PaTier, type PaView } from "../../../../shared/personalAssistants";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { refreshAssistant, updateAssistant } from "../../lib/personalAssistantStore";
import { paErrorText } from "./paHooks";
import { grantSupport, liveGrants } from "./readiness";

const tierKey = (tier: PaTier) => `personal-assistants.grants.tier.${tier}` as MessageKey;
/** r299 reasons the assistant itself can't act (worded); others are shown as the host wrote them. */
const BINDING_REASONS = new Set(["assistant_disabled", "provisioning_in_progress", "session_missing", "session_inactive", "assistant_runtime_unsupported", "project_scope_empty"]);
const opKey = (op: PaOperation) => `personal-assistants.grants.op.${op}` as MessageKey;

/**
 * The levels / operations as one compact run of pills (owner 2026-11-28: no wide empty label column, no paragraph per
 * option): what each means is its tooltip and the row's ⓘ; one this host can't carry out yet is greyed (one already
 * set stays choosable so it can be cleared), and the row's one-line hint names those.
 */
function Pills<T extends string>({ items, on, label, onToggle, disabled, kind }: { items: readonly { value: T; label: string; tip: string; off: boolean }[]; on(v: T): boolean; label: string; onToggle(v: T): void; disabled: boolean; kind: "radio" | "checkbox" }) {
  return (
    <div role={kind === "radio" ? "radiogroup" : "group"} aria-label={label} className="flex flex-wrap justify-end gap-1 group-data-[narrow]/card:justify-start" data-pa-pills={kind}>
      {items.map((o) => {
        const checked = on(o.value);
        const blocked = disabled || (o.off && !checked);
        return (
          <button key={o.value} type="button" role={kind} aria-checked={checked} disabled={blocked} data-tip={o.tip} data-pa-pill={o.value} data-pa-pill-off={o.off || undefined}
            onClick={() => onToggle(o.value)}
            className={`press inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs whitespace-nowrap ${checked ? "border-accent bg-accent/10 text-foreground" : "border-border text-muted hover:bg-surface-2"} ${o.off ? "opacity-50" : ""} disabled:cursor-default`}>
            {kind === "checkbox" && checked && <Check size={11} aria-hidden />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function GrantsCard({ hostId, hostLabel, view, readOnly }: { hostId: string; hostLabel: string; view: PaView; readOnly: boolean }) {
  const { t, locale } = useI18n();
  const a = view.assistant;
  const [tier, setTier] = useState<PaTier>(a.grants.tier);
  const [ops, setOps] = useState<PaOperation[]>(a.grants.operations);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [base, setBase] = useState(a.revision);
  useEffect(() => {
    if (a.revision === base) return;
    setBase(a.revision);
    setTier(a.grants.tier);
    setOps(a.grants.operations);
  }, [a, base]);
  const details = view.capabilityDetails ?? null;
  const support = grantSupport(view.capabilities, details);
  const sortedOps = PA_OPERATIONS.filter((op) => ops.includes(op));
  const changed = tier !== a.grants.tier || sortedOps.join() !== PA_OPERATIONS.filter((op) => a.grants.operations.includes(op)).join();
  const write = async (grants: PaGrants) => {
    setBusy(true);
    setNote(null);
    try {
      await updateAssistant(hostId, a, { kind: "grants", grants });
      setNote({ tone: "ok", text: t("personal-assistants.form.saved") });
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) {
        await refreshAssistant(hostId, a.id).catch(() => {});
        setNote({ tone: "warn", text: t("personal-assistants.form.stale") });
      } else setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  // The full grant is kept as it is (only 撤销 changes it); level and operations keep theirs when it is revoked.
  const save = () => void write({ tier, operations: sortedOps, fullOwner: a.grants.fullOwner });
  const opsText = (list: readonly PaOperation[]) => (list.length ? list.map((op) => t(opKey(op))).join(locale.startsWith("zh") ? "、" : ", ") : t("personal-assistants.grants.effectNoOps"));
  const setOpsShown = tier === "operational" ? sortedOps : [];
  const live = liveGrants(tier, sortedOps, support, details, !changed);
  const same = live.tier === tier && live.operations.join() === setOpsShown.join();
  const configured = t("personal-assistants.grants.configured", { name: a.config.name, host: hostLabel, tier: t(tierKey(tier)), ops: opsText(setOpsShown) });
  const why = live.reason ? (BINDING_REASONS.has(live.reason) ? t(`personal-assistants.grants.reason.${live.reason}` as MessageKey) : live.reason) : null;
  const liveText = live.source === "effective"
    ? same ? t("personal-assistants.grants.effectiveSame") : `${t("personal-assistants.grants.effectiveNow", { tier: t(tierKey(live.tier)), ops: opsText(live.operations) })}${why ? ` · ${why}` : ""}`
    : same ? t("personal-assistants.grants.effectiveUnknown") : t("personal-assistants.grants.effective", { tier: t(tierKey(live.tier)), ops: opsText(live.operations) });
  const sep = locale.startsWith("zh") ? "、" : ", ";
  const offTiers = PA_TIERS.filter((v) => !support.tiers.has(v)).map((v) => t(tierKey(v)));
  const offOps = PA_OPERATIONS.filter((op) => !support.operations.has(op)).map((op) => t(opKey(op)));
  const infoList = (rows: readonly [string, string][]) => (
    <span className="flex max-w-72 flex-col gap-0.5 text-left">{rows.map(([k, v]) => <span key={k}><b className="font-semibold">{k}</b>{locale.startsWith("zh") ? "：" : ": "}{v}</span>)}</span>
  );
  const tierInfo = infoList(PA_TIERS.map((v) => [t(tierKey(v)), t(`${tierKey(v)}Hint` as MessageKey)]));
  const opInfo = infoList(PA_OPERATIONS.map((op) => [t(opKey(op)), t(`${opKey(op)}Hint` as MessageKey)]));
  return (
    <div data-pa-grants="">
      <Section title={t("personal-assistants.tab.grants")} actions={<Button primary disabled={readOnly || busy || !changed} onClick={save}>{t("personal-assistants.form.save")}</Button>}>
        {note && <div className={`mb-2 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-grants-note={note.tone}>{note.text}</div>}
        <SettingRow agents="none" source="host" label={t("personal-assistants.grants.tier")} info={tierInfo} hint={offTiers.length ? t("personal-assistants.grants.unsupportedNames", { names: offTiers.join(sep) }) : undefined}>
          <Pills kind="radio" label={t("personal-assistants.grants.tier")} disabled={readOnly || busy} on={(v) => v === tier} onToggle={(v) => setTier(v)}
            items={PA_TIERS.map((v) => ({ value: v, label: t(tierKey(v)), tip: t(`${tierKey(v)}Hint` as MessageKey), off: !support.tiers.has(v) }))} />
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("personal-assistants.grants.operations")} info={opInfo} hint={offOps.length ? t("personal-assistants.grants.unsupportedNames", { names: offOps.join(sep) }) : undefined}>
          <div data-pa-operations="" className="contents">
            <Pills kind="checkbox" label={t("personal-assistants.grants.operations")} disabled={readOnly || busy} on={(op) => ops.includes(op)} onToggle={(op) => setOps(ops.includes(op) ? ops.filter((o) => o !== op) : [...ops, op])}
              items={PA_OPERATIONS.map((op) => ({ value: op, label: t(opKey(op)), tip: support.operations.has(op) ? t(`${opKey(op)}Hint` as MessageKey) : `${t(`${opKey(op)}Hint` as MessageKey)} · ${ops.includes(op) ? t("personal-assistants.grants.notYetHint") : t("personal-assistants.grants.unsupported")}`, off: !support.operations.has(op) }))} />
          </div>
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("personal-assistants.grants.fullOwner")} info={t("personal-assistants.grants.fullOwnerHint")}>
          {a.grants.fullOwner ? (
            <span className="flex items-center gap-2" data-pa-full-owner="on">
              <Tag tone="attention">{t("personal-assistants.grants.fullOwnerOn")}</Tag>
              <ArmedButton
                shape={btnShape({ size: "sm" })}
                idle={btnFace({ variant: "secondary" })}
                hint={t("personal-assistants.grants.revokeHint")}
                disabled={readOnly || busy}
                onConfirm={() => void write({ tier: a.grants.tier, operations: a.grants.operations, fullOwner: false })}
                testId="pa-revoke-full"
              >
                {t("personal-assistants.grants.revoke")}
              </ArmedButton>
            </span>
          ) : (
            <Tag tone="neutral" data-pa-full-owner="pending">{t("personal-assistants.grants.fullOwnerPending")}</Tag>
          )}
        </SettingRow>
        <div className="mt-2 text-caption/[inherit] text-subtle" data-pa-grants-configured="">{configured}</div>
        <div className={`text-caption/[inherit] ${same ? "text-subtle" : "text-warn"}`} data-pa-grants-effective={same ? "same" : "less"} data-pa-grants-source={live.source}>
          {liveText}
        </div>
      </Section>
    </div>
  );
}
