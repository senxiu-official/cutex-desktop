// The card of a pa_request_prepare / pa_request_revise call in the assistant's conversation (./requestTool.ts): the
// owner confirms there instead of in the Shelf (owner 2026-11-29). Waiting: project and Director, what it asks for
// (folded past four lines), 发送 · 修改 · 取消 and 「以后这个项目自动发送」. Sent: one line — to whom, by the owner or by
// the project's rule, when — with 撤回 while cutex still allows it. Confirm, cancel and the scope rule use the same
// calls and store as the Shelf's RequestCard, so a request confirmed in one place shows as sent in the other.
import { useEffect, useMemo, useRef, useState } from "react";
import { CircleCheck, CircleX, Clock, PencilLine, Send, Undo2 } from "lucide-react";
import { useI18n } from "../../i18n";
import { btn, btnFace, btnShape } from "../../components/Button";
import { ArmedButton } from "../../components/ArmedButton";
import { useConvHost } from "../../lib/conversationScope";
import { hostApi } from "../../lib/hostLists";
import { createHiddenIds } from "../../lib/hiddenIds";
import { deferWithUndo } from "../../lib/undoToast";
import { cancellable, paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { cancelRequest, confirmRequest, refreshRequests, usePa } from "../../lib/personalAssistantStore";
import type { RawItem } from "../../lib/timeline";
import type { PaRequest } from "../../../../shared/personalAssistants";
import { PA_SCOPE_RULES_FEATURE, type PaRemoteCard } from "./phase1Contract";
import { phase1 } from "./phase1Api";
import { withProjectRole } from "./scopeRules";
import { paCodeText, paErrorText, projectName, sessionName, usePaHosts } from "./paHooks";
import { askAssistant } from "./shelfData";
import { crossHostRefusalOfTool, inlineView, remoteDeliveryOfTool, requestOfTool, reviseText, type RemoteDelivery } from "./requestTool";
import { InfoTip } from "../../components/settings/Form";
import { nextRemoteDeliveryPoll, remoteCardOf, remoteDeliveryKey, remoteDeliveryDone } from "./remoteDelivery";
import { remoteHostLabel, usePeerLabels } from "./remoteHosts";
import { remoteOwnerKind, remoteProjectName } from "./remoteOwner";
import { RemoteOwnerCard } from "./RemoteOwnerCards";
import { PA_CROSS_HOST_SCOPE_FEATURE } from "./phase1Contract";
import { AgentLink } from "../../components/AgentLink";
import { tNodes } from "../../lib/textNodes";

/** Lines of the request shown before 显示更多. */
const FOLD_LINES = 4;

/** Unsent requests whose 取消 waits for the 撤销 toast (module-level: a conversation row can unmount and come back). */
const hiddenDrafts = createHiddenIds();
const hiddenKey = (hostId: string, requestId: string) => `${hostId}\n${requestId}`;

export function RequestToolRow({ item }: { item: RawItem; sessionId: string }) {
  const hostId = useConvHost();
  const drafted = useMemo(() => requestOfTool(item), [item]);
  const delivery = useMemo(() => (drafted ? null : remoteDeliveryOfTool(item)), [item, drafted]);
  const refusal = useMemo(() => (drafted || delivery ? null : crossHostRefusalOfTool(item)), [item, drafted, delivery]);
  if (drafted) return <RequestInline hostId={hostId} drafted={drafted} />;
  if (delivery) return <RemoteDeliveryInline hostId={hostId} delivery={delivery} />;
  if (refusal) return <CrossHostRefusal code={refusal} />;
  return null;
}

/** r308: a cross-host refusal of the call, in plain words (nothing was saved). */
function CrossHostRefusal({ code }: { code: string }) {
  const { t } = useI18n();
  return (
    <div className="my-1.5 flex min-w-0 items-center gap-1.5 text-meta/[inherit] text-warn" data-pa-inline-refused={code}>
      <CircleX size={13} className="shrink-0" aria-hidden />
      {/* A code this app has no words for: a plain sentence; the code itself only in the ⓘ (audit 2026-12-01). */}
      <span className="min-w-0">{(() => { const plain = paCodeText(code, t); return plain ? t("personal-assistants.inline.delivery.refused", { reason: plain }) : t("personal-assistants.inline.delivery.refusedUnknown"); })()}</span>
      {!paCodeText(code, t) && <InfoTip>{t("personal-assistants.errorCode", { code })}</InfoTip>}
    </div>
  );
}

/**
 * r308: a request for a project on another host, saved on the assistant's host first. Its progress is the owner
 * overview's remote card with the same action id (delivery, then the destination's receipt), read until it settles;
 * an offline host keeps its last state and check time. The wait doubles while nothing changes (15 s up to 5 min); after
 * six reads in a row without the card the row stops and says 查不到这次投递, with 重试 (timeline gallery 2026-12-05).
 */
function RemoteDeliveryInline({ hostId, delivery }: { hostId: string; delivery: RemoteDelivery }) {
  const { t, locale } = useI18n();
  const hosts = usePaHosts();
  const host = hosts.find((h) => h.hostId === hostId);
  const [card, setCard] = useState<PaRemoteCard | null>(null);
  const [gone, setGone] = useState(false);
  const [lost, setLost] = useState(false);
  // The last read failed (not "the card left the lists"): with a card shown, its state may be out of date.
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const peers = usePeerLabels(hostId, !!host?.online && !!host.featureSet?.has(PA_CROSS_HOST_SCOPE_FEATURE));
  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout> | undefined;
    let quiet = 0, misses = 0, last: string | null = null;
    setLost(false);
    setFailed(false);
    const read = async () => {
      let changed = false;
      try {
        const found = await remoteCardOf(hostId, host?.featureSet, delivery.actionId);
        if (stop) return;
        setFailed(false);
        if (found) {
          setCard(found);
          setGone(false);
          misses = 0;
          const seen = [found.state, found.online, found.checkedAtMs].join(" ");
          changed = seen !== last;
          last = seen;
        } else (setGone(true), misses++);
        if (found && remoteDeliveryDone(found)) return;
      } catch {
        misses++; /* Read again later. */
        if (!stop) setFailed(true);
      }
      if (stop) return;
      quiet = changed ? 0 : quiet + 1;
      const wait = nextRemoteDeliveryPoll(quiet, misses);
      if (wait === null) setLost(true);
      else timer = setTimeout(() => void read(), wait);
    };
    void read();
    return () => { stop = true; clearTimeout(timer); };
  }, [hostId, delivery.actionId, host?.featureSet, nonce]);
  const ref = card?.projectRef ?? delivery.projectRef;
  const hostName = ref ? remoteHostLabel(ref.instanceId, hosts, peers) : "?";
  const project = ref ? remoteProjectName(ref, hosts, new Map()) : "?";
  // Waiting for the owner (admitted and awaiting them, or 24 h without delivery): decide here as in À LA UNE.
  const decide = card && remoteOwnerKind(card) && card.assistantId ? card : null;
  // A card seen once and then gone has settled (it left the lists): it keeps its last state, no 查不到.
  const missing = lost && !card;
  // External review D4: the reads stopped on failures while a card is shown — say it may be out of date, offer 重试.
  const stale = lost && !!card && failed;
  const key = remoteDeliveryKey(card, delivery, gone, missing);
  const state = key === "saved" ? t(delivery.kind === "revise" ? "personal-assistants.inline.delivery.revisionSaved" : "personal-assistants.inline.delivery.saved")
    : key === "notFound" ? t("personal-assistants.inline.delivery.notFound")
      : key === "lost" ? t("personal-assistants.inline.delivery.lost")
      : key.startsWith("state.") ? t(`personal-assistants.${key}` as "personal-assistants.state.queued")
        : key.startsWith("delivery.") ? t(`personal-assistants.inline.${key}` as "personal-assistants.inline.delivery.reconciling")
          : key;
  const checked = card && !card.online && card.checkedAtMs !== null
    ? t("personal-assistants.inline.delivery.offline", { time: new Date(card.checkedAtMs).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) }) : null;
  const done = card ? remoteDeliveryDone(card) : false;
  return (
    <div className="my-1.5" data-pa-inline-delivery={delivery.actionId} data-pa-inline-delivery-state={card?.state ?? (missing ? "lost" : gone ? "notFound" : "saved")}>
      <div className="flex min-w-0 items-center gap-1.5 text-meta/[inherit] text-muted">
        {done ? <CircleCheck size={13} className="shrink-0 text-ok" aria-hidden /> : <Clock size={13} className="shrink-0" aria-hidden />}
        <span className="min-w-0 truncate">{t("personal-assistants.inline.delivery.to", { project, host: hostName })}</span>
        <span className="shrink-0 text-subtle">· {state}</span>
        {checked && <span className="min-w-0 truncate text-subtle" data-pa-inline-delivery-offline="">· {checked}</span>}
        {stale && <span className="shrink-0 text-warn-text" data-pa-inline-delivery-stale="">· {t("personal-assistants.inline.delivery.stale")}</span>}
        {(missing || stale) && <button type="button" className={`${btn({ variant: "ghost", size: "sm" })} shrink-0`} onClick={() => setNonce((n) => n + 1)} data-pa-inline-delivery-retry="">{t("personal-assistants.inline.delivery.retry")}</button>}
        <InfoTip>{t(missing ? "personal-assistants.inline.delivery.lostTip" : stale ? "personal-assistants.inline.delivery.staleTip" : "personal-assistants.inline.delivery.tip")}</InfoTip>
      </div>
      {decide && (
        <div className="mt-1.5 max-w-xl" data-pa-inline-delivery-decide="">
          <RemoteOwnerCard hostId={hostId} host={host} hosts={hosts} peers={peers} card={decide} names={new Map()} readOnly={!host?.online} onChanged={() => setNonce((n) => n + 1)} />
        </div>
      )}
    </div>
  );
}

function RequestInline({ hostId, drafted }: { hostId: string; drafted: PaRequest }) {
  const { t, locale } = useI18n();
  const live = usePa((s) => s.byHost[hostId]?.requests[drafted.assistantId]?.find((r) => r.id === drafted.id));
  const assistant = usePa((s) => s.byHost[hostId]?.assistants.find((a) => a.id === drafted.assistantId));
  const host = usePaHosts().find((h) => h.hostId === hostId);
  const asked = useRef(false);
  useEffect(() => {
    // Not read yet (the Shelf was never opened): read this assistant's requests once.
    if (live || asked.current) return;
    asked.current = true;
    void refreshRequests(hostId, drafted.assistantId).catch(() => {});
  }, [hostId, drafted.assistantId, live]);
  const view = inlineView(drafted, live);
  const r = view.request;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(false);
  const director = (id: string | null) => (id ? sessionName(host, id) ?? id : null);
  const project = projectName(host, r.projectId);
  // When it was sent (r303 `confirmedAt`), else its last change.
  const when = new Date(r.confirmedAt ?? r.updatedAt).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

  const failed = async (e: unknown) => {
    if (STALE_CODES.has(paErrorCode(e) ?? "")) {
      await refreshRequests(hostId, r.assistantId).catch(() => {});
      setNote({ tone: "warn", text: t("personal-assistants.inline.stale") });
    } else setNote({ tone: "error", text: paErrorText(e, t) });
  };
  /** 以后这个项目自动发送: the project's own rule becomes 代你确认 (the scope-rules card's call). */
  const makeAuto = async () => {
    const set = await phase1.scopeRules(hostId, host?.featureSet, r.assistantId);
    if (!set || !assistant) return;
    const ref = r.projectRef ?? { instanceId: assistant.config.homeInstanceId, projectId: r.projectId };
    const rules = withProjectRole(set.rules, ref, "confirmForYou", () => `rule-${crypto.randomUUID()}`);
    await phase1.saveScopeRules(hostId, r.assistantId, { actionId: `pa-inline-auto-${crypto.randomUUID()}`, expectedRevision: set.revision, rules });
  };
  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      // Sends exactly what is shown: the request's revision and text now, the Director seated now.
      const d = await hostApi(hostId).paRequest(r.assistantId, r.id);
      if (d.request.revision !== r.revision || d.request.outcome !== r.outcome || d.request.state !== "awaitingOwner") {
        await refreshRequests(hostId, r.assistantId).catch(() => {});
        setNote({ tone: "warn", text: t("personal-assistants.inline.stale") });
        return;
      }
      if (!d.currentDirector?.sessionId) {
        setNote({ tone: "warn", text: d.projectIssue ? t("personal-assistants.card.projectIssue", { issue: d.projectIssue }) : t("personal-assistants.card.noDirector") });
        return;
      }
      await confirmRequest(hostId, r.assistantId, r.id, { expectedRevision: d.request.revision, expectedAssistantRevision: d.currentAssistantRevision, director: d.currentDirector });
      if (auto) {
        try { await makeAuto(); } catch (e) { setNote({ tone: "warn", text: t("personal-assistants.inline.autoFailed", { error: paErrorText(e, t) }) }); }
      }
    } catch (e) {
      await failed(e);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    setNote(null);
    try { await cancelRequest(hostId, r.assistantId, r.id, { expectedRevision: r.revision }); }
    catch (e) { await failed(e); }
    finally { setBusy(false); }
  };
  /**
   * owner 2026-12-05 (undo, not click-twice): 取消 of a request not sent yet hides the card at once and is sent when the
   * 撤销 toast goes. Then it reads the request first, like 发送: sent meanwhile (here, in the Shelf or by the project's
   * rule) or changed, it is left alone — a deferred cancel must never withdraw what already went to the Director.
   */
  const cancelDraft = () => {
    const key = hiddenKey(hostId, r.id);
    const seen = { assistantId: r.assistantId, id: r.id, revision: r.revision, outcome: r.outcome };
    hiddenDrafts.hide(key);
    deferWithUndo(t("undoToast.cancelled", { name: r.outcome.split("\n")[0] ?? r.id }), async () => {
      try {
        const d = await hostApi(hostId).paRequest(seen.assistantId, seen.id);
        if (d.request.revision !== seen.revision || d.request.outcome !== seen.outcome || d.request.state !== "awaitingOwner") {
          await refreshRequests(hostId, seen.assistantId).catch(() => {});
          return;
        }
        await cancelRequest(hostId, seen.assistantId, seen.id, { expectedRevision: seen.revision });
      } catch (e) {
        await failed(e);
      } finally {
        hiddenDrafts.show(key);
      }
    }, () => hiddenDrafts.show(key));
  };
  const hiddenNow = hiddenDrafts.useIds().has(hiddenKey(hostId, r.id));
  const noteLine = note && <div role="status" data-pa-inline-note={note.tone} className={`text-caption/[inherit] ${note.tone === "ok" ? "text-subtle" : note.tone === "warn" ? "text-warn" : "text-danger"}`}>{note.text}</div>;

  if (view.kind !== "waiting") {
    const icon = view.kind === "sent" ? <CircleCheck size={13} className="shrink-0 text-ok" aria-hidden /> : <CircleX size={13} className="shrink-0 text-subtle" aria-hidden />;
    const head = view.kind === "sent"
      ? tNodes(t, view.by === "rule" ? "personal-assistants.inline.sentRule" : view.by === "ownerMessage" ? "personal-assistants.inline.sentOwnerMessage" : "personal-assistants.inline.sentOwner", { name: r.director.sessionId ? <AgentLink id={r.director.sessionId} name={director(r.director.sessionId)}>{director(r.director.sessionId)}</AgentLink> : project, time: when })
      : t(view.kind === "cancelled" ? "personal-assistants.inline.cancelled" : "personal-assistants.inline.replaced");
    // A state past 已排队 (accepted, answered, done) is said too: the same words as the Shelf.
    const state = view.kind === "sent" && r.state !== "queued" ? t(`personal-assistants.state.${r.state}` as "personal-assistants.state.queued") : null;
    return (
      <div className="my-1.5" data-pa-inline={r.id} data-pa-inline-kind={view.kind} data-pa-inline-by={view.by ?? undefined}>
        <div className="flex min-w-0 items-center gap-1.5 text-meta/[inherit] text-muted">
          {icon}
          <span className="shrink-0">{head}</span>
          {state && <span className="shrink-0 text-subtle">· {state}</span>}
          <span className={`min-w-0 truncate text-subtle ${view.kind === "replaced" ? "line-through" : ""}`} title={r.outcome}>· {r.outcome.split("\n")[0]}</span>
          {view.kind === "sent" && cancellable(r) && (
            <ArmedButton shape={btnShape({ size: "sm" })} idle={btnFace({ variant: "ghost" })} hint={t("personal-assistants.inline.withdrawHint")} disabled={busy} onConfirm={() => void cancel()} testId="pa-inline-withdraw">
              <Undo2 size={12} aria-hidden />{t("personal-assistants.inline.withdraw")}
            </ArmedButton>
          )}
        </div>
        {noteLine}
      </div>
    );
  }

  if (hiddenNow) return null;
  const seat = director(r.director.sessionId);
  const long = r.outcome.split("\n").length > FOLD_LINES || r.outcome.length > FOLD_LINES * 60;
  const autoOffered = !!host?.featureSet?.has(PA_SCOPE_RULES_FEATURE) && !!assistant;
  return (
    <div className="my-2 max-w-[44rem] rounded-xl border border-border bg-surface px-3 py-2.5" data-pa-inline={r.id} data-pa-inline-kind="waiting">
      <div className="flex min-w-0 items-center gap-1.5 text-meta/[inherit] text-muted" data-pa-inline-to="">
        <Send size={12} className="shrink-0" aria-hidden />
        <span className="min-w-0 truncate">{seat && r.director.sessionId ? tNodes(t, "personal-assistants.inline.to", { name: <AgentLink id={r.director.sessionId} name={seat}>{seat}</AgentLink>, project }) : t("personal-assistants.inline.toNone", { project })}</span>
      </div>
      <div className="mt-1.5 text-ui/[inherit] break-words whitespace-pre-wrap" data-pa-inline-outcome=""
        style={long && !open ? { maxHeight: `${FOLD_LINES}lh`, overflow: "hidden", maskImage: "linear-gradient(black calc(100% - 1.2lh), transparent)" } : undefined}>
        {r.outcome}
      </div>
      {long && <button type="button" className="mt-0.5 text-meta/[inherit] text-muted hover:text-foreground" aria-expanded={open} onClick={() => setOpen(!open)} data-pa-inline-more="">{t(open ? "personal-assistants.inline.less" : "personal-assistants.inline.more")}</button>}
      {r.constraints && <div className="mt-1 line-clamp-2 text-meta/[inherit] text-muted">{r.constraints}</div>}
      {noteLine}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button type="button" className={btn({ variant: "primary", size: "sm" })} disabled={busy || !seat} onClick={() => void send()} data-pa-inline-send="">
          <Send size={12} aria-hidden />{t("personal-assistants.inline.send")}
        </button>
        {assistant && (
          <button type="button" className={btn({ variant: "secondary", size: "sm" })} disabled={busy} data-tip={t("personal-assistants.shelf.editHint")} onClick={() => askAssistant(hostId, assistant, reviseText(t("personal-assistants.shelf.editPrompt"), r))} data-pa-inline-edit="">
            <PencilLine size={12} aria-hidden />{t("personal-assistants.inline.edit")}
          </button>
        )}
        <button type="button" className={btn({ variant: "ghost", size: "sm" })} disabled={busy} onClick={cancelDraft} data-testid="pa-inline-cancel">
          {t("personal-assistants.inline.cancel")}
        </button>
        <span className="flex-1" />
        {autoOffered && (
          <label className="flex cursor-pointer items-center gap-1.5 text-meta/[inherit] text-muted" data-tip={t("personal-assistants.inline.autoHint", { project })} data-pa-inline-auto="">
            <input type="checkbox" className="accent-[var(--accent)]" checked={auto} disabled={busy} onChange={(e) => setAuto(e.target.checked)} />
            {t("personal-assistants.inline.auto")}
          </label>
        )}
      </div>
    </div>
  );
}
