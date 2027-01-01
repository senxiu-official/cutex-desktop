import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { ReasonButton } from "../../components/ReasonButton";
import { btn } from "../../components/Button";
import { Markdown } from "../../components/Markdown";
import { AgentMarkdownScope } from "../../components/AgentMarkdownScope";
import type { Note, NoteScope } from "../../../../shared/notes";
import { ArmedRemove, Button, IconButton } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { formatAbsolute, formatWhen, useClock } from "../../lib/time";
import { agentHost, useApp, viewOf } from "../../store";
import { anchorStatus, hasPin, noteQuote, togglePin } from "./model";
import { openNoteSource } from "./actions";
import { NoteEditor } from "./NoteEditor";
import { notesCache, setNoteDraft, useNoteDrafts, useHostSidebar } from "./store";
import { noteErrorText } from "./errors";
import { EntityMention } from "../../components/EntityIcon";

export function NoteCard({ hostId, note, projectId, readOnly = false, onDismissEditor }: { hostId: string; note: Note; projectId?: string; readOnly?: boolean; onDismissEditor?(): void }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const updated = Date.parse(note.updatedAt) / 1000;
  const draftKey = JSON.stringify([hostId, "edit", note.id]);
  const draft = useNoteDrafts((s) => s.drafts[draftKey]);
  const sourceSession = note.anchor?.sessionId ?? (note.scope.kind === "session" ? note.scope.id : undefined);
  // The source agent may be open from another host in the scope (multi-host P1): its own host, not the focus.
  const history = useApp((s) => sourceSession ? viewOf(s, hostId, sourceSession) : undefined);
  useApp((s) => sourceSession ? viewOf(s, hostId, sourceSession)?.version : undefined);
  const sidebar = useHostSidebar(hostId);
  const sourceName = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === sourceSession)?.displayName;
  const quoteTarget = useApp((s) => agentHost(s) === hostId ? s.selectedId : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = anchorStatus(note, history);
  const unavailable = status === "reverted" || status === "sessionDeleted";
  // Why 预览 / 跳到来源 cannot open (ReasonButton, audit P1-12): the source turn was undone or its agent deleted.
  const sourceBlock = status === "reverted" ? t("notes.reverted") : status === "sessionDeleted" ? t("notes.sessionDeleted") : null;
  const run = async (operation: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await operation(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const openSource = (how: "peek" | "jump") => void run(async () => {
    const result = await openNoteSource(hostId, note, how, sourceName);
    if (result.status !== "opened") throw new Error(result.status === "stale" ? "stale" : result.reason);
  });
  const pin = (scope: NoteScope) => void run(() => notesCache.update(hostId, note.id, { expectedRevision: note.revision, pins: togglePin(note.pins, scope) }));
  const project = projectId ? { kind: "project" as const, id: projectId } : null;
  if (draft && !readOnly) return <NoteEditor hostId={hostId} draftKey={draftKey} currentNote={note} onDismiss={onDismissEditor} />;
  return <article className="min-w-0 space-y-2 rounded-lg border border-border bg-surface p-2.5" data-note-id={note.id}>
    <div className="flex min-w-0 items-start gap-1.5">
      <h3 className="min-w-0 flex-1 break-words text-sm font-medium">{note.title || t("notes.untitled")}</h3>
      {!!note.pins.length && <Icon name="pin" size="xs" className="mt-1 shrink-0 text-accent" label={t("notes.pinned")} />}
      {!readOnly && <><IconButton label={t("notes.edit")} disabled={busy} onClick={() => setNoteDraft(draftKey, { clientNonce: crypto.randomUUID(), title: note.title, body: note.body, scope: note.scope, pins: note.pins, anchor: note.anchor, noteId: note.id, revision: note.revision })}><Icon name="edit" size="xs" /></IconButton>
      <ArmedRemove title={t("notes.delete")} disabled={busy} armedLabel={t("notes.deleteConfirm")} onRemove={() => void run(() => notesCache.remove(hostId, note))} /></>}
    </div>
    {/* Wraps like a notification (styles.css .wrap-all): code and tables too, never a sideways scrollbar. */}
    {/* The conversation renderer (math, code, links); file links resolve in the source agent's workspace, relative ones
        only when the note has one. */}
    <div className="wrap-all min-w-0 break-words" data-note-body=""><AgentMarkdownScope paneId={`note:${note.id}`} hostId={hostId} sessionId={sourceSession ?? null}><Markdown text={note.body} compact relativeFiles={!!sourceSession} /></AgentMarkdownScope></div>
    {unavailable && <p className="text-xs text-warn" title={note.anchorStateAt ?? undefined}>{t(status === "sessionDeleted" ? "notes.sessionDeleted" : "notes.reverted")}</p>}
    {status === "unknown" && <p className="text-xs text-subtle">{t("notes.sourceUnknown")}</p>}
    {error && <p role="alert" className="text-xs text-danger">{noteErrorText(error, t, "action")}</p>}
    <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
      {sourceSession && <><ReasonButton className={btn({ size: "sm" })} disabled={busy} reason={sourceBlock} onClick={() => openSource("peek")}><Icon name="show" size="xs" />{t(note.anchor?.turnId ? "notes.peekSource" : "notes.sourceSession")}</ReasonButton>
      {note.anchor?.turnId && <ReasonButton className={btn({ size: "sm" })} disabled={busy} reason={sourceBlock} onClick={() => openSource("jump")}><Icon name="jump" size="xs" />{t("notes.source")}</ReasonButton>}</>}
      {!readOnly && <><ReasonButton className={btn({ size: "sm" })} reason={quoteTarget ? null : t("notes.quoteUnavailable")} title={t("notes.quoteHint")} onClick={() => {
        const s = useApp.getState();
        if (s.selectedId && agentHost(s) === hostId) s.insertIntoComposer(s.selectedId, noteQuote(note), "append");
      }}><Icon name="quote" size="xs" />{t("notes.quote")}</ReasonButton>
      {[{ kind: "host" as const }, ...(project ? [project] : [])].map((scope) => <button key={scope.kind} disabled={busy} aria-pressed={hasPin(note.pins, scope)} title={t("notes.pinHint")} className={`press rounded px-1 py-1 text-xs hover:bg-hover disabled:opacity-50 disabled:hover:bg-transparent ${hasPin(note.pins, scope) ? "text-accent" : "text-subtle"}`} onClick={() => pin(scope)}><Icon name="pin" size="xs" className="mr-1 inline" />{t(scope.kind === "host" ? "notes.scope.host" : "notes.scope.project")}</button>)}</>}
    </div>
    <p className="text-caption/[inherit] text-subtle" title={Number.isFinite(updated) ? formatAbsolute(updated) : undefined}>{sourceName && sourceSession ? <><EntityMention entity={{ kind: "agent", id: sourceSession, name: sourceName }}>{sourceName}</EntityMention> · </> : ""}{t("notes.savedAt", { time: Number.isFinite(updated) ? formatWhen(updated, now, locale) : note.updatedAt })}</p>
  </article>;
}
