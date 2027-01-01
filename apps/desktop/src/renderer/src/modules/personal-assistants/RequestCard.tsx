// The confirmation card of one assistant request (plan 「桌面接入规格」 4–5): assistant, source (the assistant's own
// words, shown as text), project, the Director and term, what it asks for, constraints and versions. 发给主管 sends
// exactly what is shown (both revisions and the seat); 取消请求 is a click-twice button. A changed seat says who it
// was and who it is now; no Director disables sending. While the card is open and the request waits for the owner it
// is read again every few seconds; a refusal because something changed reads it again and asks to check.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { useOwnerWindow } from "../../lib/ownerContext";
import { ArmedButton } from "../../components/ArmedButton";
import { btn, btnFace, btnShape } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { Tag } from "../../components/Tag";
import type { PaAssistant, PaRequest, PaRequestDetail, PaSeat } from "../../../../shared/personalAssistants";
import { hostApi } from "../../lib/hostLists";
import { cancellable, confirmable, KNOWN_REQUEST_STATES, paErrorCode, passiveMarker, passiveMarkersOn, STALE_CODES, stopPending, withdrawable } from "../../lib/personalAssistants";
import { usePa } from "../../lib/personalAssistantStore";
import { cancelRequest, confirmRequest, refreshAssistant } from "../../lib/personalAssistantStore";
import { formatAbsolute } from "../../lib/time";
import { paErrorText, projectName, sessionName, usePaRequestCaps, type PaHost } from "./paHooks";
import { ResultFields } from "./RequestResults";
import { AgentName, PaAgentMention, ProjectName } from "./PaMentions";
import { tNodes } from "../../lib/textNodes";

/** Re-read interval of an open card waiting for the owner. */
const CARD_POLL_MS = 5_000;

export function RequestCard({ hostId, assistant, request, host, readOnly, compact = false, details = false, onEdit, onCollapse }: { hostId: string; assistant: PaAssistant; request: PaRequest; host: PaHost | undefined; readOnly: boolean; /** The 今日 Shelf's condensed confirm card (details folded). */ compact?: boolean; /** The compact card opens with its details (a wide Shelf). */ details?: boolean; /** 改…: ask the assistant to redraft it (its conversation). */ onEdit?(): void; /** The compact card's title folds it back into its row. */ onCollapse?(): void }) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<PaRequestDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(details);
  /** 撤回's in-card confirmation is open (no system dialog). */
  const [withdrawing, setWithdrawing] = useState(false);
  const caps = usePaRequestCaps(hostId, assistant.id);
  const win = useOwnerWindow();
  const load = useCallback(async () => {
    try {
      setDetail(await hostApi(hostId).paRequest(assistant.id, request.id));
      setError(null);
    } catch (e) {
      setError(paErrorText(e, t));
    }
  }, [hostId, assistant.id, request.id, t]);
  const waiting = (detail?.request.state ?? request.state) === "awaitingOwner";
  useEffect(() => {
    void load();
    if (!waiting) return;
    const timer = setInterval(() => win.document.visibilityState === "visible" && void load(), CARD_POLL_MS);
    return () => clearInterval(timer);
  }, [load, waiting, request.revision, request.reportOverdue, request.notPickedUp, request.staleSince, win]);
  const seat = (s: PaSeat | null) => (s?.sessionId ? t("personal-assistants.card.seat", { name: sessionName(host, s.sessionId) ?? s.sessionId, epoch: s.epoch }) : t("personal-assistants.card.vacant"));
  // The same with the Director's avatar (owner 2026-11-29: agents named with their icon).
  const seatNode = (s: PaSeat | null) => (s?.sessionId ? tNodes(t, "personal-assistants.card.seat", { name: <AgentName host={host} sessionId={s.sessionId} />, epoch: s.epoch }) : t("personal-assistants.card.vacant"));
  const r = detail?.request ?? request;
  const projectNode = <ProjectName host={host} hostId={r.projectRef ? undefined : hostId} projectId={r.projectId} />;
  const current = detail?.currentDirector ?? null;
  const seatChanged = !!detail && JSON.stringify(current) !== JSON.stringify(r.director);
  const act = async (run: () => Promise<PaRequest>, ok: string | ((done: PaRequest) => string)) => {
    setBusy(true);
    setNote(null);
    try {
      const done = await run();
      setNote({ tone: "ok", text: typeof ok === "string" ? ok : ok(done) });
      await Promise.all([load(), refreshAssistant(hostId, assistant.id).catch(() => {})]);
    } catch (e) {
      if (STALE_CODES.has(paErrorCode(e) ?? "")) {
        await load();
        setNote({ tone: "warn", text: t("personal-assistants.card.stale") });
      } else setNote({ tone: "error", text: paErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const send = () => {
    if (!detail || !current?.sessionId) return;
    void act(
      () => confirmRequest(hostId, assistant.id, r.id, { expectedRevision: detail.request.revision, expectedAssistantRevision: detail.currentAssistantRevision, director: current }),
      t("personal-assistants.card.sent", { name: sessionName(host, current.sessionId) ?? current.sessionId }),
    );
  };
  const cancel = () => void act(() => cancelRequest(hostId, assistant.id, r.id, { expectedRevision: r.revision }), t("personal-assistants.state.cancelled"));
  // r303 撤回 (the same cancel route): one never accepted is cancelled at once; an accepted (or possibly accepted) one
  // records a stop for the Director and shows 正在叫停 until its receipt.
  const withdraw = () => {
    setWithdrawing(false);
    void act(() => cancelRequest(hostId, assistant.id, r.id, { expectedRevision: r.revision }), (done) => (stopPending(done) ? t("personal-assistants.results.stopSent") : t("personal-assistants.state.cancelled")));
  };
  // Why 发给主管 cannot act now (ReasonButton): still reading the request, or the project has no Director.
  const sendReason = !detail ? t("personal-assistants.card.loading") : !current?.sessionId ? (detail.projectIssue ? t("personal-assistants.card.projectIssue", { issue: detail.projectIssue }) : t("personal-assistants.card.noDirector")) : null;
  const canWithdraw = caps.stops && withdrawable(r) && !readOnly;
  // On r303 hosts a sent request is withdrawn (撤回); the plain 取消 stays for one still waiting for the owner.
  const canCancel = cancellable(r) && !(caps.stops && r.state !== "awaitingOwner");
  const withdrawRow = withdrawing && canWithdraw ? (
    <div className="mt-2 rounded-md border border-border bg-surface-2/60 px-2.5 py-2" role="group" data-pa-withdraw-confirm="">
      <div className="text-meta/[inherit]">{t(r.state === "queued" ? "personal-assistants.results.withdrawQueued" : "personal-assistants.results.withdrawAccepted")}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <button type="button" className={btn({ variant: "secondary", size: "sm" })} disabled={busy} onClick={withdraw} data-pa-withdraw-yes="">{t("personal-assistants.results.withdrawYes")}</button>
        <button type="button" className={btn({ variant: "ghost", size: "sm" })} onClick={() => setWithdrawing(false)} data-pa-withdraw-no="">{t("personal-assistants.results.withdrawNo")}</button>
      </div>
    </div>
  ) : null;
  const field = (label: ReactNode, value: ReactNode, attr?: string) => (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 py-0.5" data-pa-card-field={attr}>
      <dt className="text-caption/[inherit] text-subtle">{label}</dt>
      <dd className="min-w-0 text-ui/[inherit] break-words whitespace-pre-wrap">{value}</dd>
    </div>
  );
  if (compact) {
    const director = detail ? current : r.director;
    // Every reason to look again, next to the action (research 2026-11-28: a changed Director is said beside 发给…).
    const warn = [
      detail?.needsReview && confirmable(r) ? t("personal-assistants.card.needsReview") : null,
      seatChanged && confirmable(r) && current?.sessionId ? t("personal-assistants.card.seatChanged", { before: seat(r.director), after: seat(current) }) : null,
      detail && confirmable(r) && !current?.sessionId ? (detail.projectIssue ? t("personal-assistants.card.projectIssue", { issue: detail.projectIssue }) : t("personal-assistants.card.noDirector")) : null,
    ].filter(Boolean).join("\n") || null;
    const canSend = confirmable(r) && !readOnly && !busy && !!detail && !!current?.sessionId;
    return (
      <div
        className="mx-3 mb-2 rounded-xl border border-border bg-surface px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        tabIndex={0}
        data-pa-request-card={r.id}
        data-pa-card-compact=""
        onKeyDown={(e) => {
          // Ctrl+Enter = 发给主管 while the card has the focus; Enter alone never sends.
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.target === e.currentTarget && canSend) send();
        }}
      >
        <button type="button" className="press block w-full text-left text-ui/[inherit] font-medium break-words" onClick={onCollapse} aria-expanded={true} disabled={!onCollapse}>{r.outcome}</button>
        {/* The recipient before the action (research 2026-11-28): project · host, the Director now, and a change since the draft. */}
        <div className="mt-1 text-meta/[inherit] text-muted" data-pa-card-recipient="">
          {director?.sessionId
            ? tNodes(t, "personal-assistants.shelf.recipient", { name: <AgentName host={host} sessionId={director.sessionId} />, project: projectNode, host: host?.label ?? r.projectRef?.instanceId ?? hostId })
            : <span className="text-warn">{tNodes(t, "personal-assistants.shelf.noRecipient", { project: projectNode, host: host?.label ?? r.projectRef?.instanceId ?? hostId })}</span>}
          {r.dueAt && <span className="text-attention"> · {t("personal-assistants.shelf.dueAt", { time: hhmmOf(r.dueAt) })}</span>}
        </div>
        {r.constraints && <div className="mt-1 line-clamp-2 text-meta/[inherit] text-muted">{r.constraints}</div>}
        {warn && <div className="mt-1 text-caption/[inherit] whitespace-pre-line text-warn" data-pa-card-warn="">{warn}</div>}
        {note && <div className={`mt-1 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-card-note={note.tone}>{note.text}</div>}
        {expanded && (
          <dl className="mt-1.5 border-t border-border pt-1.5">
            {field(t("personal-assistants.card.source"), r.sourceRef || "—", "source")}
            {field(t("personal-assistants.card.director"), detail ? seatNode(current) : seatNode(r.director), "director")}
            {r.detail && field(t("personal-assistants.card.detail"), r.detail, "detail")}
            <ResultFields hostId={hostId} host={host} request={r} field={field} />
            {field(t("personal-assistants.shelf.updatedLabel"), atText(r.updatedAt))}
          </dl>
        )}
        {/* Order (docs/ui/item-with-actions.md, audit P1-8): 详情 at the left, the way out, then 改…, 发给 last. */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button type="button" className={btn({ variant: "ghost", size: "sm" })} aria-expanded={expanded} onClick={() => setExpanded(!expanded)} data-pa-card-more="">
            {expanded ? t("personal-assistants.shelf.less") : t("personal-assistants.shelf.more")}
          </button>
          <span className="flex-1" />
          {cancellable(r) && !readOnly && (
            <ArmedButton shape={btnShape({ size: "sm" })} idle={btnFace({ variant: "ghost" })} hint={t("personal-assistants.card.cancelHint")} disabled={busy} onConfirm={cancel} testId="pa-cancel-request">
              {t("personal-assistants.shelf.cancelShort")}
            </ArmedButton>
          )}
          {onEdit && confirmable(r) && !readOnly && (
            <ReasonButton className={btn({ variant: "secondary", size: "sm" })} onClick={onEdit} reason={stopPending(r) ? t("personal-assistants.results.editStopPending") : null} title={t("personal-assistants.shelf.editHint")} data-pa-card-edit="">
              <Icon name="edit" size="xs" />
              {t("personal-assistants.shelf.edit")}
            </ReasonButton>
          )}
          {confirmable(r) && !readOnly && (
            <ReasonButton className={btn({ variant: "primary", size: "sm" })} reason={sendReason} disabled={busy} onClick={send} title={t("personal-assistants.shelf.sendKey")} data-pa-card-send="">
              <Icon name="send" size="xs" />
              {director?.sessionId ? t("personal-assistants.shelf.sendTo", { name: sessionName(host, director.sessionId) ?? director.sessionId }) : t("personal-assistants.card.send")}
            </ReasonButton>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="mt-1 mb-2 rounded-lg border border-border bg-surface px-3 py-2" data-pa-request-card={r.id}>
      {error && <div className="mb-1 text-caption/[inherit] text-danger" role="alert">{error}</div>}
      {!detail && !error && <div className="text-caption/[inherit] text-subtle" role="status">{t("personal-assistants.card.loading")}</div>}
      <dl>
        {field(t("personal-assistants.card.assistant"), assistant.sessionId ? <PaAgentMention hostId={hostId} sessionId={assistant.sessionId} name={assistant.config.name} /> : assistant.config.name)}
        {field(t("personal-assistants.card.source"), r.sourceRef || "—", "source")}
        {field(t("personal-assistants.card.project"), <>{projectNode}{host ? ` · ${host.label}` : ""}</>, "project")}
        {field(t("personal-assistants.card.director"), detail ? seatNode(current) : seatNode(r.director), "director")}
        {field(t("personal-assistants.card.outcome"), r.outcome, "outcome")}
        {r.constraints && field(t("personal-assistants.card.constraints"), r.constraints, "constraints")}
        {r.detail && field(t("personal-assistants.card.detail"), r.detail, "detail")}
        <ResultFields hostId={hostId} host={host} request={r} field={field} />
      </dl>
      {detail?.needsReview && confirmable(r) && <div className="mt-1 text-caption/[inherit] text-warn" data-pa-needs-review="">{t("personal-assistants.card.needsReview")}</div>}
      {seatChanged && confirmable(r) && current?.sessionId && (
        <div className="text-caption/[inherit] text-warn" data-pa-seat-changed="">{t("personal-assistants.card.seatChanged", { before: seat(r.director), after: seat(current) })}</div>
      )}
      {detail && confirmable(r) && !current?.sessionId && (
        <div className="mt-1 text-caption/[inherit] text-warn" data-pa-no-director="">{detail.projectIssue ? t("personal-assistants.card.projectIssue", { issue: detail.projectIssue }) : t("personal-assistants.card.noDirector")}</div>
      )}
      {note && <div className={`mt-1 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-card-note={note.tone}>{note.text}</div>}
      {(confirmable(r) || canCancel || canWithdraw) && !readOnly && !withdrawing && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
          {canCancel && (
            <ArmedButton shape={btnShape({ size: "sm" })} idle={btnFace({ variant: "secondary" })} hint={t("personal-assistants.card.cancelHint")} disabled={busy} onConfirm={cancel} testId="pa-cancel-request">
              {t("personal-assistants.card.cancel")}
            </ArmedButton>
          )}
          {canWithdraw && (
            <button type="button" className={btn({ variant: "secondary", size: "sm" })} disabled={busy} onClick={() => setWithdrawing(true)} data-pa-withdraw="">{t("personal-assistants.results.withdraw")}</button>
          )}
          {confirmable(r) && (
            <ReasonButton className={btn({ variant: "primary", size: "sm" })} reason={sendReason} disabled={busy} onClick={send} data-pa-card-send="">
              {t("personal-assistants.card.send")}
            </ReasonButton>
          )}
        </div>
      )}
      {withdrawRow}
      <div className="mt-1 text-caption/[inherit] text-subtle" title={r.updatedAt}>{t("personal-assistants.card.updated", { at: atText(r.updatedAt) })}</div>
    </div>
  );
}

/**
 * r303 passive marker beside a request's state (owner default 2026-11-29): 待汇报 / 还没人接 in the warning tone, the
 * hover saying since when nothing happened and that nobody is chased automatically. Nothing on hosts without them.
 */
export function RequestMarker({ hostId, request }: { hostId: string; request: PaRequest }) {
  const { t } = useI18n();
  const on = usePa((s) => {
    const v = s.byHost[hostId]?.views[request.assistantId];
    return passiveMarkersOn(v?.capabilities, v?.fromList ?? false);
  });
  const kind = on ? passiveMarker(request) : null;
  if (!kind) return null;
  const since = request.staleSince ? atText(request.staleSince) : null;
  const tip = [since ? t(`personal-assistants.marker.${kind}.since` as MessageKey, { since }) : t(`personal-assistants.marker.${kind}.tip` as MessageKey), t("personal-assistants.marker.noChase")].join(" ");
  return (
    <Tag tone="attention" data-pa-marker={kind} data-tip={tip} aria-label={`${t(`personal-assistants.marker.${kind}` as MessageKey)}: ${tip}`}>
      {t(`personal-assistants.marker.${kind}` as MessageKey)}
    </Tag>
  );
}

function hhmmOf(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function atText(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? formatAbsolute(Math.floor(ms / 1000)) : iso;
}
