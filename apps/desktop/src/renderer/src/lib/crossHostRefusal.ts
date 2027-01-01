// Where a refused cross-host call's settings are (components/CrossHostRefusal): which host's record to open. The other
// host is identified by the instance id in the call's own receipt (`crossHost.peer.instanceId`, cutex r337: the
// refusal carries it), never by the label the agent typed — a label can be renamed and reused for another host
// (Astra review 2026-12-16 §1). Without that id nothing is guessed: the sender's list opens, said so on the button.
// The receiving host decides 留言 / 唤醒 / 委托 for the sender: when this desktop manages it (connected, its access read
// and full), its record of the sender opens there; otherwise the sender's record of it.
import { asCrossHost, type CrossHost, type ReceiptBlocker } from "../../../shared/crossHost";
import type { PeerFocusRow } from "./peerLinksNav";
import { hostAccessRead } from "./hostAccess";
import { hostDaemonsOf } from "./hostDaemons";
import { hostApi } from "./hostLists";
import { hostDaemon } from "./hostScope";
import { peerHostIn } from "./crossHost";
import { useApp } from "../store";

export interface PeerLinksTarget {
  /** The host whose records open. */
  hostId: string;
  /** The record to open there (null: the list). */
  peerId: string | null;
}

/** Where the button leads: the receiver's record of the sender, the sender's record of the receiver, or the sender's list. */
export type RefusalSide = "receiver" | "sender" | "senderList";

/** The receiving host's instance id from a refused call's returned text (its outbound `crossHost` receipt), else null. */
export function refusalPeerInstance(text: string | null | undefined): string | null {
  return refusalReceipt(text)?.peer.instanceId ?? null;
}

/** cutex R6: the setting that stopped the call (`crossHost.receipt.blocker`), else null (an older host: nothing guessed). */
export function refusalBlocker(text: string | null | undefined): ReceiptBlocker | null {
  return refusalReceipt(text)?.receipt.blocker ?? null;
}

/** The details row a blocker's switch is (null: a switch this desktop has no row for). */
export function blockerRow(sw: string): PeerFocusRow | null {
  if (sw === "inbound.review") return "review";
  if (sw === "inbound.assumedCaps" || sw.startsWith("inbound.assumedCaps.")) return "caps";
  if (sw === "inbound.tellWake" || sw === "inbound.tellWakesPerHour") return "wake";
  if (sw === "inbound.accept") return "accept";
  if (sw === "inbound.exports") return "exports";
  return null;
}

/** The call's own outbound receipt from its returned text (at any depth of the error envelope), else null. */
export function refusalReceipt(text: string | null | undefined): CrossHost | null {
  if (!text) return null;
  const start = text.indexOf("{");
  if (start < 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start));
  } catch {
    return null;
  }
  // The receipt sits at any depth of the error envelope; the first valid outbound one is the call's.
  const seen: unknown[] = [parsed];
  for (let i = 0; i < seen.length && i < 200; i++) {
    const v = seen[i];
    if (!v || typeof v !== "object") continue;
    const ch = (v as { crossHost?: unknown }).crossHost;
    const receipt = ch !== undefined ? asCrossHost(ch) : null;
    if (receipt?.direction === "outbound") return receipt;
    seen.push(...Object.values(v as Record<string, unknown>));
  }
  return null;
}

/** Pure: the receiving host's record of the sender when it can be managed here, else the sender's record of it. */
export function refusalTarget(sender: { hostId: string; instanceId: string | null }, peerId: string | null, receiver: { hostId: string; manageable: boolean } | null, receiverSide: boolean): PeerLinksTarget & { side: RefusalSide } {
  if (receiverSide && receiver?.manageable && sender.instanceId) return { hostId: receiver.hostId, peerId: sender.instanceId, side: "receiver" };
  return { hostId: sender.hostId, peerId, side: peerId ? "sender" : "senderList" };
}

function now() {
  const s = useApp.getState();
  return { hosts: s.hosts, daemon: s.daemon, byHost: hostDaemonsOf(s.byHost) };
}
const instanceOf = (hostId: string) => {
  const d = hostDaemon(now(), hostId);
  return d?.kind === "connected" ? d.instanceId ?? null : null;
};

/** Synchronously, from what is known now: which side the button opens (its label says so). */
export function refusalSide(senderHostId: string, peerInstance: string | null, receiverSide: boolean): PeerLinksTarget & { side: RefusalSide } {
  const receiverHost = peerInstance ? peerHostIn(now(), peerInstance) : null;
  // Managed only when this desktop's access there has been read and is the owner's (unread is not proof).
  const access = receiverHost ? hostAccessRead(receiverHost.hostId) : null;
  const receiver = receiverHost ? { hostId: receiverHost.hostId, manageable: !!access?.isOwner } : null;
  return refusalTarget({ hostId: senderHostId, instanceId: instanceOf(senderHostId) }, peerInstance, receiver, receiverSide);
}

/**
 * On click: the planned side, checked again after reading the sender's records (the record still exists; both hosts
 * are still the same instances). A failed check opens the sender's list.
 */
export async function crossHostTarget(senderHostId: string, peerInstance: string | null, receiverSide: boolean): Promise<PeerLinksTarget & { side: RefusalSide }> {
  const plan = refusalSide(senderHostId, peerInstance, receiverSide);
  if (!peerInstance) return plan;
  const senderBefore = instanceOf(senderHostId);
  let known = false;
  try {
    const list = await hostApi(senderHostId).peers();
    known = !!list?.peers.some((p) => p.id === peerInstance);
  } catch {
    known = false;
  }
  const list = { hostId: senderHostId, peerId: null, side: "senderList" as const };
  if (instanceOf(senderHostId) !== senderBefore) return list;
  // Both ways after the read (Astra review of 80a4a7280): access to the receiver may have been gained or lost meanwhile.
  const again = refusalSide(senderHostId, peerInstance, receiverSide);
  if (again.side === "receiver") return again;
  return known ? { hostId: senderHostId, peerId: peerInstance, side: "sender" } : list;
}

/**
 * On click (Astra review of 1cf90b351 §1): opens only what the button promised. The target is checked again after the
 * reads; when it is no longer the promised host and record (access gained or lost, the record gone, a host replaced),
 * nothing opens — `ok: false` with where it would lead now, for a button that says so.
 */
export async function confirmRefusalTarget(senderHostId: string, peerInstance: string | null, receiverSide: boolean, promised: PeerLinksTarget & { side: RefusalSide }): Promise<{ ok: boolean; target: PeerLinksTarget & { side: RefusalSide } }> {
  const target = await crossHostTarget(senderHostId, peerInstance, receiverSide);
  return { ok: target.side === promised.side && target.hostId === promised.hostId && target.peerId === promised.peerId, target };
}
