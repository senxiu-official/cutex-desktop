// An assistant's 记忆 tab, its own memory (cutex r296 owner views, `pa_memory`): key, content, the assistant's own source
// note and revision — searchable (cutex matches key or content, at most 256 bytes) and paged on cutex's cursor. Read
// again when a change event names the notes. With personal-assistants-notes-delete-v1 the owner deletes one entry at the
// revision shown (owner 2026-12-31): it leaves the list at once and is sent when the 撤销 toast goes; 撤销 sends nothing.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { IconButton, Section, TextInput } from "../../components/settings/Form";
import { Icon } from "@cutex-desktop/ui-icons";
import { cutBytes, PA_NOTE_QUERY_MAX, type PaNote } from "../../../../shared/personalAssistants";
import { hostApi } from "../../lib/hostLists";
import { newActionId } from "../../lib/personalAssistants";
import { deferWithUndo } from "../../lib/undoToast";
import { showShelfToast } from "../../lib/shelves";
import { paErrorText, usePaTick } from "./paHooks";

const PAGE = 50;
/** Longer notes start folded. */
const FOLD_CHARS = 400;

// Entries deleted and not yet answered by cutex, per host and assistant. Module level, so they stay hidden when the tab
// is opened again or in another pane during the 撤销 window (review 2026-12-31).
const pending = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();
const NONE: ReadonlySet<string> = new Set();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function setPending(scope: string, key: string, on: boolean): void {
  const next = new Set(pending.get(scope) ?? NONE);
  if (on) next.add(key); else next.delete(key);
  if (next.size) pending.set(scope, next); else pending.delete(scope);
  for (const listener of listeners) listener();
}
/** Every list showing the assistant drops an entry cutex has deleted, the one that sent it or not. */
const removedHandlers = new Set<(scope: string, key: string) => void>();

export function NotesList({ hostId, assistantId, deletable = false, readOnly = false }: { hostId: string; assistantId: string; /** personal-assistants-notes-delete-v1. */ deletable?: boolean; readOnly?: boolean }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<PaNote[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tick = usePaTick(hostId, assistantId, "notes");
  // Entries being deleted stay hidden until cutex answers (or show again on 撤销 / a failure).
  const scope = `${hostId}\u0000${assistantId}`;
  const gone = useSyncExternalStore(subscribe, () => pending.get(scope) ?? NONE);
  const hide = (key: string, on: boolean) => setPending(scope, key, on);
  // The search settles before it is read.
  useEffect(() => {
    const timer = setTimeout(() => setQ(cutBytes(query.trim(), PA_NOTE_QUERY_MAX)), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const first = useCallback(async () => {
    try {
      const page = await hostApi(hostId).paNotes(assistantId, { q: q || undefined, limit: PAGE });
      setItems(page.items);
      setNext(page.nextCursor);
      setError(null);
    } catch (e) {
      setError(paErrorText(e, t));
    }
  }, [hostId, assistantId, q, t]);
  useEffect(() => {
    void first();
  }, [first, tick]);
  useEffect(() => {
    const drop = (where: string, key: string) => { if (where === scope) setItems((cur) => cur?.filter((n) => n.key !== key) ?? cur); };
    removedHandlers.add(drop);
    return () => { removedHandlers.delete(drop); };
  }, [scope]);
  const remove = (note: PaNote) => {
    hide(note.key, true);
    const actionId = newActionId("note");
    deferWithUndo(t("undoToast.deleted", { name: note.key }), async () => {
      try {
        await hostApi(hostId).paNoteDelete(assistantId, { actionId, key: note.key, expectedRevision: note.revision });
        for (const drop of removedHandlers) drop(scope, note.key);
      } catch (e) {
        showShelfToast(t("personal-assistants.notes.deleteFailed", { key: note.key, error: paErrorText(e, t) }));
        void first();
      } finally {
        hide(note.key, false);
      }
    }, () => hide(note.key, false));
  };
  const more = async () => {
    if (!next) return;
    setBusy(true);
    try {
      const page = await hostApi(hostId).paNotes(assistantId, { q: q || undefined, cursor: next, limit: PAGE });
      setItems((cur) => [...(cur ?? []), ...page.items.filter((n) => !cur?.some((c) => c.key === n.key))]);
      setNext(page.nextCursor);
    } catch (e) {
      setError(paErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-pa-notes="">
      <Section title={t("personal-assistants.notes.title")} hint={t(deletable ? "personal-assistants.notes.hintDelete" : "personal-assistants.notes.hint")}>
        <div className="mb-2">
          <TextInput value={query} onChange={(v) => setQuery(v)} search label={t("personal-assistants.notes.search")} placeholder={t("personal-assistants.notes.search")} />
        </div>
        {error && <div className="mb-2 text-caption/[inherit] text-danger" role="alert">{t("personal-assistants.notes.loadFailed", { error })}</div>}
        {items && items.filter((n) => !gone.has(n.key)).length === 0 && <div className="py-2 text-ui/[inherit] text-subtle" data-pa-notes-none="">{t(q ? "personal-assistants.notes.noMatch" : "personal-assistants.notes.none")}</div>}
        <ul className="flex flex-col gap-2">
          {items?.filter((n) => !gone.has(n.key)).map((n) => <NoteRow key={n.key} note={n} onDelete={deletable ? () => remove(n) : undefined} readOnly={readOnly} />)}
        </ul>
        {next && (
          <button type="button" className="press mt-2 rounded-sm text-caption/[inherit] text-accent" disabled={busy} onClick={() => void more()} data-pa-notes-more="">
            {t("personal-assistants.notes.more")}
          </button>
        )}
      </Section>
    </div>
  );
}

function NoteRow({ note, onDelete, readOnly }: { note: PaNote; onDelete?(): void; readOnly: boolean }) {
  const { t } = useI18n();
  const long = note.content.length > FOLD_CHARS;
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-md border border-border/70 px-2.5 py-1.5" data-pa-note={note.key}>
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-caption/[inherit] text-muted">{note.key}</span>
        <span className="shrink-0 text-caption/[inherit] text-subtle">{t("personal-assistants.notes.revision", { n: note.revision })}</span>
        {onDelete && (
          <IconButton danger label={t("personal-assistants.notes.delete", { key: note.key })} disabled={readOnly} reason={readOnly ? t("personal-assistants.notes.offline") : null} onClick={onDelete}>
            <Icon name="delete" size="xs" />
          </IconButton>
        )}
      </div>
      <div className="mt-0.5 text-ui/[inherit] break-words whitespace-pre-wrap">{long && !open ? `${note.content.slice(0, FOLD_CHARS)}…` : note.content}</div>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-2 text-caption/[inherit] text-subtle">
        {note.sourceRef && <span className="min-w-0 break-words">{t("personal-assistants.notes.source", { source: note.sourceRef })}</span>}
        {long && (
          <button type="button" className="press rounded-sm text-accent" onClick={() => setOpen(!open)}>
            {t(open ? "personal-assistants.notes.collapse" : "personal-assistants.notes.expand")}
          </button>
        )}
      </div>
    </li>
  );
}
