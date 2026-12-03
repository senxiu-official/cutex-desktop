// owner-attachment-forward-v1 on the desktop (shared parsing: @cutex-desktop/cutex-client/attachmentRefs). cutex has no
// read of a forwarded reference's bytes: a forwarded image shows the owner's original when its message is loaded here
// (the forwarding Director's conversation on the same host), else a tile with its type and size.
import type { MessageImage } from "../../../shared/input";
import { ATTACHMENT_FORWARD_FEATURE } from "@cutex-desktop/cutex-client/attachmentRefs";
import { viewKey } from "./viewKey";
import type { TimelineState } from "./timeline";

export { ATTACHMENT_FORWARD_FEATURE };

export interface SessionsSource {
  sessions: Record<string, { timeline: TimelineState } | undefined>;
}

function inTimeline(timeline: TimelineState | undefined, ref: string): MessageImage | null {
  if (!timeline) return null;
  for (const entry of timeline.entries.values()) {
    if (entry.kind !== "user" || !entry.images) continue;
    const hit = entry.images.find((img) => img.attachmentRef === ref);
    if (hit) return hit;
  }
  return null;
}

/** The owner's image `ref` from a conversation loaded here: `sessionId`'s first (the source), then any on `hostId`. */
export function findOwnerImage(s: SessionsSource, hostId: string, ref: string, sessionId?: string | null): MessageImage | null {
  const prefix = `${hostId}\n`;
  const source = sessionId ? viewKey(hostId, sessionId) : null;
  const views = Object.entries(s.sessions).filter(([key]) => key.startsWith(prefix));
  views.sort(([a], [b]) => Number(b === source) - Number(a === source));
  for (const [, view] of views) {
    const hit = inTimeline(view?.timeline, ref);
    if (hit) return hit;
  }
  return null;
}

/** "image/png" · 2.1 KB (what a tile without a preview says). */
export function attachmentFacts(mime: string | null | undefined, size: number | null | undefined): string {
  const kind = mime?.startsWith("image/") ? mime.slice(6).toUpperCase() : mime ?? "";
  const bytes = typeof size === "number" && size > 0 ? (size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`) : "";
  return [kind, bytes].filter(Boolean).join(" · ");
}
