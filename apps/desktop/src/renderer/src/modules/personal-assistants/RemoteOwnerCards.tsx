// r308 cross-host requests waiting for the owner (./remoteOwner): the same decisions as a local confirm card
// (./RequestCard) with the recipient written on the action — 送往 {project} · {host}, the Director cutex observed.
// 发给主管 / 拒绝 for a request the other host admitted; 仍然发送 / 不发了 (an edit: 发送修改 / 放弃修改) for a delivery
// that waited 24 h. An offline destination cannot decide a request (it shows its last check). A refusal because the
// card changed reads it again and asks to look once more.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { ArmedButton } from "../../components/ArmedButton";
import { btn, btnFace, btnShape } from "../../components/Button";
import { InfoTip } from "../../components/settings/Form";
import { CountBadge } from "../../components/Tag";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { phase1 } from "./phase1Api";
import type { PaRemoteCard } from "./phase1Contract";
import { paKnownError, sessionName, type PaHost } from "./paHooks";
import { useRetryId } from "./retryId";
import { remoteHostLabel } from "./remoteHosts";
import { REMOTE_OWNER_STALE, remoteDecisionBody, remoteExpiredBody, remoteOwnerKind, remoteProjectName, type RemoteOwnerCards } from "./remoteOwner";

type Note = { tone: "ok" | "warn" | "error"; text: string; detail?: string };

/** The 待你确认 rows of other hosts (À LA UNE, beside the local ones). Nothing while there are none. */
export function RemoteOwnerSection({ hostId, host, hosts, peers, cards, readOnly, first }: {
  hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; peers: ReadonlyMap<string, string>;
  cards: RemoteOwnerCards; readOnly: boolean; first: boolean;
}) {
  const { t } = useI18n();
  const items = cards.items ?? [];
  const [paging, setPaging] = useState(false);
  if (!items.length) return null;
  return (
    <section className={first ? "" : "border-t border-border"} data-pa-shelf-section="remote-decide" data-pa-xh-owner={items.length}>
      <h3 className="flex min-w-0 items-center gap-1.5 px-3 pt-2.5 pb-1.5 text-meta/[inherit] font-semibold">
        {t("personal-assistants.xh.owner.title")}
        <CountBadge count={items.length} tone="attention" />
        <InfoTip>{t("personal-assistants.xh.owner.info")}</InfoTip>
      </h3>
      <div className="flex flex-col gap-2 px-3 pb-2">
        {items.map((c) => <RemoteOwnerCard key={c.actionId} hostId={hostId} host={host} hosts={hosts} peers={peers} card={c} names={cards.names} readOnly={readOnly} onChanged={cards.reload} />)}
        {cards.nextCursor !== null && (
          <button type="button" className="press self-start text-caption/[inherit] text-accent hover:underline disabled:opacity-50" disabled={paging} data-pa-xh-owner-more=""
            onClick={() => (setPaging(true), void cards.more().finally(() => setPaging(false)))}>
            {t("personal-assistants.pscope.loadMore")}
          </button>
        )}
      </div>
    </section>
  );
}

export function RemoteOwnerCard({ hostId, host, hosts, peers, card, names, readOnly, onChanged }: {
  hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; peers: ReadonlyMap<string, string>;
  card: PaRemoteCard; names: ReadonlyMap<string, string>; readOnly: boolean; onChanged(): Promise<void> | void;
}) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const decisionId = useRetryId("pa-xh-decision");
  const kind = remoteOwnerKind(card);
  if (!kind) return null;
  const when = (ms: number) => new Date(ms).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const target = hosts.find((h) => h.instanceId === card.projectRef.instanceId);
  const hostName = remoteHostLabel(card.projectRef.instanceId, hosts, peers);
  const project = remoteProjectName(card.projectRef, hosts, names);
  const seat = kind === "expiredRevision" ? card.pendingRevision?.director ?? card.director : card.director;
  const director = seat.sessionId ? sessionName(target, seat.sessionId) ?? seat.sessionId : null;
  const outcome = kind === "expiredRevision" ? card.pendingRevision?.outcome ?? card.outcome : card.outcome;
  const saved = kind === "expiredRevision" ? card.pendingRevision?.savedAtMs ?? card.savedAtMs : card.savedAtMs;
  const offline = !card.online;
  const act = async (run: (id: string) => Promise<unknown>, input: unknown, ok: string) => {
    setBusy(true);
    setNote(null);
    try {
      await run(decisionId.next(input));
      decisionId.settle();
      setNote({ tone: "ok", text: ok });
      await onChanged();
    } catch (e) {
      decisionId.settle(e);
      const code = paErrorCode(e) ?? "";
      if (REMOTE_OWNER_STALE.has(code) || STALE_CODES.has(code)) {
        await onChanged();
        setNote({ tone: "warn", text: t("personal-assistants.card.stale") });
      } else {
        // A refusal this app knows, in its words; anything else may or may not have reached the host: say to check the card,
        // with cutex's own text in the ⓘ (audit 2026-12-01: internal codes were shown as the outcome).
        const known = paKnownError(e, t);
        setNote(known.text ? { tone: "error", text: known.text } : { tone: "error", text: t("personal-assistants.xh.owner.unconfirmed"), detail: known.detail });
      }
    } finally {
      setBusy(false);
    }
  };
  const decide = (approve: boolean) => {
    const probe = remoteDecisionBody(card, host?.instanceId ?? null, approve, "-");
    if (!probe) return;
    const { actionId: _drop, ...input } = probe;
    void act((id) => phase1.remoteRequestDecision(hostId, { ...input, actionId: id }), input,
      approve ? t("personal-assistants.card.sent", { name: director ?? "?" }) : t("personal-assistants.xh.owner.declined"));
  };
  const expire = (send: boolean) => {
    const input = { action: card.actionId, check: card.checkedAtMs, send };
    void act((id) => phase1.remoteExpiredDecision(hostId, remoteExpiredBody(card, send, id)), input,
      send ? t("personal-assistants.xh.owner.resent") : kind === "expiredRevision" ? t("personal-assistants.xh.owner.revisionDropped") : t("personal-assistants.xh.owner.dropped"));
  };
  const decidable = kind !== "request" || !!remoteDecisionBody(card, host?.instanceId ?? null, true, "-");
  const canApprove = kind === "request" && !offline && decidable && !!seat.sessionId && !busy && !readOnly;
  const status = kind === "request" ? t("personal-assistants.xh.owner.request", { time: when(saved) })
    : kind === "expired" ? t("personal-assistants.xh.owner.expired", { time: when(saved) }) : t("personal-assistants.xh.owner.expiredRevision", { time: when(saved) });
  return (
    <div className="rounded-xl border border-border bg-surface px-3 py-2.5" data-pa-xh-card={card.actionId} data-pa-xh-card-kind={kind} data-pa-xh-card-online={card.online ? "" : undefined}>
      <div className={`text-ui/[inherit] font-medium break-words ${outcome ? "" : "text-muted"}`}>{outcome ?? t("personal-assistants.xh.owner.noContent")}</div>
      {/* The recipient before the action: project · host, and the Director cutex observed there. */}
      <div className="mt-1 text-meta/[inherit] text-muted" data-pa-xh-card-recipient="">
        {t("personal-assistants.inline.delivery.to", { project, host: hostName })}
        {" · "}
        {director ? t("personal-assistants.xh.owner.director", { name: director }) : <span className="text-warn">{t("personal-assistants.xh.owner.noDirector")}</span>}
      </div>
      <div className="mt-1 flex items-center text-caption/[inherit] text-subtle">
        {status}
        {kind !== "request" && <InfoTip>{t("personal-assistants.xh.owner.expiredTip")}</InfoTip>}
      </div>
      {offline && (
        <div className="mt-1 text-caption/[inherit] text-warn" data-pa-xh-card-offline="">
          {card.checkedAtMs !== null ? t("personal-assistants.xh.owner.offline", { time: when(card.checkedAtMs) }) : t("personal-assistants.xh.owner.offlineNever")}
        </div>
      )}
      {note && <div className={`mt-1 text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`} role="status" data-pa-xh-card-note={note.tone}>{note.text}{note.detail && <InfoTip>{note.detail}</InfoTip>}</div>}
      {!readOnly && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {kind === "request" ? (
            <>
              <button type="button" className={btn({ variant: "primary", size: "sm" })} disabled={!canApprove} onClick={() => decide(true)}
                data-tip={offline ? t("personal-assistants.xh.owner.offlineNever") : undefined} data-pa-xh-approve="">
                <Icon name="send" size="xs" />
                {director ? t("personal-assistants.shelf.sendTo", { name: director }) : t("personal-assistants.card.send")}
              </button>
              <ArmedButton shape={btnShape({ size: "sm" })} idle={btnFace({ variant: "ghost" })} hint={t("personal-assistants.xh.owner.declineHint")} disabled={busy || offline || !decidable} onConfirm={() => decide(false)} testId="pa-xh-decline">
                {t("personal-assistants.xh.owner.decline")}
              </ArmedButton>
            </>
          ) : (
            <>
              <button type="button" className={btn({ variant: "primary", size: "sm" })} disabled={busy} onClick={() => expire(true)} data-pa-xh-resend="">
                <Icon name="send" size="xs" />
                {kind === "expiredRevision" ? t("personal-assistants.xh.owner.sendRevision") : t("personal-assistants.xh.owner.sendAgain")}
              </button>
              <ArmedButton shape={btnShape({ size: "sm" })} idle={btnFace({ variant: "ghost" })} disabled={busy} onConfirm={() => expire(false)} testId="pa-xh-drop"
                hint={kind === "expiredRevision" ? t("personal-assistants.xh.owner.dropRevisionHint") : t("personal-assistants.xh.owner.dropHint")}>
                {kind === "expiredRevision" ? t("personal-assistants.xh.owner.dropRevision") : t("personal-assistants.xh.owner.drop")}
              </ArmedButton>
            </>
          )}
        </div>
      )}
    </div>
  );
}
