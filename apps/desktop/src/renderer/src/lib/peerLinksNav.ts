// 打开跨主机设置: the one way into a host's cross-host records (Settings → 协作 › 跨主机设置, modules/peers; owner 2026-12-16), optionally
// at one record's details. Other views (个人助理 › 联络's 已暂停, the host page's row, a refused cross-host call) call this
// instead of naming the page, so when the entry moves only this changes.
import { create } from "zustand";
import { useApp } from "../store";
import { setSettingsHost } from "./settingsHost";
import { requestSettingsReveal } from "./settingsSearchView";

/** Anchor of the records list (modules/peers PeersPage, settingsAnchorId). */
export const PEER_LIST_ANCHOR = "peers-list";

/**
 * The last request to open 跨主机设置 (PeersPage consumes each nonce once, on the host it names): the record's details,
 * or the list when `peerId` is null or the host has no such record — an earlier open record never stays.
 */
export const usePeerLinksFocus = create<{ hostId: string | null; peerId: string | null; /** The row of the details to bring into view. */ row?: PeerFocusRow | null; senderSessionId?: string; nonce: number; /** The last nonce a page consumed. */ spent: number }>(() => ({ hostId: null, peerId: null, row: null, nonce: 0, spent: 0 }));

/** A row of one record's details a link may land on (審批, 唤醒, 信任上限: the switches that stop a delegation or a wake). */
export type PeerFocusRow = "limits" | "maxOpenAsks" | "review" | "wake" | "caps" | "accept" | "exports";

/**
 * What a records page on `hostId` with these record ids should open for the pending request: null = nothing to do
 * (no new request, another host's, the list not read yet); else the record, or null for the list.
 */
export function pendingPeerFocus(focus: { hostId: string | null; peerId: string | null; row?: PeerFocusRow | null; nonce: number; spent: number }, hostId: string, ids: readonly string[] | null): { open: string | null; row?: PeerFocusRow } | null {
  if (focus.nonce === focus.spent || focus.hostId !== hostId || !ids) return null;
  const open = focus.peerId && ids.includes(focus.peerId) ? focus.peerId : null;
  return open && focus.row ? { open, row: focus.row } : { open };
}

/** Open 跨主机设置 on `hostId` (the host whose links decide), at `peerId`'s details when given (a peer id = its instance id). */
export function openPeerLinks(hostId: string, peerId: string | null = null, row: PeerFocusRow | null = null, senderSessionId?: string): void {
  setSettingsHost(hostId);
  usePeerLinksFocus.setState((s) => ({ hostId, peerId, row: peerId ? row : null, senderSessionId, nonce: s.nonce + 1 }));
  useApp.getState().openSettings("collab", { sub: "peers" });
  requestSettingsReveal(PEER_LIST_ANCHOR);
}

/** The 跨主机 part of 协作 (我的主机 / 其他主机) on `hostId`: where the host page's row and the nav lead. */
export const CROSS_HOST_PART_ANCHOR = "peers.crossHost";

/** Open 协作 at its 跨主机 part on `hostId`. */
export function openCrossHost(hostId: string): void {
  setSettingsHost(hostId);
  useApp.getState().openSettings("collab", { anchor: CROSS_HOST_PART_ANCHOR });
  requestSettingsReveal(CROSS_HOST_PART_ANCHOR);
}
