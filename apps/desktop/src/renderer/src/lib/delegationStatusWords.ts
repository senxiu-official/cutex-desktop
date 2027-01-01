// A delegation status in words (lib/delegations DelegationStatus): `delegation.status.<key>`, with the code of a value
// this app does not know on the line (owner 2026-12-06). Its own file: tests that mock lib/delegationsView keep it.
// r357: a paused continuation whose host sends the stall facts reads in plain words (「75 分钟没有进展，已暂停」).
import type { MessageKey } from "../i18n";
import { continuationFacts } from "../../../shared/continuationFacts";
import { pausedStory } from "./continuationStory";
import { STALL_WAKES } from "./continuationWait";
import type { DelegationStatus } from "./delegations";
import { withCode } from "./unknownCode";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** A status's words, with the code of a value this app does not know on the line (DelegationStatus.code). */
export function statusWords(t: T, status: DelegationStatus, name: string, now: number = Date.now()): string {
  const story = pausedWords(t, status, now);
  if (story) return story;
  const words = t(`delegation.status.${status.key}` as MessageKey, { name, n: status.n ?? "", host: status.host ?? "" });
  return status.code ? withCode(t, words, status.code) : words;
}

function pausedWords(t: T, status: DelegationStatus, now: number): string | null {
  if (status.key !== "continuationPausedStall" && status.key !== "continuationPaused") return null;
  const facts = status.cont ? continuationFacts(status.cont) : null;
  if (!facts) return null;
  const story = pausedStory(t as never, facts, now, status.n ?? STALL_WAKES);
  return [story.short, story.notice].filter(Boolean).join(" · ");
}
