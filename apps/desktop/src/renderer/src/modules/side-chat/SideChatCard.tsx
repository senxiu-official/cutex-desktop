import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { useModulePref } from "../react";
import type { SideBodyProps } from "../slots";
import { forkInput, initSide, reopenParams, sideStart, takeSideCarried, takeSideDraft, takeSideQuote, takeSideText, takeSideTurn, type SideParams, type SideState } from "./cardState";
import { turnReplyText, useTurnLabel } from "./hooks";
import { abandonSideOpen, closeSideInstance, isSideGone, loadSide, openSideChat, setSideCarry, setSideDraft, setSidePrevious, setSideQuote, showSide, sideKey, useSides } from "./state";
import { SideChatBody } from "./SideChatBody";
import { SideArchiveButton, SideArchiveView } from "./SideArchiveView";
import { sideArchived, type SideEndReason } from "./archive";
import { useModuleHostGate } from "../../lib/hostGatingView";
import { sideErrorText } from "./errors";

/** A host without side-chat routes (older cutex): a calm notice, no calls. */
export function SideChatCard(props: SideBodyProps<SideState>) {
  const { t } = useI18n();
  const gate = useModuleHostGate("side-chat", props.hostId);
  if (props.hostId && !gate.ok) return <p data-side-unsupported className="p-4 text-xs text-subtle">{t(gate.waiting ? "side-chat.loading" : "side-chat.unsupportedHost")}</p>;
  return <SideChatCardBody {...props} />;
}

/** Cards whose automatic take-over (a lost side chat) waits for a read of its replacement to answer (by instance id). */
const unconfirmed = new Set<string>();

/** A whole turn quoted into an open side chat is cut to this (its start; the turn link goes back to all of it). */
const TURN_QUOTE_LIMIT = 8_000;

/**
 * One side chat per agent (direction B, owner 2026-12-22), never 「关了重开」: a request from another turn goes into the open
 * one (改为从 … 另开 when the owner wants that start instead, no confirm); a side chat its host lost (a runtime or daemon
 * restart) is taken over by a new one at once, the earlier one shown above it; every ended one stays read-only for this
 * run under 「之前的 (N)」 (archive.ts).
 */
function SideChatCardBody(props: SideBodyProps<SideState>) {
  const { instance, hostId, sessionId, setState, visible, revealed } = props;
  const { t } = useI18n();
  const [scope] = useModulePref("side-chat", "forkScope", "all");
  const [model] = useModulePref("side-chat", "model", "");
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [retry, setRetry] = useState(0);
  const [reopening, setReopening] = useState(false);
  // 取消 while opening: the card stops waiting and reads 已结束 (state.ts abandonSideOpen).
  const [abandoned, setAbandoned] = useState(false);
  /** An earlier side chat looked at again (its chat id). */
  const [viewing, setViewing] = useState<string | null>(null);
  /** The request whose text / quote / turn went into the open side chat (the line above says so). */
  const [placedFor, setPlacedFor] = useState<string | null>(null);
  const { chatId, start, request } = instance.state;
  const params = sideStart(request ?? start);
  const view = useSides(s => hostId && chatId ? s.views[sideKey(hostId, chatId)] : undefined);
  const oldLabel = useTurnLabel(hostId ?? "", sessionId ?? "", view?.chat.anchorTurnId ?? view?.chat.forkedThroughTurnId);
  const newLabel = useTurnLabel(hostId ?? "", sessionId ?? "", params.turnId);
  /** Ended here (结束, 另开, ×) or closed: never taken over as lost, also when its host has forgotten it (review P1-2). */
  const ownEnd = !!view?.retired || view?.chat.status === "closed";
  /** Its host lost it (a runtime / daemon restart): taken over by a new one (below). */
  const lost = (gone || view?.chat.status === "stale") && !ownEnd;
  /** Ended on purpose (结束 / 取消): 新开 is the owner's call. */
  const ended = abandoned || ownEnd;
  const differs = !!params.turnId && !!view && params.turnId !== (view.chat.anchorTurnId ?? view.chat.forkedThroughTurnId);
  useEffect(() => {
    if (!visible || !hostId || !sessionId || abandoned) return;
    let disposed = false;
    setError(null); setGone(false);
    // Only this card's current side chat, read and taken while this effect lives and found alive, confirms it: a later
    // loss may be taken over again (below). A late read of the lost one, or a stale answer, does not (review dfb805ccb P1-2).
    const task = chatId ? loadSide(hostId, sessionId, chatId).then(ok => { if (ok && !disposed) unconfirmed.delete(instance.id); }) : openSideChat(instance.id, hostId, sessionId, forkInput(sideStart(start), String(scope), String(model)), sideStart(start).text ?? "").then(id => {
      takeSideText(start);
      const quote = takeSideQuote(start); if (quote) setSideQuote(hostId, id, quote);
      const draft = takeSideDraft(start); if (draft.trim()) setSideDraft(hostId, id, draft);
      const { after, carry } = takeSideCarried(start);
      if (after) setSidePrevious(hostId, id, after);
      if (carry) setSideCarry(hostId, id, { chatId: carry });
      if (!disposed) setState({ chatId: id, ...(start ? { request: start } : {}) });
    });
    void task.catch(e => { if (!disposed) { setGone(isSideGone(e)); setError(e instanceof Error ? e.message : String(e)); } });
    return () => { disposed = true; };
  }, [instance.id, hostId, sessionId, chatId, start, visible, retry, abandoned]);
  useEffect(() => {
    if (!visible || !hostId || !chatId) return;
    return showSide(hostId, chatId);
  }, [hostId, chatId, visible]);
  // A new 解释这段 / 批注追问 / 从这个回合开 for this open side chat: taken once its view is here and no message is pending
  // (the composer and quote are locked then); until then the request waits, it is not dropped (review 2026-11-25 P2-2).
  const hasView = !!view;
  const pending = !!view?.pendingMessage;
  useEffect(() => {
    if (!visible || !hostId || !sessionId || !chatId || !hasView || pending) return;
    let placed = false;
    // What kind of request it is, decided before its own text / quote / note are taken (review 1d81cf45b P1-3).
    const bareTurn = takeSideTurn(request);
    const text = takeSideText(request); if (text.trim()) { setSideDraft(hostId, chatId, text); placed = true; }
    const quote = takeSideQuote(request); if (quote) { setSideQuote(hostId, chatId, quote); placed = true; }
    const draft = takeSideDraft(request); if (draft.trim()) setSideDraft(hostId, chatId, draft);
    // 从这个回合开侧边对话 from another turn: that turn's reply goes in as a quote (direction B), the start stays.
    const turn = differs ? bareTurn : null;
    const reply = turn ? turnReplyText(hostId, sessionId, turn) : null;
    if (turn && reply) {
      setSideQuote(hostId, chatId, { text: reply.length > TURN_QUOTE_LIMIT ? `${reply.slice(0, TURN_QUOTE_LIMIT)}…` : reply, turnId: turn, wholeTurn: true });
      placed = true;
    }
    if (placed && request) setPlacedFor(request);
  }, [hostId, sessionId, chatId, visible, request, hasView, pending, differs]);
  /**
   * A new side chat in place of this one, which ends (its host keeps nothing; archive.ts keeps it read-only): `reopened`
   * from the request's turn (另开), `restarted` from the lost one's own start with it shown above, `ended` (新开) fresh.
   * What the owner was writing comes along. `carry`: an earlier side chat to send along (带上这段内容 with none open).
   */
  const reopen = async (reason: SideEndReason, carry?: string) => {
    if (!hostId || !sessionId || reopening) return;
    setReopening(true);
    // Read before closing: closing clears the old side chat's quote and note.
    const old = view;
    const carried = old ? { quote: old.quote ?? old.pendingMessage?.quote ?? null, draft: old.draft || old.pendingMessage?.draft || "", carry: carry ?? old.carry?.chatId ?? null } : carry ? { carry } : null;
    try {
      if (await closeSideInstance(instance.id, hostId, sessionId, chatId, reason)) {
        setGone(false); setError(null); setAbandoned(false); setPlacedFor(null); setViewing(null);
        let base: SideParams = params;
        if (reason === "restarted") {
          const was = old?.chat;
          base = { ...(was?.anchorTurnId ? { turnId: was.anchorTurnId } : {}), ...(was?.lastTurnId ? { lastTurnId: was.lastTurnId } : {}) };
        } else if (reason === "ended") base = {};
        const next = reopenParams(base, carried);
        if (reason === "restarted" && old && sideArchived(hostId, sessionId, old.chat.id)) next.after = old.chat.id;
        setState(initSide(next, null));
      }
    } finally { setReopening(false); }
  };
  // Lost to its host: a new side chat takes over at once — one automatic take-over until a read of the new one answers
  // (review 1d81cf45b P1-2: a replacement lost again does not open another, and another). Then the card offers it.
  const lostKey = lost ? chatId ?? "" : null;
  useEffect(() => {
    if (!visible || lostKey === null || unconfirmed.has(instance.id)) return;
    unconfirmed.add(instance.id);
    void reopen("restarted");
  }, [visible, lostKey]);
  if (!hostId || !sessionId) return <p className="p-4 text-sm text-muted">{t("side-chat.missingSession")}</p>;
  const live = !!chatId && !!view && !ended && !lost;
  if (viewing) {
    const carryInto = live ? () => { setSideCarry(hostId, chatId!, { chatId: viewing }); setViewing(null); } : () => void reopen("ended", viewing);
    // Already sent along in the open side chat: not again (review P2-1).
    const sent = live && !!view?.carriedIds?.includes(viewing);
    return <SideArchiveView hostId={hostId} sessionId={sessionId} chatId={viewing} onBack={() => setViewing(null)}
      onCarry={reopening || sent || (live && pending) ? null : carryInto} carryLabel={t(sent ? "side-chat.carried" : live ? "side-chat.carryThis" : "side-chat.newWithThis")} />;
  }
  const earlier = <SideArchiveButton hostId={hostId} sessionId={sessionId} onPick={setViewing} />;
  const cancelOpen = () => { abandonSideOpen(instance.id); setAbandoned(true); setError(null); };
  const cancel = <button data-side-cancel-open="" className="ml-2 text-xs text-danger hover:underline" onClick={cancelOpen}>{t("side-chat.cancelOpen")}</button>;
  if (ended || (lost && unconfirmed.has(instance.id) && !reopening)) {
    // A lost one the automatic take-over could not replace: 新开 tries again from its start, by hand.
    return <div data-side-ended={lost ? "lost" : "ended"} className="flex items-center gap-2 p-4 text-sm text-muted">
      <span>{t("side-chat.ended")} · <button className="text-accent hover:underline" disabled={reopening} onClick={() => void reopen(lost ? "restarted" : "ended")}>{t("side-chat.new")}</button></span>
      <span className="ml-auto text-xs">{earlier}</span>
    </div>;
  }
  if (lost) return <p data-side-taking-over="" className="flex items-center gap-2 p-4 text-sm text-muted"><Icon name="loading" className="animate-spin" />{t("side-chat.takingOver")}</p>;
  return <div className="flex h-full min-h-0 flex-col">
    {differs && <div data-side-moved="" className="flex min-w-0 items-center gap-2 border-b border-border px-4 py-1.5 text-xs text-muted">
      <Icon name="quote" size="xs" className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{placedFor === request ? (newLabel ? t("side-chat.placed", { turn: newLabel }) : t("side-chat.placedThis")) : t("side-chat.existingAnchor", { turn: oldLabel ?? t("side-chat.turnEarlier") })}</span>
      <button type="button" data-side-open-apart="" data-tip={t("side-chat.openApartHint")} className="shrink-0 text-accent hover:underline disabled:opacity-40" disabled={reopening} onClick={() => void reopen("reopened")}>{newLabel ? t("side-chat.openApart", { turn: newLabel }) : t("side-chat.openApartThis")}</button>
    </div>}
    {error && <p role="alert" className="p-4 text-xs text-danger">{sideErrorText(error, t)} <button className="underline" onClick={() => setRetry(n => n + 1)}>{t("side-chat.retry")}</button>{!chatId && cancel}</p>}
    {chatId ? <SideChatBody hostId={hostId} sessionId={sessionId} chatId={chatId} visible={visible} revealed={revealed} headerExtra={earlier} /> : !error && <p data-side-opening="" className="flex items-center p-4 text-sm text-muted">{t("side-chat.loading")}{cancel}</p>}
  </div>;
}
