// What a reasoning item shows (DESIGN §4.14): the full reasoning when the model gives it, else its
// summaries, else nothing (the turn's live line then just says 推理中). Pure.
import type { TimelineEntry } from "./timeline";

export type ReasoningEntry = Extract<TimelineEntry, { kind: "reasoning" }>;

export interface ReasoningText {
  source: "content" | "summary";
  text: string;
}

const joined = (parts: string[]) =>
  parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join("\n\n");

/** Full reasoning (`content`) wins over summaries; null when neither has text. */
export function reasoningText(entry: ReasoningEntry): ReasoningText | null {
  const content = joined(entry.content);
  if (content) return { source: "content", text: content };
  const summary = joined(entry.summary);
  return summary ? { source: "summary", text: summary } : null;
}

const plain = (line: string) =>
  line
    .replace(/^#+\s*/, "")
    .replace(/\*\*|__|`/g, "")
    .trim();

/**
 * One line previewing live reasoning: full reasoning's current paragraph, or the title (first line)
 * of the latest summary part; markdown markers stripped. Null when there is no text yet.
 */
export function reasoningPreview(entry: ReasoningEntry | null): string | null {
  if (!entry) return null;
  const content = entry.content.join("").split("\n").map(plain).filter(Boolean);
  if (content.length) return content[content.length - 1]!;
  const parts = entry.summary.filter((p) => p.trim());
  const latest = parts[parts.length - 1];
  return latest ? (latest.split("\n").map(plain).find(Boolean) ?? null) : null;
}

/** The last line of what the row would show (full reasoning or summaries), markdown stripped: the
 *  collapsed row's one-line preview, updating as GLM-style streams flush. Null without text. */
export function reasoningLastLine(entry: ReasoningEntry): string | null {
  const body = reasoningText(entry);
  if (!body) return null;
  const lines = body.text.split("\n").map(plain).filter(Boolean);
  return lines.length ? lines[lines.length - 1]! : null;
}


/** Below this a single summary part is too short to tell a repeat from different thinking (`Yes` / `Yesterday`). */
export const REPEAT_MIN_CHARS = 80;

const summaryParts = (entry: ReasoningEntry) => entry.summary.map((p) => p.trim()).filter(Boolean);

/** `earlier` is substantial enough to be recognised in a later item: two whole parts or more, or one long part. */
const substantial = (parts: string[]) => parts.length >= 2 || (parts[0]?.length ?? 0) >= REPEAT_MIN_CHARS;

/** `later` repeats every part of `earlier` and may go on: each earlier part is the later part at the same index (the
 *  last one may also grow, when it is long). */
function repeats(earlier: string[], later: string[]): boolean {
  if (!substantial(earlier) || later.length < earlier.length) return false;
  return earlier.every((part, i) => part === later[i] || (i === earlier.length - 1 && part.length >= REPEAT_MIN_CHARS && later[i]!.startsWith(part)));
}

/** `partial` (still streaming) has so far only said what `whole` said: its parts are whole's, the last one cut short. */
function catchingUp(partial: string[], whole: string[]): boolean {
  if (!substantial(whole) || !partial.length || partial.length > whole.length) return false;
  return partial.every((part, i) => (i < partial.length - 1 ? part === whole[i] : whole[i]!.startsWith(part)));
}

/**
 * A reasoning summary sent again under another item id shows as one block (owner 2026-12-20, 侧聊: three 思考 blocks,
 * each the one before plus one more part; the Claude adapter gives repeated callbacks of one message new item ids).
 * Within a turn, with nothing but reasoning between them, a summary item that repeats every part of the one before
 * (two whole parts or more, or one part of REPEAT_MIN_CHARS) and may add more replaces it in place: the block keeps
 * the first item's id (its key, so a 思考 the owner opened stays open) and shows the latest item's text and state.
 * A newer item still streaming what the block already says is left out until it says more. The block's 思考 · N 秒
 * runs from the first item's start (the whole thinking, not the last callback). The merged entry is the same object
 * while its parts are (mergedEntry), so a finished work group's memo holds through later stream updates. Full reasoning
 * (`content`), short parts and anything that differs stay separate blocks. One pass; main conversation
 * (lib/workGroups) and side chats use it.
 */
/** Merged entries by the latest item: reused while the block's id and start are the same (lib/workGroups memo). */
const merged = new WeakMap<object, TimelineEntry>();

function mergedEntry<T extends TimelineEntry>(entry: T, id: string, startedAt: number | null): T {
  const was = merged.get(entry) as (T & { startedAt: number | null }) | undefined;
  if (was && was.id === id && was.startedAt === startedAt) return was;
  const next = { ...entry, id, startedAt } as T;
  merged.set(entry, next);
  return next;
}

export function mergeRepeatedReasoning<T extends TimelineEntry>(entries: readonly T[]): T[] {
  const out: T[] = [];
  let block: { at: number; id: string; turnId: string; parts: string[]; startedAt: number | null } | null = null;
  for (const entry of entries) {
    if (entry.kind !== "reasoning") {
      out.push(entry);
      block = null;
      continue;
    }
    const text = reasoningText(entry);
    if (!text) {
      out.push(entry); // no block (its consumers leave it out); it does not end a run of reasoning
      continue;
    }
    const parts = text.source === "summary" ? summaryParts(entry) : null;
    if (block && parts && block.turnId === entry.turnId) {
      if (repeats(block.parts, parts)) {
        out[block.at] = mergedEntry(entry, block.id, block.startedAt ?? entry.startedAt);
        block.parts = parts;
        continue;
      }
      if (entry.streaming && catchingUp(parts, block.parts)) continue;
    }
    out.push(entry);
    block = parts ? { at: out.length - 1, id: entry.id, turnId: entry.turnId, parts, startedAt: entry.startedAt } : null;
  }
  return out;
}
