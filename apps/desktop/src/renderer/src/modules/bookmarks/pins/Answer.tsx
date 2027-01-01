// 备忘 · 要你定 with answers (owner 2026-12-14: 「让 agent 可以输入选项，用户也可选自定义答案。可选，不一定永远都是选项。」;
// cutex r336 `owner-pin-answers`, contract .claude/reports/owner-pin-choices-contract-20261214.md). An open decision pin
// shows its options as a single-choice list (the description in small text under each label), 「自定义回答」 with a text
// box when the agent allows it, or just a text box when it gave no options; an optional note; 提交回答 sends the answer
// with the revision the owner saw and the pin becomes done. A changed or already-answered pin is read again and shows its
// current state, with one line saying so; nothing pops up. On a host without the feature this draws nothing: 完成 /
// 不用了 stay as they were. `inline` (the list rows): the note and 提交 appear after a choice; a free-text question
// starts with 「回答…」.
// The choice lives in ./answerDrafts (owner 2026-12-18: several answers sent at once): with `batch` (the 要处理 list when
// more than one pin can be answered) the row keeps only its choice and note, and the list's 「发送 N 条回答」 sends them.
// From 发送 until the reply, and while its 完成 / 不用了 waits for 撤销, the form is locked (answerDrafts lockedOf).
import { useId, useRef } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { btn } from "../../../components/Button";
import { ReasonButton } from "../../../components/ReasonButton";
import { useI18n } from "../../../i18n";
import { OWNER_PIN_ANSWER_NOTE_MAX, OWNER_PIN_ANSWER_TEXT_MAX, ownerPinAnswerSource, type OwnerPin } from "../../../../../shared/ownerPins";
import { useAnswersSupported } from "./hooks";
import { clearDraft, draftKey, draftOf, ignoreRepeat, lockedOf, rereadPin, sendDraft, setDraft, useAnswerDrafts } from "./answerDrafts";

const FIELD = "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-accent";

/** The answer a decision pin got (the list's resolved rows, the detail): the option or the words, and the note. */
export function PinAnswerShown({ pin }: { pin: OwnerPin }) {
  const { t } = useI18n();
  const a = pin.answer;
  if (!a) return null;
  const source = ownerPinAnswerSource(pin);
  return (
    <div className="flex min-w-0 items-start gap-1.5 rounded-md bg-surface-2 px-2 py-1.5 text-xs select-text" data-owner-pin-answer-shown={a.kind}>
      <Icon name="checked" size="xs" aria-hidden className="mt-0.5 shrink-0 text-ok" />
      <div className="min-w-0 flex-1 break-words">
        {a.kind === "none" ? (
          <span className="text-muted">{t("bookmarks.memo.answer.none")}</span>
        ) : (
          <>
            <span className="whitespace-pre-wrap text-subtle">
              {t(source === "personalAssistant" ? "bookmarks.memo.answer.answeredByAssistant"
                : source === "owner" ? "bookmarks.memo.answer.answeredByOwner" : "bookmarks.memo.answer.answered")}
            </span>
            <span className="font-medium text-foreground">{a.kind === "option" ? a.label : a.text}</span>
            {a.note && <p className="mt-0.5 text-caption/[inherit] text-muted">{t("bookmarks.memo.answer.noteShown", { note: a.note })}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** The answer form of an open decision pin; null where the host cannot take answers or the pin is not one to answer. */
export function PinAnswerForm({ hostId, pin, inline, batch }: { hostId: string; pin: OwnerPin; inline?: boolean; batch?: boolean }) {
  const supported = useAnswersSupported(hostId);
  if (!supported || pin.kind !== "decide" || pin.state !== "open" || pin.answer) return null;
  return <Form key={pin.pinId} hostId={hostId} pin={pin} inline={inline} batch={batch} />;
}

function Form({ hostId, pin, inline, batch }: { hostId: string; pin: OwnerPin; inline?: boolean; batch?: boolean }) {
  const { t } = useI18n();
  const group = useId();
  const options = pin.options ?? [];
  const custom = options.length === 0 || pin.allowCustom !== false;
  // The pin changed under the form (a refresh after a conflict, the agent edited it): the draft starts over (draftOf).
  const draft = useAnswerDrafts((s) => draftOf(s, hostId, pin));
  const { text, note, outcome, stale } = draft;
  const sending = useAnswerDrafts((s) => !!s.inflight[draftKey(hostId, pin.pinId)]);
  const locked = useAnswerDrafts((s) => lockedOf(s, hostId, pin.pinId));
  const choice = draft.choice ?? (options.length === 0 && !inline ? "custom" : null);
  const textBox = useRef<HTMLTextAreaElement>(null);
  const writing = choice === "custom";
  const reason = sending ? null : locked ? t("bookmarks.memo.answer.lockedPending") : stale ? t("bookmarks.memo.answer.rereadFailed") : choice === null ? t(options.length ? "bookmarks.memo.answer.pickFirst" : "bookmarks.memo.answer.writeFirst") : writing && !text.trim() ? t("bookmarks.memo.answer.writeFirst") : null;
  const pick = (c: number | "custom") => {
    setDraft(hostId, pin, { choice: c, outcome: null });
    if (c === "custom") setTimeout(() => textBox.current?.focus(), 0);
  };
  const submit = () => {
    if (choice === "custom" && draft.choice === null) setDraft(hostId, pin, { choice });
    void sendDraft(hostId, pin);
  };
  const reset = () => clearDraft(hostId, pin.pinId);
  const radio = (c: number | "custom", label: string, description: string | null) => {
    const on = choice === c;
    return (
      <button key={String(c)} type="button" role="radio" aria-checked={on} onClick={() => pick(c)} disabled={locked || stale} data-owner-pin-option={String(c)}
        className={`flex w-full min-w-0 items-start gap-2 rounded-lg border px-2 py-1.5 text-left disabled:cursor-default ${on ? "border-accent bg-accent/10" : "border-border enabled:hover:bg-hover"} ${locked || stale ? "opacity-70" : ""}`}>
        <span aria-hidden className={`mt-[3px] size-3 shrink-0 rounded-full border ${on ? "border-[4px] border-accent" : "border-subtle"}`} />
        <span className="flex min-w-0 flex-col">
          <span className="text-xs break-words text-foreground">{label}</span>
          {description && <span className="text-caption/[inherit] break-words text-subtle">{description}</span>}
        </span>
      </button>
    );
  };
  // A free-text question in a list row starts folded: 「回答…」 opens the box. A reason (and 重新读取 after a change that
  // could not be read) shows under it, as for a question with options (review 35296e66b P2-4).
  const folded = inline && options.length === 0 && choice === null;
  const start = (
    <button type="button" className={`${btn({ size: "sm", variant: "secondary" })} w-fit`} onClick={() => pick("custom")} disabled={locked || stale} data-owner-pin-answer-start="">
      <Icon name="answer" size="xs" aria-hidden />{t("bookmarks.memo.answer.start")}
    </button>
  );
  if (folded && !stale && !outcome) return start;
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-owner-pin-answer-form="" data-pin-id={pin.pinId}>
      {options.length > 0 && (
        <div role="radiogroup" aria-labelledby={`${group}-t`} className="flex min-w-0 flex-col gap-1">
          <span id={`${group}-t`} className="sr-only">{t("bookmarks.memo.answer.title")}</span>
          {options.map((o, i) => radio(i, o.label, o.description))}
          {custom && radio("custom", t("bookmarks.memo.answer.custom"), null)}
        </div>
      )}
      {folded && !stale && start}
      {writing && (
        <textarea ref={textBox} rows={2} maxLength={OWNER_PIN_ANSWER_TEXT_MAX} value={text} onChange={(e) => setDraft(hostId, pin, { text: e.target.value, choice: "custom" })} placeholder={t("bookmarks.memo.answer.placeholder")} disabled={locked}
          aria-label={t("bookmarks.memo.answer.placeholder")} className={`${FIELD} resize-y`} data-owner-pin-answer-text="" />
      )}
      {choice !== null && (
        <>
          <input type="text" maxLength={OWNER_PIN_ANSWER_NOTE_MAX} value={note} onChange={(e) => setDraft(hostId, pin, { note: e.target.value })} placeholder={t("bookmarks.memo.answer.note")} aria-label={t("bookmarks.memo.answer.note")} disabled={locked} className={FIELD} data-owner-pin-answer-note="" />
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {(inline || options.length > 0) && <button type="button" className={btn({ size: "sm", variant: "ghost" })} onClick={reset} disabled={locked} data-owner-pin-answer-clear="">{t(batch ? "bookmarks.memo.answer.clearChoice" : "bookmarks.memo.answer.cancel")}</button>}
            {!batch && <ReasonButton reason={reason} onBlocked={() => (writing ? textBox.current?.focus() : undefined)} className={btn({ size: "sm", variant: "primary" })} disabled={sending} onClick={submit} onKeyDown={ignoreRepeat} data-owner-pin-answer-submit="">
              {sending ? t("bookmarks.memo.answer.sending") : t("bookmarks.memo.answer.submit")}
            </ReasonButton>}
          </div>
        </>
      )}
      {outcome && !outcome.ok && <p role="status" className={`text-caption/[inherit] ${outcome.tone === "error" ? "text-danger-text" : "text-muted"}`} data-owner-pin-answer-outcome={outcome.tone}>{outcome.text}</p>}
      {stale && (
        <button type="button" className={`${btn({ size: "sm", variant: "secondary" })} w-fit`} onClick={() => void rereadPin(hostId, pin)} data-owner-pin-answer-reread="">
          {t("bookmarks.memo.answer.reread")}
        </button>
      )}
    </div>
  );
}

