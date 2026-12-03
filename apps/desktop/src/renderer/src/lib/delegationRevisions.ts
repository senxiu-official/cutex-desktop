// A received delegation as its bubble (owner 2026-11-30): the brief out of the ASK text, and the requester's later
// revisions (v2, v3, …) attached under it.
//
// Until cutex gives revisions a structured field (scheduled r307), a revision is recognised by the system line cutex
// puts first (asks/revisions.rs `header`) — on an agent message from the delegation's own requester only, and only to
// attach it under that delegation (the message's own row stays as it is). Swap `parseDelegationRevision` for the view
// field when it lands.
import { sameId } from "./shortIds";
import { delegationAskRow } from "./delegations";
import type { TimelineEntry, TimelineState } from "./timeline";
import type { AskSummary } from "../../../shared/ipc";

export interface DelegationRevision {
  /** The delegation as the line names it (often the short display id, `delegation-06b200`). */
  askRef: string;
  /** `v2`, `v3`, … (v1 is the brief). */
  id: string;
  supersedes: string | null;
  /** The requester's name as the line gives it. */
  from: string;
  /** What the revision says (without the system lines). */
  text: string;
}

const HEADER = /^\[delegation (\S+) · revision (v\d+)(?: \(supersedes (v\d+)\))?\] from (.+)$/;
// asks/revisions.rs `footer`: the ack hint of current handlers, or the plain note of older ones.
const FOOTER = /\n\((?:Confirm you applied it: delegation_progress\([^\n]*\)\.|This revises the delegation you are handling\.)\)\s*$/;

/** The revision an agent message's text carries, or null. */
export function parseDelegationRevision(text: string): DelegationRevision | null {
  const nl = text.indexOf("\n");
  const first = (nl < 0 ? text : text.slice(0, nl)).trim();
  const m = HEADER.exec(first);
  if (!m) return null;
  const body = nl < 0 ? "" : text.slice(nl + 1);
  return { askRef: m[1]!, id: m[2]!, supersedes: m[3] ?? null, from: m[4]!.trim(), text: body.replace(FOOTER, "").trim() };
}

export interface FoundRevision {
  entryId: string;
  senderId: string;
  revision: DelegationRevision;
}

/** A delegation bubble the timeline shows, whose requester is an agent of this host (the bubble revisions attach to). */
export interface ShownAsk {
  askId: string;
  attempt: number;
  requesterId: string;
}

interface Scan {
  version: number;
  found: FoundRevision[];
  asks: ShownAsk[];
}

// One scan per timeline version (non-text changes): every bubble and row of the conversation reads the same result.
const scans = new WeakMap<TimelineState, Scan>();

function scan(timeline: TimelineState, version: number): Scan {
  const cached = scans.get(timeline);
  if (cached && cached.version === version) return cached;
  const found: FoundRevision[] = [];
  const asks: ShownAsk[] = [];
  for (const entry of timeline.entries?.values() ?? []) {
    const revision = revisionOfEntry(entry);
    if (revision) found.push(revision);
    else if (entry.kind === "received") {
      const row = delegationAskRow(entry.message);
      if (row?.requesterId) asks.push({ askId: row.askId, attempt: row.attempt, requesterId: row.requesterId });
    }
  }
  const next = { version, found, asks };
  scans.set(timeline, next);
  return next;
}

/** The revisions an agent's timeline received (agent messages only; any order of arrival). */
export function timelineRevisions(timeline: TimelineState, version: number): FoundRevision[] {
  return scan(timeline, version).found;
}

/** The delegation bubbles the timeline shows (requester an agent of this host). */
export function timelineAsks(timeline: TimelineState, version: number): ShownAsk[] {
  return scan(timeline, version).asks;
}

/**
 * The bubble a delegation's revisions go under: its newest attempt shown (a revision appears once, even when several
 * attempts of the delegation are in the loaded history). Null when none is shown.
 */
export function revisionHome(asks: readonly ShownAsk[], askRef: string, senderId: string): ShownAsk | null {
  let home: ShownAsk | null = null;
  for (const ask of asks) if (ask.requesterId === senderId && sameId(askRef, ask.askId) && (!home || ask.attempt > home.attempt)) home = ask;
  return home;
}

/** Whether this received entry is a revision already shown under its delegation's bubble (its own row then hides). */
export function revisionShownInBubble(timeline: TimelineState, version: number, entryId: string): boolean {
  const { found, asks } = scan(timeline, version);
  const f = found.find((x) => x.entryId === entryId);
  return !!f && !!revisionHome(asks, f.revision.askRef, f.senderId);
}

function revisionOfEntry(entry: TimelineEntry): FoundRevision | null {
  if (entry.kind !== "received") return null;
  const m = entry.message;
  // An agent's own message (no view, or the agent-message view); never a system view or a service's notice.
  if (m.sourceKind !== "agent" || (m.schema !== null && m.schema !== "cutex.agent-message.v1")) return null;
  const revision = parseDelegationRevision(m.text);
  return revision ? { entryId: entry.id, senderId: m.senderId, revision } : null;
}

/** This delegation's revisions, sent by its requester (oldest first by revision number). */
export function revisionsOf(found: readonly FoundRevision[], askId: string, requesterId: string | null): DelegationRevision[] {
  if (!requesterId) return [];
  const mine = found.filter((f) => f.senderId === requesterId && sameId(f.revision.askRef, askId)).map((f) => f.revision);
  const n = (id: string) => Number(id.slice(1));
  // A revision delivered twice (a re-read) shows once.
  return [...new Map(mine.map((r) => [r.id, r])).values()].sort((a, b) => n(a.id) - n(b.id));
}

// ---------- the brief out of the ASK text (asks/render.rs `ask_text_at`) ----------

const TAIL = "\n---\nYour final message in this turn";
const BRIEF = /(?:^|\n)Brief(?: \([^\n]*\))?:\n/g;

/**
 * The brief as the handler received it: after `Brief:` (an overlength brief: its notice with the preview), up to the
 * closing instructions. A follow-up quotes the previous answer before the brief, so there the last `Brief:` line is
 * taken. Without the marker (older hosts) the text after the header line. Null when nothing is left.
 */
export function askBrief(text: string, followUp: boolean): string | null {
  const end = text.lastIndexOf(TAIL);
  const head = end >= 0 ? text.slice(0, end) : text;
  const marks = [...head.matchAll(BRIEF)];
  const mark = followUp ? marks.at(-1) : marks[0];
  let brief: string;
  if (mark) brief = head.slice(mark.index! + mark[0].length);
  else {
    const nl = head.indexOf("\n");
    brief = nl < 0 ? "" : head.slice(nl + 1);
  }
  brief = brief.trim();
  return brief || null;
}

// ---------- the time on the bubble's header ----------

/**
 * When this attempt reached the handler, from the delegation record this app holds (the ASK view has no time): the
 * first attempt when the delegation was created; a later one when it started, only while it is the record's current
 * attempt (an earlier attempt's start is not kept). Null otherwise: no time rather than a wrong one.
 */
export function askSentAt(record: Pick<AskSummary, "createdAt" | "attempt"> | undefined, attempt: number): string | null {
  if (!record) return null;
  if (attempt <= 1) return record.createdAt || null;
  return record.attempt?.n === attempt ? (record.attempt.startedAt ?? null) : null;
}
