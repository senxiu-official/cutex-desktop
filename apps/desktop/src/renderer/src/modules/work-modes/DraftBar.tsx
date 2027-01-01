// The draft line under 项目 › 构筑's head (owner-approved design §2, §4): 「草稿 · N 处改动」 with 放弃 (then 撤销),
// 保存 (a new version; what is in use does not change) and 保存并启用 (its effect computed in place first, a second
// click saves and enables, then 撤销 puts back what was in use). The host's validation refusal is kept for the rows.
// What is enabled is exactly what was computed: the confirmation holds the draft as it was computed and the head it was
// computed on; an edit or a head change after that asks for 重新计算 before it can run, and a late reply is ignored.
// A save settles the draft against what it submitted, so edits made while it was on its way stay in the draft.
import { useEffect, useRef, useState } from "react";
import { Button, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { useI18n } from "../../i18n";
import { offerUndo } from "../../lib/undoToast";
import type { Fence, Head, Impact, Policy } from "../../../../shared/workModes";
import { discardDraft, restoreDraft, settleDraft, snapshotOf } from "./drafts";
import { changeCount, invalidOf, ruleProblems } from "./edit";
import { setInvalid, type Editing } from "./editing";
import { workModesErrorText } from "./errors";
import { ImpactLine } from "./Head";
import { savedPolicy } from "./model";
import { movedText } from "./moved";
import { change, confirmedHead, headOf, preview, saveAndActivate, useDetail, useHead, useWriting } from "./store";
import { fenceOf, sameFence } from "./fence";
import { savedNotice, type DraftSaveIntent } from "./intents";
import { offerSwitchUndo, type SwitchIntent } from "./switching";
import { CONFLICT_CODES } from "./codes";


type Confirm =
  | { status: "loading"; snapshot: string }
  | { status: "ok"; snapshot: string; impact: Impact; fence: Fence; active: number | null }
  | { status: "error"; snapshot: string; code: string; message: string };

export function DraftBar({ hostId, projectId, head, editing, onSaved, onError, onNotice }: {
  hostId: string; projectId: string; head: Head; editing: Editing;
  /** A save made `revision`: show it. */
  onSaved(revision: number): void;
  onError(text: string): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const asked = useRef(0);
  const writing = useWriting(hostId, projectId);
  const latest = useHead(hostId, projectId) ?? head;
  const { draft } = editing;
  // The version the draft started from (read once; usually the one shown).
  const base = useDetail(hostId, projectId, draft?.base ?? null);
  const loadout = draft?.policy.id ?? null;
  // Another loadout's draft (or none): a confirmation open for the previous one is gone.
  useEffect(() => { asked.current += 1; setConfirm(null); }, [loadout]);
  if (!draft) return null;
  const policy = draft.policy;
  const now = snapshotOf(policy);
  const basePolicy = savedPolicy(base?.value?.command ?? null);
  const count = draft.base === null ? changeCount(null, policy) : basePolicy ? changeCount(basePolicy, policy) : null;
  const problems = policy.rules.filter((r) => ruleProblems(r, policy).length > 0).length;
  const stale = draft.base !== null && editing.newest !== null && editing.newest !== draft.base;
  const reason = editing.blocked === "foreign" ? t("work-modes.switch.readOnly")
    : editing.blocked === "uncertain" ? t("work-modes.uncertain")
    : editing.blocked === "stale" ? t("work-modes.switch.stale")
    : problems ? t("work-modes.edit.blockedProblems", { count: problems })
    : writing ? t("work-modes.loading")
    // Nothing to save: the draft equals the version it started from, and that is still the newest.
    : count === 0 && !stale ? t("work-modes.edit.noChanges") : null;
  // The confirmation is for the draft and head it was computed on; anything else is to be computed again.
  const outdated = !!confirm && (confirm.snapshot !== now || (confirm.status === "ok" && !sameFence(confirm.fence, fenceOf(latest))));
  const runReason = reason ?? (outdated ? t("work-modes.edit.recomputeFirst")
    : confirm?.status === "loading" ? t("work-modes.confirm.waitImpact")
    : confirm?.status === "error" ? t("work-modes.confirm.impactMissing") : null);

  const refused = (r: { code: string; message: string; details?: unknown }, submitted: Policy) => {
    setInvalid(hostId, projectId, submitted.id, invalidOf(r.code, r.message, r.details, submitted), snapshotOf(submitted));
    onError(workModesErrorText(t, r.message, r.code));
  };
  /** A save of `snapshot` made `revision`: settle the draft and say what happened. */
  const saved = (snapshot: string, revision: number) => {
    setInvalid(hostId, projectId, policy.id, null);
    const kept = settleDraft(hostId, projectId, policy.id, snapshot, revision) === "kept";
    onSaved(revision);
    return kept;
  };
  const save = async () => {
    const submitted = structuredClone(policy), snapshot = snapshotOf(submitted);
    const intent: DraftSaveIntent = { kind: "draftSave", loadout: submitted.id, snapshot };
    // Fenced with the head shown when 保存 was clicked (fence.ts).
    const r = await change(hostId, projectId, { save: submitted }, { fence: fenceOf(head), intent });
    if (!r.ok) return r.code === "unreachable" ? undefined : refused(r, submitted);
    const version = r.value.receipt.revision;
    const kept = saved(snapshot, version);
    // What is in use now: the read after the answer (confirmedHead), not the answer's head.
    onNotice(kept ? t("work-modes.edit.savedKept", { version }) : savedNotice(t, version, confirmedHead(hostId, projectId)));
  };
  const ask = async (again = true): Promise<void> => {
    const submitted = structuredClone(policy), snapshot = snapshotOf(submitted);
    const mine = ++asked.current;
    setConfirm({ status: "loading", snapshot });
    const r = await preview(hostId, projectId, { draft: submitted }, []);
    if (asked.current !== mine) return; // a later ask, another draft, or cancelled: this reply is not for what is shown
    // The project changed meanwhile: it was read again; compute against it once more.
    if (!r.ok && again && CONFLICT_CODES.has(r.code)) return ask(false);
    if (r.ok) return setConfirm({ status: "ok", snapshot, impact: r.value.impact, fence: fenceOf(r.value.head), active: r.value.head.active });
    // A validation refusal names its rows now, before anything is saved.
    if (invalidOf(r.code, r.message, r.details, submitted)) { setConfirm(null); return refused(r, submitted); }
    setConfirm({ status: "error", snapshot, code: r.code, message: r.message });
  };
  const run = async () => {
    if (confirm?.status !== "ok" || outdated || reason) return;
    // Exactly what was computed, fenced with the head it was computed on.
    const submitted = JSON.parse(confirm.snapshot) as Policy;
    const before = confirm.active;
    let enabling: SwitchIntent | null = null;
    const { saved: s, activated, moved } = await saveAndActivate(hostId, projectId, submitted, {
      fence: confirm.fence,
      intent: { kind: "draftSave", loadout: submitted.id, snapshot: confirm.snapshot, enable: { name: submitted.name } } satisfies DraftSaveIntent,
      // The activation's own intent, with the fence it is sent with: a replayed activation finishes as a switch, and its
      // 撤销 is fenced with what it left.
      activateIntent: (version, fence) => (enabling = { kind: "switch", pick: { kind: "enable", version, name: submitted.name }, before, fence }),
    });
    if (!s.ok) {
      if (s.code !== "unreachable") { setConfirm(null); refused(s, submitted); }
      return;
    }
    asked.current += 1;
    setConfirm(null);
    const revision = s.value.receipt.revision;
    saved(confirm.snapshot, revision);
    // Stopped at the save (moved, or the activation refused): enabled meanwhile by someone else — say so, nothing to ask.
    if ((moved || (activated && !activated.ok && activated.code !== "unreachable")) && confirmedHead(hostId, projectId)?.active === revision) {
      return onNotice(t("work-modes.edit.savedReplayedInUse", { version: revision }));
    }
    if (moved) return onError(t("work-modes.edit.savedMoved", { version: revision, moved: movedText(t, moved.from, moved.to) }));
    if (!activated?.ok) {
      if (activated?.code === "unreachable") return; // the activation's reply was lost: the page offers its replay
      onError(t("work-modes.edit.savedNotEnabled", { version: revision, message: activated ? workModesErrorText(t, activated.message, activated.code) : "" }));
      return;
    }
    if (enabling) offerSwitchUndo(hostId, projectId, enabling, activated.value);
  };
  const discard = () => {
    const gone = discardDraft(hostId, projectId, policy.id);
    const shown = fenceOf(latest);
    setInvalid(hostId, projectId, policy.id, null);
    asked.current += 1;
    setConfirm(null);
    // 撤销 is a token of this discard: void once the draft slot changed (a new draft) or the project moved.
    if (gone) offerUndo(t("work-modes.edit.discarded"), () => {
      const now = headOf(hostId, projectId);
      if (!now || !sameFence(fenceOf(now), shown) || !restoreDraft(gone)) throw new Error(t("work-modes.edit.restoreRefused"));
    });
  };
  return (
    <div className="flex flex-col gap-2 rounded-card border border-accent/40 bg-accent-soft/40 px-3 py-2" data-work-mode-draft={policy.id}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ui font-semibold">{t("work-modes.edit.draft", { name: policy.name })}</span>
        <span className="text-meta text-muted" data-work-mode-draft-count={count ?? ""}>{count === null ? t("work-modes.loading") : t("work-modes.edit.changes", { count })}</span>
        {stale && <span className="text-meta text-warn-text">{t("work-modes.edit.stale", { base: draft.base!, newest: editing.newest! })}</span>}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={discard} data-work-mode-discard="">{t("work-modes.edit.discard")}</Button>
        <ReasonButton className={btn({ size: "sm" })} reason={reason} onClick={() => void save()} data-work-mode-save="">{t("work-modes.edit.save")}</ReasonButton>
        <ReasonButton className={btn({ size: "sm", variant: "primary" })} reason={reason} onClick={() => void ask()} data-work-mode-save-enable="">{t("work-modes.edit.saveEnable")}</ReasonButton>
      </div>
      {confirm && (
        <div className="flex flex-col gap-2 border-t border-border pt-2" role="group" aria-label={t("work-modes.confirm.impact")} data-work-mode-draft-confirm={outdated ? "outdated" : confirm.status}>
          <div className="text-meta text-muted">{t("work-modes.edit.confirmImpact", { name: policy.name })}</div>
          {outdated ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-ui text-warn-text">{t("work-modes.edit.outdated")}</p>
              <Button size="sm" variant="ghost" onClick={() => void ask()} data-work-mode-recompute="">{t("work-modes.confirm.recompute")}</Button>
            </div>
          ) : confirm.status === "ok" ? <ImpactLine impact={confirm.impact} />
            : confirm.status === "error" ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-ui text-warn-text">{t("work-modes.confirm.impactFailed", { message: workModesErrorText(t, confirm.message, confirm.code) })}</p>
                <Button size="sm" variant="ghost" onClick={() => void ask()} data-work-mode-recompute="">{t("work-modes.confirm.recompute")}</Button>
              </div>
            )
            : <p className="text-ui text-subtle">{t("work-modes.confirm.impactLoading")}</p>}
          <p className="text-meta text-muted">{t("work-modes.confirm.note")}</p>
          <div className="flex gap-2">
            <ReasonButton className={btn({ size: "sm", variant: "primary" })} reason={runReason} onClick={() => void run()} data-work-mode-draft-run="">{t("work-modes.edit.saveEnableRun")}</ReasonButton>
            <Button size="sm" onClick={() => { asked.current += 1; setConfirm(null); }}>{t("work-modes.confirm.cancel")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
