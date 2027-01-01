// r306 migration (owner 2026-11-30, option A): an assistant whose r305 rules cutex could not convert as equivalent
// stays on them (mode reviewRequired) until the owner confirms the switch here. cutex proposes the rules and lists
// what changes (now, when an archived project returns, and for projects added later); the owner ticks every item,
// may edit the rules and preview again, and the confirm is bound to that preview (migrationDigest).
import { useEffect, useState } from "react";
import { Button, Checkbox, InfoTip, Section } from "../../components/settings/Form";
import { paErrorCode, refKey, STALE_CODES } from "../../lib/personalAssistants";
import { useRetryId } from "./retryId";
import { phase1 } from "./phase1Api";
import { ruleChangeSides, type PaProjectRule, type PaProjectRulesPreview, type PaProjectRulesView, type PaRole } from "./phase1Contract";
import { paErrorText, type PaHost } from "./paHooks";
import { syncFoldersNow } from "./folderSync";
import { missingRoles, ruleFolderIds, rulesEqual, type RuleText } from "./projectRulesModel";
import { ChangeRow, RuleEditor } from "./ProjectRulesParts";

const SHOWN = 200;

export function ProjectRulesMigration({ hostId, assistantId, view, host, text, readOnly, onDone, onStale }: {
  hostId: string; assistantId: string; view: PaProjectRulesView; host: PaHost | undefined; text: RuleText; readOnly: boolean;
  onDone(next: PaProjectRulesView): void;
  onStale(): void;
}) {
  const { t } = text;
  const [preview, setPreview] = useState<PaProjectRulesPreview | null>(null);
  const [draft, setDraft] = useState<PaProjectRule[]>([]);
  const [memory, setMemory] = useState<Record<string, PaRole>>({});
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const confirmId = useRetryId("project-rules-migration");
  const run = async (rules: PaProjectRule[] | null) => {
    setBusy(true);
    setNote(null);
    try {
      if (rules) {
        const ids = ruleFolderIds(rules);
        if (ids.length) await syncFoldersNow(hostId, ids);
      }
      const p = await phase1.previewProjectRules(hostId, assistantId, rules);
      setPreview(p);
      setDraft(p.rules);
      setChecked(new Set());
    } catch (e) {
      setNote(paErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run(null);
  }, [hostId, assistantId, view.revision, view.directoryRevision]); // eslint-disable-line react-hooks/exhaustive-deps -- a new proposal per snapshot
  const items = preview ? [...preview.differences.map((d) => `d:${refKey(d.ref)}`), ...preview.futureDifferences.map((_, i) => `f:${i}`)] : [];
  const left = items.filter((k) => !checked.has(k)).length;
  const edited = !!preview && !rulesEqual(draft, preview.rules);
  const toggle = (key: string, on: boolean) => setChecked((s) => {
    const next = new Set(s);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  });
  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setNote(null);
    try {
      const input = { expectedRevision: view.revision, expectedDirectoryRevision: preview.directoryRevision, expectedCatalogRevision: preview.catalogRevision, rules: preview.rules, migrationDigest: preview.migrationDigest };
      const next = await phase1.confirmRulesMigration(hostId, assistantId, { actionId: confirmId.next(input), ...input }).catch((e: unknown) => { confirmId.settle(e); throw e; });
      confirmId.settle();
      onDone(next);
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) onStale();
      else setNote(paErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const locked = readOnly || busy;
  const title = (
    <span className="inline-flex items-center">
      {t("personal-assistants.prules.mig.title")}
      <InfoTip>{t("personal-assistants.prules.mig.info")}</InfoTip>
    </span>
  );
  const changes = preview?.differences ?? [];
  const shown = all ? changes : changes.slice(0, SHOWN);
  const check = (key: string, label: string) => <span className="pt-0.5"><Checkbox checked={checked.has(key)} disabled={locked || edited} label={label} onChange={(on) => toggle(key, on)} /></span>;
  return (
    <div data-pa-prules-migration={preview ? left : "loading"}>
      <Section pin title={title} actions={
        edited
          ? <Button primary disabled={locked || missingRoles(draft) > 0} onClick={() => void run(draft)}>{t("personal-assistants.prules.mig.repreview")}</Button>
          : <Button primary disabled={locked || !preview || left > 0} onClick={() => void confirm()}>{t("personal-assistants.prules.mig.confirm")}</Button>
      }>
        {note && <div className="mb-2 text-caption/[inherit] text-danger" role="alert">{note}</div>}
        {!preview && !note && <div className="py-1.5 text-ui/[inherit] text-subtle">{t("personal-assistants.rail.loading")}</div>}
        {preview && (
          <>
            <RuleEditor rules={draft} memory={memory} onChange={(r, m) => (setDraft(r), setMemory(m))} host={host} text={text} locked={locked} />
            {edited && <div className="mt-2 text-caption/[inherit] text-warn" role="status" data-pa-prules-mig-edited="">{t("personal-assistants.prules.mig.edited")}</div>}
            <h4 className="mt-3 mb-1 text-caption/[inherit] font-semibold text-subtle">{t("personal-assistants.prules.mig.changes", { n: items.length })}</h4>
            {items.length === 0 ? (
              <div className="rounded-lg border border-border px-3 py-2 text-ui/[inherit] text-subtle" data-pa-prules-mig-none="">{t("personal-assistants.prules.mig.noChanges")}</div>
            ) : (
              <ul className={`divide-y divide-border rounded-lg border border-border ${edited ? "opacity-60" : ""}`} data-pa-prules-mig-items="">
                {shown.map((d) => {
                  const key = `d:${refKey(d.ref)}`;
                  const s = ruleChangeSides(d);
                  return <ChangeRow key={key} at={d.ref} before={text.side(s.before)} after={text.side(s.after)} why={text.migrationReason(s.reason)} text={text} lead={check(key, text.project(d.ref))} attr={{ "data-pa-prules-mig-item": key }} />;
                })}
                {changes.length > shown.length && (
                  <li className="px-3 py-1.5 text-caption/[inherit]">
                    <button type="button" className="press text-accent hover:underline" onClick={() => setAll(true)}>{t("personal-assistants.prules.showAll", { n: changes.length - shown.length })}</button>
                  </li>
                )}
                {preview.futureDifferences.map((f, i) => {
                  const key = `f:${i}`;
                  const label = text.future(f, preview.rules);
                  // cutex offers to keep the current result: its single-project rule goes into the draft (then preview again).
                  const pin = f.reason === "roleDependsOnFolderMembership" && !draft.some((r) => r.id === f.pinCurrent.rule.id) ? f.pinCurrent.rule : null;
                  return (
                    <li key={key} className="flex min-w-0 items-start gap-2 px-3 py-1.5" data-pa-prules-mig-item={key} data-pa-prules-future={f.reason}>
                      {check(key, label)}
                      <span className="min-w-0 flex-1 text-ui/[inherit]">{label}</span>
                      {pin && (
                        <button type="button" className="press shrink-0 text-caption/[inherit] text-accent hover:underline disabled:opacity-50" disabled={locked} data-tip={t("personal-assistants.prules.future.pinTip")} onClick={() => setDraft([...draft, pin])} data-pa-prules-pin="">
                          {t("personal-assistants.prules.future.pin")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {items.length > 0 && !edited && <div className="mt-1.5 text-caption/[inherit] text-subtle" role="status" data-pa-prules-mig-left={left}>{left ? t("personal-assistants.prules.mig.left", { n: left }) : t("personal-assistants.prules.mig.ready")}</div>}
          </>
        )}
      </Section>
    </div>
  );
}
