// 今日's calendar subscription (owner 2026-12-02; cutex docs/management/pa-calendar-subscription.md): one ICS feed per
// assistant (e.g. ANU Outlook's published calendar) its host syncs on its own, recurring events expanded there for 60
// days. The link is a credential: typed here, sent through main to the host once (PUT), never read back — the card names
// the feed's server only (the host shows no part of the secret path). Status: last sync, events and skipped entries, the
// latest error in plain words; 立即同步 (202, coalesced), 更换链接, 移除订阅 (click twice). A write whose answer was lost
// is not resent: the status is read again first (contract: no action ids, CAS on the revision). Shown only on a host
// with `pa-calendar-subscription` (AgendaCard).
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { ArmedButton } from "../../components/ArmedButton";
import { btnFace, btnShape } from "../../components/Button";
import { Button, InfoTip, TextInput } from "../../components/settings/Form";
import { PA_CALENDAR_SUBSCRIPTION_SOURCE_MAX, paCalendarLinkProblem, type PaCalendarSubscription } from "../../../../shared/personalAssistants";
import { hostApi } from "../../lib/hostLists";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { formatAbsolute } from "../../lib/time";
import { paErrorText } from "./paHooks";

type Note = { tone: "ok" | "warn" | "error"; text: string };
/** While a sync is requested or running, read again this often. */
const POLL_MS = 3000;

const at = (iso: string | null): string => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? formatAbsolute(Math.floor(ms / 1000)) : "";
};
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
/** The latest error in plain words: the category, and for HTTP what the status means. No provider text exists. */
function syncErrorText(t: T, error: NonNullable<PaCalendarSubscription["lastError"]>): string {
  if (error.category === "http") {
    const s = error.httpStatus;
    if (s === 401 || s === 403) return t("personal-assistants.calendarSub.error.unauthorized");
    if (s === 404 || s === 410) return t("personal-assistants.calendarSub.error.notFound");
    return t("personal-assistants.calendarSub.error.http", { status: s ?? "?" });
  }
  if (error.category === "network" || error.category === "parse" || error.category === "limit") return t(`personal-assistants.calendarSub.error.${error.category}` as MessageKey);
  return t("personal-assistants.calendarSub.error.generic", { code: error.category });
}

export function CalendarSubscription({ hostId, assistantId, readOnly, refreshKey, onChanged }: { hostId: string; assistantId: string; readOnly: boolean; refreshKey?: unknown; onChanged(): void }) {
  const { t } = useI18n();
  const [sub, setSub] = useState<PaCalendarSubscription | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  // Reads depend on the assistant only (not on the translator object).
  const tRef = useRef(t); tRef.current = t;
  const load = useCallback(async () => {
    try {
      setSub(await hostApi(hostId).paCalendarSubscription(assistantId));
      setLoadError(null);
    } catch (e) {
      setLoadError(paErrorText(e, tRef.current));
    }
  }, [hostId, assistantId]);
  useEffect(() => { void load(); }, [load, refreshKey]);
  const pending = !!sub?.syncPending;
  // A sync finishing changes the Today calendar too: refresh the card once it settles.
  const [wasPending, setWasPending] = useState(false);
  useEffect(() => {
    if (pending) { setWasPending(true); const timer = setInterval(() => void load(), POLL_MS); return () => clearInterval(timer); }
    if (wasPending) { setWasPending(false); onChanged(); }
  }, [pending, load]); // eslint-disable-line react-hooks/exhaustive-deps -- wasPending / onChanged: only on the transition

  const write = async (run: () => Promise<PaCalendarSubscription>, ok: string | null) => {
    setBusy(true);
    setNote(null);
    try {
      setSub(await run());
      if (ok) setNote({ tone: "ok", text: ok });
      return true;
    } catch (e) {
      setNote(STALE_CODES.has(paErrorCode(e) ?? "") || paErrorCode(e) === "revision_conflict"
        ? { tone: "warn", text: t("personal-assistants.card.stale") }
        : { tone: "error", text: paErrorText(e, t) });
      // Whatever happened (a lost answer too), the next step starts from what the host has now.
      void load();
      return false;
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const revision = sub?.revision ?? 0;
  const linkProblem = url.trim() ? paCalendarLinkProblem(url) : null;
  const name = source.trim();
  const ready = !!url.trim() && !linkProblem && !!name && [...name].length <= PA_CALENDAR_SUBSCRIPTION_SOURCE_MAX && !busy && !readOnly && !!sub;
  const save = async () => {
    if (!ready) return;
    const done = await write(() => hostApi(hostId).paCalendarSubscriptionSet(assistantId, { url, sourceName: name, expectedRevision: revision }), t("personal-assistants.calendarSub.saved"));
    // Sent or not, the link leaves this page (a retry means typing it again).
    setUrl("");
    if (done) setOpen(false);
  };
  const sync = () => void write(() => hostApi(hostId).paCalendarSubscriptionSync(assistantId), null);
  const remove = () => void write(() => hostApi(hostId).paCalendarSubscriptionRemove(assistantId, { expectedRevision: revision }), t("personal-assistants.calendarSub.removed"));
  if (!sub && !loadError) return null;
  const configured = !!sub?.configured;
  return (
    <div className="mt-1.5" data-pa-calendar-subscription={configured ? (sub!.lastError ? "error" : pending ? "pending" : "ok") : "none"}>
      {loadError && <div className="text-caption/[inherit] text-danger" role="alert">{t("personal-assistants.calendarSub.loadFailed", { error: loadError })}</div>}
      {configured && <SubscriptionStatus sub={sub!} />}
      {configured && <div className="mt-0.5 text-caption/[inherit] text-subtle" data-pa-calendar-sub-relation="">{t("personal-assistants.calendarSub.relation")}</div>}
      {!readOnly && sub && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {!configured && <Button onClick={() => (setOpen(!open), setNote(null))} disabled={busy}>{t("personal-assistants.calendarSub.add")}</Button>}
          {configured && <Button onClick={sync} disabled={busy || pending}>{t("personal-assistants.calendarSub.syncNow")}</Button>}
          {configured && <Button onClick={() => (setOpen(!open), setSource(sub.sourceName ?? ""), setNote(null))} disabled={busy}>{t("personal-assistants.calendarSub.change")}</Button>}
          {configured && (
            <ArmedButton shape={btnShape()} idle={btnFace({ variant: "secondary" })} hint={t("personal-assistants.calendarSub.removeHint")} disabled={busy} onConfirm={remove} testId="pa-calendar-sub-remove">
              {t("personal-assistants.calendarSub.remove")}
            </ArmedButton>
          )}
        </div>
      )}
      {note && <div className={`mt-1 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-calendar-sub-note={note.tone}>{note.text}</div>}
      {open && !readOnly && sub && (
        <div className="mt-2 rounded-lg border border-border bg-surface px-3 py-2" data-pa-calendar-sub-panel="">
          <div className="flex items-center gap-1 text-ui/[inherit] font-medium">
            {t(configured ? "personal-assistants.calendarSub.changeTitle" : "personal-assistants.calendarSub.title")}
            <InfoTip id="pa-calendar-sub-link">{t("personal-assistants.calendarSub.linkInfo")}</InfoTip>
          </div>
          <p className="mt-0.5 text-caption/[inherit] text-muted">{t("personal-assistants.calendarSub.hint")}</p>
          <div className="mt-2 flex flex-col gap-1.5">
            <TextInput value={url} onChange={setUrl} type="password" mono width="w-full" placeholder="https://outlook.office365.com/owa/calendar/…/calendar.ics" label={t("personal-assistants.calendarSub.link")} />
            {linkProblem && <span className="text-caption/[inherit] text-danger" role="alert" data-pa-calendar-sub-problem={linkProblem}>{t(`personal-assistants.calendarSub.problem.${linkProblem}` as MessageKey)}</span>}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption/[inherit] text-subtle">{t("personal-assistants.calendarSub.source")}</span>
              <TextInput value={source} onChange={setSource} maxLength={PA_CALENDAR_SUBSCRIPTION_SOURCE_MAX} placeholder="ANU Outlook" label={t("personal-assistants.calendarSub.source")} />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button primary disabled={!ready} onClick={() => void save()}>{t("personal-assistants.calendarSub.save")}</Button>
            <Button onClick={() => (setOpen(false), setUrl(""))}>{t("personal-assistants.calendar.close")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SubscriptionStatus({ sub }: { sub: PaCalendarSubscription }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-0.5 text-caption/[inherit]" data-pa-calendar-sub-status="">
      <span className="min-w-0 truncate">
        <span className="font-medium">{t("personal-assistants.calendarSub.label", { source: sub.sourceName ?? "" })}</span>
        {sub.host && <span className="ml-1.5 font-mono text-subtle" data-pa-calendar-sub-host="">{sub.host}</span>}
        {sub.fingerprint && <span className="ml-1.5 font-mono text-subtle" title={t("personal-assistants.calendarSub.fingerprintHint")} data-pa-calendar-sub-fingerprint="">{t("personal-assistants.calendarSub.fingerprint", { fp: sub.fingerprint })}</span>}
      </span>
      {sub.syncPending && <span className="text-subtle">{t(sub.lastSuccessAt ? "personal-assistants.calendarSub.syncing" : "personal-assistants.calendarSub.pending")}</span>}
      {sub.lastSuccessAt && (
        <span className="text-subtle">
          {t("personal-assistants.calendarSub.synced", { time: at(sub.lastSuccessAt), n: sub.eventCount })}
          {sub.skippedCount ? ` · ${t("personal-assistants.calendarSub.skipped", { n: sub.skippedCount })}` : ""}
          {sub.nextSyncAt && !sub.syncPending ? ` · ${t("personal-assistants.calendarSub.next", { time: at(sub.nextSyncAt) })}` : ""}
        </span>
      )}
      {sub.lastError && (
        <span className="text-danger" role="alert" data-pa-calendar-sub-error={sub.lastError.category}>
          {t("personal-assistants.calendarSub.failed", { time: at(sub.lastAttemptAt), reason: syncErrorText(t, sub.lastError) })}
        </span>
      )}
    </div>
  );
}
