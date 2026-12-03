// Store bindings of lib/attachmentRefs (kept apart so the lookup stays pure).
import { useEffect, useState } from "react";
import { ATTACHMENT_HISTORY_READ_FEATURE } from "@cutex-desktop/cutex-client/attachmentRefs";
import { featuresOf, useApp } from "../store";
import { useMediaAuthority } from "./historyMedia";
import { readReceivedImage } from "./receivedImages";
import { ATTACHMENT_FORWARD_FEATURE, findOwnerImage } from "./attachmentRefs";
import type { MessageImage } from "../../../shared/input";

export function useOwnerImage(hostId: string | null | undefined, ref: string, sessionId?: string | null): MessageImage | null {
  return useApp((s) => (hostId ? findOwnerImage(s as unknown as Parameters<typeof findOwnerImage>[0], hostId, ref, sessionId) : null));
}

export function useAttachmentForward(hostId: string | null | undefined): boolean {
  return useApp((s) => !!hostId && featuresOf(s, hostId).has(ATTACHMENT_FORWARD_FEATURE));
}


export function useAttachmentHistoryRead(hostId: string | null | undefined): boolean {
  return useApp((s) => !!hostId && featuresOf(s, hostId).has(ATTACHMENT_HISTORY_READ_FEATURE));
}

/**
 * owner-attachment-history-read-v1: the forwarded image read for its recipient (`recipientSessionId`) when the host
 * offers it and `enabled` (no owner original loaded here). Null while loading, on 404 and without the capability.
 */
export function useReceivedImage(hostId: string | null | undefined, recipientSessionId: string | null | undefined, ref: string, enabled: boolean): MessageImage | null {
  const on = useAttachmentHistoryRead(hostId) && enabled && !!recipientSessionId;
  const authority = useMediaAuthority(on ? hostId : null);
  const key = on ? JSON.stringify([hostId, recipientSessionId, ref, authority]) : null;
  const [state, setState] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!key || !hostId || !recipientSessionId) return;
    let live = true;
    void readReceivedImage(hostId, recipientSessionId, ref).then((url) => { if (live) setState({ key, url }); });
    return () => { live = false; };
  }, [key, hostId, recipientSessionId, ref]);
  return key && state?.key === key && state.url ? { kind: "url", url: state.url, attachmentRef: ref } : null;
}
