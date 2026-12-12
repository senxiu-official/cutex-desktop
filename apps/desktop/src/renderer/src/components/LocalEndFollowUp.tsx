// 停止跟踪 on a capsule row whose outcome can't be confirmed (sub-agents / background terminals of a disconnected agent,
// lib/localFollowUp). One click with 撤销 (owner 2026-12-05, 「二次确认太过分」); the hover says what it does and does
// not do. Local only, so the caller's own words, not the host-side 结束跟进 of messages and delegations (bugs §20).
import { useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import { CAPSULE_ROW_ACTION } from "../lib/capsuleRows";
import { deferWithUndo } from "../lib/undoToast";

/** The button, its hover and the undo toast's words. */
export interface LocalEndWords { label: MessageKey; tip: MessageKey; done: MessageKey }

export function LocalEndFollowUp({ onEnd, words }: { onEnd(): void; words: LocalEndWords }) {
  const { t } = useI18n();
  // Waiting for the toast to go: the button is gone meanwhile (撤销 brings it back).
  const [ending, setEnding] = useState(false);
  if (ending) return null;
  return (
    <button
      data-end-follow-up=""
      data-tip={t(words.tip)}
      onClick={() => {
        // The mark is final on this device (a late status does not bring the row back), so it is written only when the
        // toast goes; until then 撤销 leaves nothing behind. It hides a row only: nothing is stopped or sent.
        setEnding(true);
        deferWithUndo(t(words.done), onEnd, () => setEnding(false));
      }}
      className={`${CAPSULE_ROW_ACTION} hover:text-foreground`}
    >
      {t(words.label)}
    </button>
  );
}
