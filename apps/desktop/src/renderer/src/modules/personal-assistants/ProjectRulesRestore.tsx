// 恢复旧规则 (owner 2026-11-30): back to the r305 rules from before the migration, also for an archived assistant. The
// owner sees cutex's compatibility preview (each project's effective role now → after) and confirms it; the restore is
// bound to that preview (rollbackDigest). Pending self-edits of the rules are voided: the count when cutex sends one.
import { useEffect, useState } from "react";
import { Button } from "../../components/settings/Form";
import { paErrorCode, refKey, STALE_CODES } from "../../lib/personalAssistants";
import { useRetryId } from "./retryId";
import { phase1 } from "./phase1Api";
import type { PaProjectRulesRestoreResult, PaRestorePreview } from "./phase1Contract";
import { paErrorText } from "./paHooks";
import type { RuleText } from "./projectRulesModel";
import { ChangeRow } from "./ProjectRulesParts";

const SHOWN = 200;
const NOTHING_TO_RESTORE = new Set(["project_rules_rollback_snapshot_unavailable", "project_rules_rollback_review_required"]);

export function ProjectRulesRestore({ hostId, assistantId, text, readOnly, onDone, onStale, onClose }: {
  hostId: string; assistantId: string; text: RuleText; readOnly: boolean;
  onDone(next: PaProjectRulesRestoreResult): void;
  onStale(): void;
  onClose(): void;
}) {
  const { t } = text;
  const [preview, setPreview] = useState<PaRestorePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const restoreId = useRetryId("project-rules-restore");
  useEffect(() => {
    let live = true;
    phase1.restorePreview(hostId, assistantId).then(
      (p) => live && setPreview(p),
      // r307: no snapshot has its own code; r306 said review_required for it (a preview never needs a digest).
      (e: unknown) => live && setError(NOTHING_TO_RESTORE.has(paErrorCode(e) ?? "") ? t("personal-assistants.prules.restore.unavailable") : paErrorText(e, t)),
    );
    return () => { live = false; };
  }, [hostId, assistantId]); // eslint-disable-line react-hooks/exhaustive-deps -- one preview per opening
  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const input = { expectedRevision: preview.revision, expectedDirectoryRevision: preview.directoryRevision, expectedCatalogRevision: preview.catalogRevision, rollbackDigest: preview.rollbackDigest };
      const next = await phase1.restoreRules(hostId, assistantId, { actionId: restoreId.next(input), ...input }).catch((e: unknown) => { restoreId.settle(e); throw e; });
      restoreId.settle();
      onDone(next);
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) onStale();
      else setError(paErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const changes = preview?.differences ?? [];
  const shown = all ? changes : changes.slice(0, SHOWN);
  return (
    <div className="mb-3 rounded-lg border border-attention/40 bg-attention/5 px-3 py-2" role="alertdialog" aria-label={t("personal-assistants.prules.restore.title")} data-pa-prules-restore={preview ? (preview.requiresReview ? "review" : "direct") : "loading"}>
      <div className="text-ui/[inherit] font-medium">{t("personal-assistants.prules.restore.title")}</div>
      <div className="mt-0.5 text-caption/[inherit] text-muted">{t("personal-assistants.prules.restore.hint")}</div>
      {error && <div className="mt-1.5 text-caption/[inherit] text-danger" role="alert">{error}</div>}
      {!preview && !error && <div className="mt-1.5 text-caption/[inherit] text-subtle">{t("personal-assistants.rail.loading")}</div>}
      {preview && (
        <>
          <ul className="mt-1.5 flex flex-col gap-0.5 text-caption/[inherit]">
            <li className={preview.requiresReview ? "text-warn" : "text-subtle"}>{t(preview.requiresReview ? "personal-assistants.prules.restore.review" : "personal-assistants.prules.restore.direct")}</li>
            <li className="text-warn" data-pa-prules-voided={preview.voidedSelfEdits ?? "unknown"}>{preview.voidedSelfEdits === null ? t("personal-assistants.prules.restore.voidedUnknown") : preview.voidedSelfEdits > 0 ? t("personal-assistants.prules.restore.voided", { n: preview.voidedSelfEdits }) : t("personal-assistants.prules.restore.voidedNone")}</li>
            {preview.unresolvedGroups.length > 0 && <li className="text-warn">{t("personal-assistants.prules.restore.unresolved", { names: preview.unresolvedGroups.map(text.folder).join(t("personal-assistants.pscope.sep")) })}</li>}
          </ul>
          <h4 className="mt-2 mb-1 text-caption/[inherit] font-semibold text-subtle">{t("personal-assistants.prules.restore.changes", { n: changes.length })}</h4>
          {changes.length === 0 ? (
            <div className="text-caption/[inherit] text-subtle">{t("personal-assistants.prules.restore.noChanges")}</div>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface" data-pa-prules-restore-items="">
              {shown.map((d) => {
                // An archived project: in effect neither before nor after, so the rules' change is shown with that note.
                const inactive = d.effectiveBefore === d.effectiveAfter;
                return (
                  <ChangeRow key={refKey(d.ref)} at={d.ref} before={text.role(inactive ? d.before : d.effectiveBefore)} after={text.role(inactive ? d.after : d.effectiveAfter)}
                    why={inactive ? t("personal-assistants.prules.restore.inactive") : null} text={text} />
                );
              })}
              {changes.length > shown.length && (
                <li className="px-3 py-1.5 text-caption/[inherit]">
                  <button type="button" className="press text-accent hover:underline" onClick={() => setAll(true)}>{t("personal-assistants.prules.showAll", { n: changes.length - shown.length })}</button>
                </li>
              )}
            </ul>
          )}
        </>
      )}
      <div className="mt-2 flex gap-2">
        <Button primary disabled={readOnly || busy || !preview} onClick={() => void confirm()}>{t("personal-assistants.prules.restore.confirm")}</Button>
        <Button disabled={busy} onClick={onClose}>{t("personal-assistants.prules.back")}</Button>
      </div>
    </div>
  );
}
