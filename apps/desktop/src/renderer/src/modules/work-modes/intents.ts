// What a write was for, finished once the host answers it — at once, or when a lost reply is replayed (store.ts keeps the
// intent with the uncertain write): the page then does what the first answer would have done — a switch closes its
// confirmation and offers 撤销; a draft save settles the draft against what it submitted. The save step of 保存并启用
// finishes as a save only: what to enable is confirmed again (its effect computed for the state now), and it says so.
// A new loadout's save says it was saved, and its form closes when it still holds what was sent.
import { create } from "zustand";
import { translate, type MessageKey } from "../../i18n";
import type { Head, WorkModesChangeResult } from "../../../../shared/workModes";
import { confirmedHead } from "./store";
import { settleDraft } from "./drafts";
import { setInvalid } from "./editing";
import { finishSwitch, pickSwitch, type SwitchIntent } from "./switching";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** A new loadout's save (新建构筑): its id and name as sent. */
export interface CreateIntent { kind: "create"; loadout: string; name: string }

/** New loadouts whose replayed save the host answered, per project: the form that sent it closes (NewLoadout). */
export const useCreated = create<{ done: Record<string, string> }>(() => ({ done: {} }));

/** A draft save: the loadout and the policy as it was submitted (drafts.snapshotOf). */
export interface DraftSaveIntent {
  kind: "draftSave"; loadout: string; snapshot: string;
  /** The save step of 保存并启用: the loadout's name, to confirm enabling it after a replay. */
  enable?: { name: string };
}

/**
 * What to say after a save made `version`, from the head read after it (confirmedHead; null: that read failed — only the
 * save is stated): in use now, off, or which version is still in use.
 */
export function savedNotice(t: T, version: number, now: Head | null): string {
  if (!now) return t("work-modes.edit.savedUnknown", { version });
  if (now.active === version) return t("work-modes.edit.savedReplayedInUse", { version });
  return now.active === null ? t("work-modes.edit.savedOff", { version }) : t("work-modes.edit.saved", { version, active: now.active });
}

const kindOf = (v: unknown): unknown => (v && typeof v === "object" ? (v as { kind?: unknown }).kind : undefined);

/** Finish a replayed write the host has now answered; what the owner should be told (null: nothing). */
export function finishIntent(hostId: string, projectId: string, intent: unknown, result: WorkModesChangeResult): string | null {
  if (kindOf(intent) === "switch") finishSwitch(hostId, projectId, intent as SwitchIntent, result);
  else if (kindOf(intent) === "create") {
    const c = intent as CreateIntent;
    useCreated.setState((s) => ({ done: { ...s.done, [`${hostId}
${projectId}`]: c.loadout } }));
    return translate("work-modes.saved", { name: c.name, version: result.receipt.revision });
  }
  else if (kindOf(intent) === "draftSave") {
    const d = intent as DraftSaveIntent;
    const version = result.receipt.revision;
    setInvalid(hostId, projectId, d.loadout, null);
    settleDraft(hostId, projectId, d.loadout, d.snapshot, version);
    if (d.enable) {
      // Only what the read after the answer confirms (someone may have switched between the answer and that read):
      // unknown — the save only; in use already — nothing more to ask; not in use — its switch is picked (the
      // confirmation computes its effect and says whether it could).
      const now = confirmedHead(hostId, projectId);
      if (!now) return translate("work-modes.edit.savedUnknown", { version });
      if (now.active === version) return translate("work-modes.edit.savedReplayedInUse", { version });
      void pickSwitch(hostId, projectId, { kind: "enable", version, name: d.enable.name });
      return translate("work-modes.edit.savedReplayed", { version });
    }
  }
  return null;
}
