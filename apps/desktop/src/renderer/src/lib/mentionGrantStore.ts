// The window's mention grants (cutex-client mentions/grantStore for the rules and the actions): one store over the
// desktop's host APIs, read in components with `useMentionGrants(selector)`.
//
// The desktop's host ids are connection keys (this machine is `local`, shared/hosts LOCAL_HOST_ID): they pick the
// connection only. The bodies of the check, a cross-host preparation and the send name each host by the identity its
// daemon reported when it connected (`/v2/host` `hostId`); r309 refuses a body naming no host as itself (owner
// 2026-12-02 「共享失败（invalidIntent）」). Not connected: no identity, the chip says to refresh and retry.
import { useStore } from "zustand";
import { createMentionGrants, type MentionGrantsState } from "@cutex-desktop/cutex-client/mentions";
import { hostApi } from "./hostLists";
import { hostDaemon } from "./hostScope";
import { useApp } from "../store";

/** The identity cutex knows a connected host by, or null (pure over the store; tests). */
export function grantWireHost(hostId: string): string | null {
  const daemon = hostDaemon(useApp.getState(), hostId);
  return daemon?.kind === "connected" && daemon.hostId ? daemon.hostId : null;
}

const grants = createMentionGrants({ api: (hostId) => hostApi(hostId), wireHost: grantWireHost });

export const useMentionGrants = Object.assign(<T>(selector: (state: MentionGrantsState) => T): T => useStore(grants.store, selector), grants.store);

export const { checkChip, addChip, setChipLevel, pruneChips, clearDraftGrants, restoreDraftGrants, setOffers, setSendFailure, clearSendState, referenceOnly, planGrantSend, noteSent, readReceipt } = grants;
