// 新建构筑 (design §5, §10.6): a name and one of three desktop starting points (空白 / 专注 / 发版). Saving makes a new
// saved loadout; it is not enabled (the loadout in use stays).
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { ChoiceCard } from "../../components/ChoiceCard";
import { ReasonButton } from "../../components/ReasonButton";
import { btn } from "../../components/Button";
import { TextInput } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { isWorkModeText, type Head } from "../../../../shared/workModes";
import { workModesErrorText } from "./errors";
import { newPolicyId, TEMPLATES, templatePolicy, type Template } from "./model";
import { fenceOf } from "./fence";
import { useCreated, type CreateIntent } from "./intents";
import { change } from "./store";

const TEMPLATE_WORDS = {
  blank: ["work-modes.new.template.blank", "work-modes.new.template.blank.info"],
  focus: ["work-modes.new.template.focus", "work-modes.new.template.focus.info"],
  release: ["work-modes.new.template.release", "work-modes.new.template.release.info"],
} as const;

export function NewLoadout({ hostId, projectId, head, onDone, onSaved }: {
  hostId: string; projectId: string;
  /** The head shown: the new loadout's save is fenced with it as it is when 保存 is clicked (fence.ts). */
  head: Head;
  onDone(): void; onSaved(text: string): void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<Template>("blank");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  // What the last save sent (its reply may be lost: the page replays it). Answered on replay: the form closes when it
  // still holds what was sent; edited since, it stays with the new input (the lost-reply error goes).
  const sent = useRef<{ loadout: string; name: string; template: Template } | null>(null);
  const created = useCreated((s) => s.done[`${hostId}
${projectId}`]);
  useEffect(() => {
    const s = sent.current;
    if (!created || !s || created !== s.loadout) return;
    sent.current = null;
    if (s.name === trimmed && s.template === template) onDone();
    else setError(null);
  }, [created]); // eslint-disable-line react-hooks/exhaustive-deps
  const reason = !trimmed ? t("work-modes.new.needName") : !isWorkModeText(trimmed) ? t("work-modes.new.nameTooLong") : null;
  const save = async () => {
    setBusy(true);
    setError(null);
    const policy = templatePolicy(template, newPolicyId(), trimmed, {
      quietNotes: t("work-modes.template.quietNotes"), deferAlarms: t("work-modes.template.deferAlarms"), holdBusy: t("work-modes.template.holdBusy"),
    });
    sent.current = { loadout: policy.id, name: trimmed, template };
    const intent: CreateIntent = { kind: "create", loadout: policy.id, name: trimmed };
    const r = await change(hostId, projectId, { save: policy }, { fence: fenceOf(head), intent });
    setBusy(false);
    if (!r.ok) return setError(workModesErrorText(t, r.message, r.code));
    sent.current = null;
    onSaved(t("work-modes.saved", { name: trimmed, version: r.value.receipt.revision }));
    onDone();
  };
  return (
    <form
      className="flex flex-col gap-3 rounded-card bg-surface p-3"
      data-work-mode-new=""
      onSubmit={(e) => { e.preventDefault(); if (!reason && !busy) void save(); }}
    >
      <div className="text-title">{t("work-modes.new.title")}</div>
      <label className="flex flex-col gap-1 text-meta text-muted">
        {t("work-modes.new.name")}
        <TextInput value={name} onChange={setName} placeholder={t("work-modes.new.namePlaceholder")} label={t("work-modes.new.name")} autoFocus width="w-72 max-w-full" />
      </label>
      <div className="flex flex-col gap-1">
        <span className="text-meta text-muted">{t("work-modes.new.from")}</span>
        <div role="radiogroup" aria-label={t("work-modes.new.from")} className="grid gap-2 sm:grid-cols-3">
          {TEMPLATES.map((k) => (
            <ChoiceCard key={k} checked={template === k} label={t(TEMPLATE_WORDS[k][0])} hint={<span className="text-meta text-muted">{t(TEMPLATE_WORDS[k][1])}</span>} onClick={() => setTemplate(k)} data-work-mode-template={k} />
          ))}
        </div>
      </div>
      <p className="text-meta text-muted">{t("work-modes.new.note")}</p>
      {error && <p role="alert" className="text-ui text-warn-text">{t("work-modes.failed", { message: error })}</p>}
      <div className="flex gap-2">
        <ReasonButton type="submit" className={btn({ variant: "primary", size: "sm" })} reason={reason} disabled={busy}>{t("work-modes.new.save")}</ReasonButton>
        <Button size="sm" onClick={onDone}>{t("work-modes.new.cancel")}</Button>
      </div>
    </form>
  );
}
