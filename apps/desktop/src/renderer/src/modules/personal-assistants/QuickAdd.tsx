// the 今日 Shelf's quick-add bar. One box, the destination chosen first and
// always visible: 提醒 (a cutex alarm at a time today), 笔记 (a 备忘 note the assistant reads), 定期任务 (the full form,
// opened above the bar) or 交给助理 (the text goes into the assistant's input box; the owner sends it). The (i) says the
// same can be asked in the conversation.
import { useEffect, useRef, useState } from "react";
import { Bell, MessageSquare, Repeat, StickyNote } from "lucide-react";
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import { InfoTip } from "../../components/settings/Form";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { cutChars, useRetryId, utf8Bytes } from "./retryId";
import { phase1 } from "./phase1Api";
import { OWNER_NOTE_DETAIL_MAX, OWNER_NOTE_TITLE_MAX, OWNER_PINS_CREATE_FEATURE, PA_REMINDERS_WRITE_FEATURE } from "./phase1Contract";
import { paErrorText, type PaHost } from "./paHooks";
import { askAssistant } from "./shelfData";
import { useSetShelf, useShelf, type QuickKind } from "./shelfModel";
import { TemplateForm } from "./TemplateForm";

const REMINDER_MAX_BYTES = 16 * 1024;
const KINDS: readonly { id: QuickKind; icon: typeof Bell }[] = [
  { id: "reminder", icon: Bell },
  { id: "note", icon: StickyNote },
  { id: "template", icon: Repeat },
  { id: "ask", icon: MessageSquare },
];

/** The next full hour today (23:59 late in the evening: a reminder is for today). */
const nextHour = () => { const h = new Date().getHours() + 1; return h > 23 ? "23:59" : `${String(h).padStart(2, "0")}:00`; };

export function QuickAdd({ hostId, host, assistant, readOnly, onAdded }: { hostId: string; host: PaHost | undefined; assistant: PaAssistant; readOnly: boolean; onAdded(): void }) {
  const { t } = useI18n();
  const kind = useShelf((s) => s.quick);
  const focusTick = useShelf((s) => s.focusQuick);
  const setShelf = useSetShelf();
  const [text, setText] = useState("");
  const [time, setTime] = useState(nextHour);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const reminderId = useRetryId("reminder");
  const memoId = useRetryId("memo");
  useEffect(() => {
    if (focusTick) input.current?.focus();
  }, [focusTick]);
  const can: Record<QuickKind, boolean> = {
    reminder: !!host?.featureSet?.has(PA_REMINDERS_WRITE_FEATURE),
    note: !!host?.featureSet?.has(OWNER_PINS_CREATE_FEATURE),
    template: !!host?.features.recurring,
    ask: !!assistant.sessionId,
  };
  const name = assistant.config.name;
  const save = async () => {
    const body = text.trim();
    if (!body || busy) return;
    if (kind === "ask") {
      askAssistant(hostId, assistant, body);
      setText("");
      setNote({ ok: true, text: t("personal-assistants.shelf.quick.asked", { name }) });
      return;
    }
    setBusy(true);
    try {
      if (kind === "reminder") {
        const [h, m] = time.split(":").map(Number);
        const at = new Date();
        at.setHours(h ?? 9, m ?? 0, 0, 0);
        if (utf8Bytes(body) > REMINDER_MAX_BYTES) throw new Error(t("personal-assistants.todayView.reminderTooLong"));
        const value = { at: at.toISOString(), message: body };
        await phase1.addReminder(hostId, assistant.id, { actionId: reminderId.next(value), ...value }).catch((e: unknown) => { reminderId.settle(e); throw e; });
        reminderId.settle();
        setNote({ ok: true, text: t("personal-assistants.shelf.quick.reminderSaved", { time }) });
      } else {
        const [title, ...rest] = body.split("\n");
        const value = { kind: "note" as const, title: cutChars(title!, OWNER_NOTE_TITLE_MAX), detail: cutChars(rest.join("\n").trim(), OWNER_NOTE_DETAIL_MAX) || null, agentId: assistant.sessionId };
        await phase1.captureMemo(hostId, { actionId: memoId.next(value), ...value }).catch((e: unknown) => { memoId.settle(e); throw e; });
        memoId.settle();
        setNote({ ok: true, text: t("personal-assistants.todayView.captured") });
      }
      setText("");
      onAdded();
    } catch (e) {
      setNote({ ok: false, text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const placeholder = t(`personal-assistants.shelf.quick.${kind}Placeholder`, { name });
  return (
    <div className="shrink-0 border-t border-border bg-background px-3 pt-2 pb-2.5" data-pa-quick-add={kind}>
      {kind === "template" && can.template && !readOnly && (
        <div className="-mx-3 mb-2 max-h-[50vh] overflow-y-auto border-b border-border px-3 pb-2" data-pa-quick-template="">
          <TemplateForm hostId={hostId} assistant={assistant} host={host} onClose={() => setShelf({ quick: "reminder" })} onDone={() => (setShelf({ quick: "reminder" }), setNote({ ok: true, text: t("personal-assistants.shelf.quick.templateSaved") }), onAdded())} />
        </div>
      )}
      <div className="mb-1.5 flex min-w-0 items-center gap-1" role="radiogroup" aria-label={t("personal-assistants.shelf.quick.title")}>
        {KINDS.map(({ id, icon: Icon }) => {
          const on = kind === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!can[id]}
              data-tip={can[id] ? undefined : t("personal-assistants.shelf.quick.unsupported")}
              onClick={() => { setShelf({ quick: id }); setNote(null); input.current?.focus(); }}
              className={`press inline-flex items-center gap-1 rounded-full border px-2 py-px text-caption/[inherit] ${on ? "border-accent/40 bg-accent/10 text-accent" : "border-border text-muted hover:bg-hover"} disabled:opacity-50`}
              data-pa-quick-kind={id}
            >
              <Icon size={11} aria-hidden />
              {id === "ask" ? t("personal-assistants.shelf.quick.ask", { name }) : t(`personal-assistants.shelf.quick.${id}`)}
            </button>
          );
        })}
        <span className="flex-1" />
        <InfoTip>{t("personal-assistants.shelf.quick.info", { name })}</InfoTip>
      </div>
      {kind !== "template" && (
        <div className="flex min-w-0 items-center gap-1.5">
          {kind === "reminder" && (
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={readOnly || busy} className="h-7 shrink-0 rounded-ctl border border-border bg-surface px-1.5 text-ui/[inherit]" aria-label={t("personal-assistants.todayView.reminderTime")} data-pa-quick-time="" />
          )}
          <input
            ref={input}
            value={text}
            onChange={(e) => (setText(e.target.value), setNote(null))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) void save();
            }}
            disabled={readOnly || busy || !can[kind]}
            placeholder={placeholder}
            className="h-7 min-w-0 flex-1 rounded-ctl border border-border bg-surface px-2 text-ui/[inherit] placeholder:text-subtle disabled:opacity-60"
            data-pa-quick-text=""
          />
          <button type="button" className={btn({ variant: "primary", size: "sm" })} disabled={readOnly || busy || !text.trim() || !can[kind]} onClick={() => void save()} data-pa-quick-save="">
            {kind === "ask" ? t("personal-assistants.shelf.quick.toChat") : t("personal-assistants.shelf.quick.save")}
          </button>
        </div>
      )}
      {note && <div className={`mt-1 text-caption/[inherit] ${note.ok ? "text-subtle" : "text-danger"}`} role="status" data-pa-quick-note={note.ok ? "ok" : "error"}>{note.text}</div>}
    </div>
  );
}
