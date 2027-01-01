// 时间线条目全览: every case, and the timeline a case draws (the page and test/timelineGallery share both).
import { timelineFromThreadRead, type TimelineState } from "../../lib/timeline";
import type { GalleryCase, GalleryIds } from "./types";
import { CORE_CASES } from "./cases/core";
import { CUTEX_CASES } from "./cases/cutex";
import { RECEIVED_CASES } from "./cases/received";
import { MODULE_CASES } from "./cases/modules";
import { PA_ATTENTION_CASES } from "./cases/paAttention";
import { CUTEX_TOOL_CASES } from "./cases/cutexTools";
import { PA_CHAT_TIME_CASES } from "./cases/paChatTime";
import { SESSION_CASES } from "./cases/session";

export const GALLERY_CASES: readonly GalleryCase[] = [...CORE_CASES, ...CUTEX_CASES, ...CUTEX_TOOL_CASES, ...RECEIVED_CASES, ...MODULE_CASES, ...PA_ATTENTION_CASES, ...PA_CHAT_TIME_CASES, ...SESSION_CASES];

export const GALLERY_GROUPS: readonly GalleryCase["group"][] = ["core", "cutex", "received", "module", "session"];

/** A fixed clock for the cases (their times read the same on every export). */
export const GALLERY_NOW_S = 1796000000;

/** The case's one-turn thread as the host would read it, then its live-only entries. */
export function galleryTimeline(c: GalleryCase, ids: GalleryIds): TimelineState {
  if (c.turns) {
    const now = Math.round(Date.now() / 1000);
    const turns = c.turns.map((x, i) => {
      const status = x.status ?? "completed";
      return { id: `${ids.turnId}-${i}`, status, startedAt: now - x.startedAgoS, completedAt: status === "inProgress" ? null : now - x.startedAgoS + x.workedS, error: null, items: x.items };
    });
    const state = timelineFromThreadRead({ thread: { id: `thread-${ids.sessionId}`, turns } });
    c.live?.(state, ids);
    return state;
  }
  const status = c.turnStatus ?? "completed";
  // A running turn's live line counts from its start against the real clock: it started a moment ago.
  const startedAt = status === "inProgress" ? Math.round(Date.now() / 1000) - 40 : GALLERY_NOW_S - 60;
  const turn = { id: ids.turnId, status, startedAt, completedAt: status === "inProgress" ? null : GALLERY_NOW_S - 20, error: c.turnError ?? null, items: c.items ?? [] };
  const state = timelineFromThreadRead({ thread: { id: `thread-${ids.sessionId}`, turns: [turn] } });
  c.live?.(state, ids);
  return state;
}
