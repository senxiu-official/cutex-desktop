// An agenda's 参考 (contract: kind + target, host-qualified by the cutex host's own name): opened from that host when
// this desktop is connected to it — an artifact at its pinned version, a service, a delegation, a web address in the
// browser, a file through the host-file preview only when it is on the focus host; otherwise 「主机名 · 路径」 to copy.
// A target that fails keeps its row with the raw error. Add / rename / reorder / remove are revision-checked; removal
// offers 撤销 (it adds the reference again, at the end).
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { api } from "../../bridge";
import { Button, IconBtn } from "../../components/Button";
import { useI18n } from "../../i18n";
import { copyQuietly } from "../../lib/copyFeedback";
import { openDelegationDetail } from "../../lib/delegationOpen";
import { refsOpen } from "../../lib/refServices";
import { openService } from "../../lib/services";
import { openHostFile } from "../../lib/sideOpen";
import { hostLabel } from "../../lib/stopIdle";
import { useFocusHostId } from "../../lib/targetHost";
import { offerUndo } from "../../lib/undoToast";
import { showShelfToast } from "../../lib/shelves";
import { withCode } from "../../lib/unknownCode";
import { refusalKey } from "./codes";
import { artifactRef } from "../../../../shared/artifactStore";
import { AGENDA_LIMITS, isHttpUrl, type AgendaDetail, type AgendaRef, type AgendaRefChange, type AgendaRefKind, type AgendaRefTarget } from "../../../../shared/agendas";
import { oneLine, refsMoved } from "./model";
import { refPlace } from "./refPlace";
import { agendaAct, newActionId, useAgendaSettings } from "./store";
import { useApp } from "../../store";

const KIND_KEY = { file: "agenda.ref.kind.file", artifact: "agenda.ref.kind.artifact", service: "agenda.ref.kind.service", delegation: "agenda.ref.kind.delegation", url: "agenda.ref.kind.url" } as const;
const KIND_ICON = { file: "file", artifact: "artifact", service: "service", delegation: "delegation", url: "openExternal", other: "help" } as const;
const KINDS: readonly AgendaRefKind[] = ["file", "artifact", "service", "delegation", "url"];

export function RefList({ hostId, projectId, agenda, canEdit }: { hostId: string; projectId: string; agenda: AgendaDetail; canEdit: boolean }) {
  const { t } = useI18n();
  const focus = useFocusHostId();
  // Targets name hosts by the cutex host's own name: this connection's (from its agenda settings), or another
  // connected host whose id is that name; anything else is copied, not opened.
  const hostName = useAgendaSettings(hostId, projectId)?.value?.hostName ?? hostId;
  const desktopHosts = useApp((st) => st.hosts?.hosts);
  const local = (name: string): string | null => name === hostName ? hostId : desktopHosts?.some((h) => h.id === name) ? name : null;
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const refs = agenda.refs;
  const edit = async (change: AgendaRefChange) => {
    const r = await agendaAct(hostId, projectId, { op: "refs", actionId: newActionId(), agendaId: agenda.agendaId, expectedRevision: agenda.revision, change });
    if (!r.ok) { const key = refusalKey(r.code); showShelfToast(t("agenda.actionFailed", { message: withCode(t, key ? t(key) : r.message, r.code) })); }
    return r;
  };
  const open = async (ref: AgendaRef) => {
    const target = ref.target;
    setFailed((f) => { const { [ref.refId]: _, ...rest } = f; return rest; });
    try {
      const on = target.kind === "url" || target.kind === "other" ? null : local(target.hostId);
      if (target.kind !== "url" && !on) return;
      if (target.kind === "artifact") {
        const r = await refsOpen({ hostId: on!, kind: "artifact", key: artifactRef(target.artifactId, target.version), title: ref.label, params: {} }, { how: "page" });
        if (r.status !== "opened") setFailed((f) => ({ ...f, [ref.refId]: "reason" in r && r.reason ? String(r.reason) : r.status }));
      } else if (target.kind === "service") await openService({ slug: target.slug }, on!);
      else if (target.kind === "delegation") openDelegationDetail(on!, target.askId, { title: ref.label });
      else if (target.kind === "url") await api.openExternal(target.url);
      else if (target.kind === "file") {
        const r = openHostFile(target.absolutePath);
        if (r && typeof r === "object" && "status" in r && r.status !== "opened") setFailed((f) => ({ ...f, [ref.refId]: String((r as { status: string }).status) }));
      }
    } catch (error) {
      setFailed((f) => ({ ...f, [ref.refId]: error instanceof Error ? error.message : String(error) }));
    }
  };
  const remove = async (ref: AgendaRef) => {
    const r = await edit({ type: "remove", refId: ref.refId });
    if (r.ok && ref.target.kind !== "other") {
      const target = ref.target, after = r.value.revision ?? agenda.revision + 1;
      offerUndo(t("agenda.ref.removed", { label: ref.label }), () => void agendaAct(hostId, projectId, { op: "refs", actionId: newActionId(), agendaId: agenda.agendaId, expectedRevision: after, change: { type: "add", label: ref.label, target } }));
    }
  };
  return (
    <div data-agenda-refs="">
      {refs.length === 0 && !adding && <p className="py-1 text-xs text-subtle">{t("agenda.ref.empty")}</p>}
      <ul className="space-y-0.5">
        {refs.map((ref, i) => {
          const target = ref.target;
          // A file opens here only on the focus host (the host-file preview reads that host); else its place is copied.
          const on = target.kind === "url" || target.kind === "other" ? null : local(target.hostId);
          const openable = target.kind === "url" || (!!on && (target.kind !== "file" || on === focus));
          const place = refPlace(target);
          return (
            <li key={ref.refId} data-agenda-ref={ref.refId} data-agenda-ref-kind={target.kind} className="group flex min-w-0 items-start gap-2 rounded-md px-1 py-1 hover:bg-surface-2/50">
              <span className="mt-0.5 shrink-0 text-subtle" title={target.kind === "other" ? t("agenda.ref.unknownKind") : t(KIND_KEY[target.kind])}><Icon name={KIND_ICON[target.kind]} size="sm" /></span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{ref.label || place}</span>
                <span className="selectable truncate font-mono text-caption text-subtle" title={place} data-agenda-ref-place="">
                  {target.kind === "artifact" ? `${t("agenda.ref.artifactVersion", { version: target.version })} · ${place}` : target.kind === "other" ? withCode(t, t("agenda.ref.kind.other"), target.code) : place}
                </span>
                {!openable && target.kind === "file" && <span className="text-caption text-subtle" data-agenda-ref-copy-only="">{t("agenda.ref.cannotOpen")}</span>}
                {failed[ref.refId] && <span className="text-caption text-danger" data-agenda-ref-error="">{t("agenda.ref.openFailed", { message: failed[ref.refId]! })}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-0.5">
                {openable && <Button size="sm" onClick={() => void open(ref)} data-agenda-ref-open="">{t("agenda.ref.open")}</Button>}
                {target.kind !== "other" && <IconBtn size="sm" label={t("agenda.ref.copy")} onClick={() => void copyQuietly(place).then(() => showShelfToast(t("agenda.ref.copied")), () => undefined)}><Icon name="copy" size="xs" /></IconBtn>}
                {canEdit && <span className="flex items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                  <IconBtn size="sm" label={t("agenda.moveUp")} disabled={i === 0} onClick={() => { const ids = refsMoved(refs, ref.refId, -1); if (ids) void edit({ type: "reorder", refIds: ids }); }}><Icon name="up" size="xs" /></IconBtn>
                  <IconBtn size="sm" label={t("agenda.moveDown")} disabled={i === refs.length - 1} onClick={() => { const ids = refsMoved(refs, ref.refId, 1); if (ids) void edit({ type: "reorder", refIds: ids }); }}><span className="inline-flex rotate-180"><Icon name="up" size="xs" /></span></IconBtn>
                  <IconBtn size="sm" label={t("agenda.ref.remove")} onClick={() => void remove(ref)}><Icon name="remove" size="xs" /></IconBtn>
                </span>}
              </span>
            </li>
          );
        })}
      </ul>
      {canEdit && refs.length >= AGENDA_LIMITS.refs && <span className="mt-1 inline-flex cursor-not-allowed items-center gap-1 text-xs text-subtle" title={t("agenda.refs.full")} data-agenda-ref-full=""><Icon name="add" size="xs" />{t("agenda.ref.add")}</span>}
      {canEdit && refs.length < AGENDA_LIMITS.refs && (adding
        ? <RefForm hostId={hostName} onCancel={() => setAdding(false)} onAdd={async (label, target) => { const r = await edit({ type: "add", label, target }); if (r.ok) setAdding(false); }} />
        : <button type="button" onClick={() => setAdding(true)} data-agenda-ref-add="" className="press mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline"><Icon name="add" size="xs" />{t("agenda.ref.add")}</button>)}
    </div>
  );
}

const FIELD = "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent";

/** The add form: a label, a kind, and that kind's location (the project's host prefilled). */
function RefForm({ hostId, onAdd, onCancel }: { hostId: string; onAdd(label: string, target: Exclude<AgendaRefTarget, { kind: "other" }>): Promise<void>; onCancel(): void }) {
  const { t } = useI18n();
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<AgendaRefKind>("file");
  const [where, setWhere] = useState("");
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  const target = (): Exclude<AgendaRefTarget, { kind: "other" }> | null => {
    const w = where.trim();
    if (!w) return null;
    switch (kind) {
      case "file": return /^([A-Za-z]:[\\/]|\/)/.test(w) ? { kind, hostId, absolutePath: w } : null;
      case "artifact": { const v = Number(version); return Number.isInteger(v) && v > 0 ? { kind, hostId, artifactId: w, version: v } : null; }
      case "service": return { kind, hostId, slug: w };
      case "delegation": return { kind, hostId, askId: w };
      case "url": return isHttpUrl(w) ? { kind, url: w } : null;
    }
  };
  const submit = async () => {
    const tg = target();
    const l = oneLine(label, AGENDA_LIMITS.refLabel);
    if (!tg || !l) { setBad(true); return; }
    setBusy(true);
    try { await onAdd(l, tg); } finally { setBusy(false); }
  };
  const whereLabel = kind === "file" ? t("agenda.ref.path") : kind === "artifact" ? t("agenda.ref.artifactId") : kind === "service" ? t("agenda.ref.slug") : kind === "delegation" ? t("agenda.ref.askId") : t("agenda.ref.url");
  return (
    <form className="mt-2 space-y-1.5 rounded-lg border border-border p-2" data-agenda-ref-form="" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("agenda.ref.kind")}>
        {KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setBad(false); }}
            className={`press inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs ${kind === k ? "bg-accent/15 text-accent" : "text-muted hover:bg-surface-2"}`}>
            <Icon name={KIND_ICON[k]} size="xs" />{t(KIND_KEY[k])}
          </button>
        ))}
      </div>
      <label className="block text-caption text-subtle">{t("agenda.ref.label")}<input className={FIELD} value={label} placeholder={t("agenda.ref.labelPh")} maxLength={AGENDA_LIMITS.refLabel} onChange={(e) => { setLabel(e.target.value); setBad(false); }} autoFocus /></label>
      <div className="flex gap-2">
        <label className="block min-w-0 flex-1 text-caption text-subtle">{whereLabel}{kind !== "url" && <span className="ml-1">· {t("agenda.ref.host")} {hostLabel(hostId)}</span>}<input className={`${FIELD} font-mono`} value={where} onChange={(e) => { setWhere(e.target.value); setBad(false); }} /></label>
        {kind === "artifact" && <label className="block w-20 text-caption text-subtle">{t("agenda.ref.version")}<input className={FIELD} inputMode="numeric" value={version} onChange={(e) => { setVersion(e.target.value.replace(/\D/g, "")); setBad(false); }} /></label>}
      </div>
      {bad && <p className="text-caption text-danger" role="alert">{t("agenda.ref.invalid")}</p>}
      <div className="flex justify-end gap-2">
        <Button size="sm" onClick={onCancel}>{t("agenda.cancel")}</Button>
        <Button size="sm" variant="primary" type="submit" disabled={busy}>{t("agenda.ref.add")}</Button>
      </div>
    </form>
  );
}
