// Under a refused cross-host or assistant call (owner 2026-12-16, multi-host study v2 + Astra reviews): where to look,
// from the shared meaning (cutex-client toolRows toolErrorRoute). The sentence above already says what happened; this
// adds the one step that can follow, or says there is none.
// - receiverPolicy: the receiving host decides. When this desktop manages it, open its record of the sender there;
//   otherwise the sender's record of it, saying the other host's owner decides.
// - senderPeers: the sender's record of that host.
// - Both find the other host by the instance id in the call's receipt (lib/crossHostRefusal), never by the label the
//   agent typed; without one the button opens the sender's list and says so. The label names which side opens.
// - assistantContacts: the channel needs a personal assistant's own request. Only when the sending agent is an
//   assistant is there a page to open (its 联络); otherwise a sentence only.
// - wakeNeedsReview: not sent because the receiver reviews this host's work (an older receiver only says reason=review:
//   that may be 每次都审批 or a target above the trusted ceiling, so the sentence names neither). A note or a delegation
//   instead, or the receiver's 审批 setting (owner 2026-12-26: the setting was dozens of clicks away).
// - cutex R6 `crossHost.receipt.blocker` {side, host, switch}: the line names the switch and the button lands on its row;
//   without it nothing is inferred (the older behaviour).
import { useState, useSyncExternalStore } from "react";
import type { ToolErrorRoute } from "@cutex-desktop/cutex-client/toolRows";
import type { ReceiptBlocker } from "../../../shared/crossHost";
import { useI18n, type MessageKey } from "../i18n";
import { blockerRow, confirmRefusalTarget, refusalSide, type PeerLinksTarget, type RefusalSide } from "../lib/crossHostRefusal";
import type { PeerFocusRow } from "../lib/peerLinksNav";
import { hostAccessStore } from "../lib/hostAccess";
import { openPeerLinks } from "../lib/peerLinksNav";
import { openPaSurface } from "../lib/paOpen";
import { paAgentOf, usePaAgentsVersion } from "../lib/paNames";
import { useHostScope } from "../lib/useHostScope";
import { btn } from "./Button";

const NOTE = "text-caption/[inherit] text-subtle";
/** A blocker's switch by its details row (an unknown switch shows as cutex named it). */
const SWITCH: Record<PeerFocusRow, MessageKey> = {
  limits: "peers.limits.title",
  maxOpenAsks: "peers.policy.maxOpenAsks",
  review: "peers.policy.review",
  caps: "peers.policy.assumedCaps",
  wake: "peers.policy.tellWake",
  accept: "peers.policy.accept",
  exports: "peers.policy.exports",
};
const planKey = (p: PeerLinksTarget & { side: RefusalSide }) => `${p.side}\n${p.hostId}\n${p.peerId ?? ""}`;

export function CrossHostRefusal({ route, hostId, sessionId, hostLabel, peerInstance, blocker = null }: {
  route: ToolErrorRoute;
  /** The sender's host (the conversation's). */
  hostId: string;
  /** The sending agent (the conversation's). */
  sessionId: string | null;
  /** The other host as the agent named it (`name@label`): shown only, never used to find a host. */
  hostLabel: string | null;
  /** The receiving host's instance id from the call's receipt (lib/crossHostRefusal refusalPeerInstance). */
  peerInstance: string | null;
  /** cutex R6: the setting that stopped it (lib/crossHostRefusal refusalBlocker); null on an older host. */
  blocker?: ReceiptBlocker | null;
}) {
  const { t } = useI18n();
  const hosts = useHostScope();
  usePaAgentsVersion((s) => s.version);
  const [busy, setBusy] = useState(false);
  // The label follows access as it is read or changes (the side it names is the side a click opens).
  useSyncExternalStore(hostAccessStore.subscribe, hostAccessStore.get);
  /**
   * Set when a click found the promised side changed: the note says so, and the button names where the click found it
   * leads (`target`) — only while what is known now is what it was then (`from`); a later access change shows live again.
   */
  const [changed, setChanged] = useState<{ target: PeerLinksTarget & { side: RefusalSide }; from: string } | null>(null);
  if (route === "assistantContacts") {
    const pa = sessionId ? paAgentOf(hostId, sessionId) : undefined;
    return (
      <div className="mt-0.5 ml-5 flex flex-wrap items-center gap-1.5" data-cross-host-refusal={route}>
        <span className={NOTE}>{t("crossHostRefusal.assistantOnly")}</span>
        {pa && (
          <button type="button" className={btn({ size: "sm" })} data-cross-host-refusal-open="contacts" onClick={() => openPaSurface("main", { host: hostId, id: pa.assistantId, tab: "contacts" })}>
            {t("crossHostRefusal.assistantContacts", { name: pa.name })}
          </button>
        )}
      </div>
    );
  }
  const receiverSide = blocker ? blocker.side === "destination" : route === "receiverPolicy" || route === "wakeNeedsReview";
  const row: PeerFocusRow | null = blocker ? blockerRow(blocker.switch) : route === "wakeNeedsReview" ? "review" : null;
  const live = refusalSide(hostId, peerInstance, receiverSide);
  const plan = changed && changed.from === planKey(live) ? changed.target : live;
  const other = hostLabel ?? "?";
  const here = hosts.host(hostId)?.label ?? hostId;
  const there = plan.side === "receiver" ? (hosts.host(plan.hostId)?.label ?? other) : other;
  const label = plan.side === "receiver" ? t("crossHostRefusal.openReceiver", { host: there, sender: here })
    : plan.side === "sender" ? t("crossHostRefusal.openSender", { host: other, sender: here })
    : t("crossHostRefusal.openSenderList", { sender: here });
  const open = async () => {
    setBusy(true);
    try {
      // Only what the label promised opens; a changed side is said, with a button for it (never the opposite side silently).
      const r = await confirmRefusalTarget(hostId, peerInstance, receiverSide, plan);
      if (!r.ok) return void setChanged({ target: r.target, from: planKey(refusalSide(hostId, peerInstance, receiverSide)) });
      setChanged(null);
      // The row only on the side whose setting it is (the receiver's record of the sender, or the sender's own).
      const sameSide = r.target.side === "receiver" ? receiverSide : r.target.side === "sender" && blocker?.side === "source";
      if (sameSide && row) openPeerLinks(r.target.hostId, r.target.peerId, row);
      else openPeerLinks(r.target.hostId, r.target.peerId);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-0.5 ml-5 flex flex-wrap items-center gap-1.5" data-cross-host-refusal={route} data-cross-host-refusal-side={plan.side}>
      {route === "wakeNeedsReview" && (
        <>
          <span className={`basis-full ${NOTE}`} data-cross-host-wake-why="">{t("crossHostRefusal.wakeReviewedWhy")}</span>
          <span className={`basis-full ${NOTE}`} data-cross-host-wake-next="">{t("crossHostRefusal.wakeReviewedNext")}</span>
        </>
      )}
      {blocker && (
        <span className={`basis-full ${NOTE}`} data-cross-host-blocker={blocker.switch}>
          {t("crossHostRefusal.blocker", { host: blocker.host || other, setting: (() => { const r = blockerRow(blocker.switch); return r ? t(SWITCH[r]) : blocker.switch; })() })}
        </span>
      )}
      <button type="button" className={btn({ size: "sm" })} disabled={busy} aria-busy={busy || undefined} data-tip={busy ? t("crossHostRefusal.checking") : undefined} onClick={() => void open()}>{label}</button>
      {changed && <span className={NOTE} data-cross-host-refusal-changed="">{t("crossHostRefusal.changed")}</span>}
      {plan.side === "senderList" && <span className={NOTE}>{t("crossHostRefusal.unknownHost")}</span>}
      {plan.side !== "senderList" && receiverSide && plan.side === "sender" && <span className={NOTE}>{t("crossHostRefusal.receiverDecides", { host: other })}</span>}
    </div>
  );
}
