// Agent mentions in the UI (owner 2026-12-07): every place that names an agent can open it (components/AgentLink),
// except the conversation's own agent. Resolution: the session ID first (also a shortened `cutex.…a1b2c3` suffix), then
// the exact name within the host / project; an ambiguous or unknown name stays plain text. Prose (notices, system lines)
// is linkified conservatively: `name（cutex.<id>）` / `name (cutex.<id>)` and `@name` — the latter only when it resolves.
import type { SessionResource } from "@cutex-desktop/protocol";

export interface AgentRefEntry {
  hostId: string;
  session: Pick<SessionResource, "cutexSessionId" | "displayName" | "formalAgentName" | "lifecycle">;
  row?: { projectId?: string | null } | undefined;
}
export interface AgentRef {
  /** Full session ID, or a shortened one (`cutex.…a1b2c3`, `cutex....a1b2c3`). */
  id?: string | null;
  name?: string | null;
  /** Where the mention comes from: resolve within this host when supplied. */
  hostId?: string | null;
  projectId?: string | null;
}

const FULL_ID = /^cutex\.(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32}|ag-[a-z0-9][a-z0-9-]{0,99})$/;
const SHORT_ID = /^cutex\.(?:…|\.\.\.)([0-9a-f-]{6,})$/;

export const isFullAgentId = (id: string): boolean => FULL_ID.test(id);

/** The agent a mention names, or null (unknown, or a name that matches more than one agent there). */
export function resolveAgentRef<E extends AgentRefEntry>(index: ReadonlyMap<string, E>, ref: AgentRef): E | null {
  const id = ref.id?.trim();
  if (id) {
    const exact = index.get(id);
    if (exact && (!ref.hostId || exact.hostId === ref.hostId)) return exact;
    const short = SHORT_ID.exec(id);
    if (short) {
      const hits = [...index.values()].filter((e) => e.session.cutexSessionId.endsWith(short[1]!) && inScope(e, ref));
      if (hits.length === 1) return hits[0]!;
    }
    // A full ID not in the lists names no other agent: never fall back to its name.
    if (FULL_ID.test(id)) return null;
  }
  const name = ref.name?.trim().replace(/^@/, "");
  if (!name) return null;
  const hits = [...index.values()].filter((e) => inScope(e, ref) && (e.session.displayName === name || e.session.formalAgentName === name));
  // Prefer a live agent over an archived namesake.
  const live = hits.filter((e) => e.session.lifecycle !== "retired");
  if (live.length === 1) return live[0]!;
  return hits.length === 1 ? hits[0]! : null;
}

function inScope(e: AgentRefEntry, ref: AgentRef): boolean {
  if (ref.hostId && e.hostId !== ref.hostId) return false;
  if (ref.projectId && (e.row?.projectId ?? null) !== ref.projectId) return false;
  return true;
}

export type AgentTextPart = { kind: "text"; text: string } | { kind: "agent"; raw: string; name: string | null; id: string | null; at: boolean };

// name（cutex.id） or name (cutex.id): the name is the run of non-space, non-bracket text before the bracket.
const NAMED_ID = /([^\s()（）「」『』"“”'‘’,，、:：;；]+)\s?[（(](cutex\.(?:…|\.\.\.)?[0-9a-z-]{6,})[）)]/g;
// A bare cutex.<id> (full) in prose.
const BARE_ID = /(?<![\w.])cutex\.(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})(?![\w-])/g;
// @name: letters, digits, _ - . and CJK; not part of an e-mail address (no word character before the @).
const AT_NAME = /(?<![\w@])@([\p{L}\p{N}_][\p{L}\p{N}_.-]{0,63})/gu;

/** Splits prose into text and agent mentions; the caller resolves them (an unresolved `@name` renders as text). */
export function agentTextParts(text: string): AgentTextPart[] {
  type Hit = { start: number; end: number; part: AgentTextPart };
  const hits: Hit[] = [];
  const free = (start: number, end: number) => hits.every((h) => end <= h.start || start >= h.end);
  for (const m of text.matchAll(NAMED_ID)) hits.push({ start: m.index!, end: m.index! + m[0].length, part: { kind: "agent", raw: m[0], name: m[1]!, id: m[2]!, at: false } });
  for (const m of text.matchAll(BARE_ID)) if (free(m.index!, m.index! + m[0].length)) hits.push({ start: m.index!, end: m.index! + m[0].length, part: { kind: "agent", raw: m[0], name: null, id: m[0], at: false } });
  for (const m of text.matchAll(AT_NAME)) {
    // A trailing dot ends a sentence, not a name.
    const name = m[1]!.replace(/[.-]+$/, "");
    const end = m.index! + 1 + name.length;
    if (free(m.index!, end)) hits.push({ start: m.index!, end, part: { kind: "agent", raw: `@${name}`, name, id: null, at: true } });
  }
  hits.sort((a, b) => a.start - b.start);
  const parts: AgentTextPart[] = [];
  let cursor = 0;
  for (const h of hits) {
    if (h.start > cursor) parts.push({ kind: "text", text: text.slice(cursor, h.start) });
    parts.push(h.part);
    cursor = h.end;
  }
  if (cursor < text.length) parts.push({ kind: "text", text: text.slice(cursor) });
  return parts;
}

const cache = new WeakMap<object, Map<string, unknown>>();
/** resolveAgentRef, remembered per index (a store selector runs it on every change; the index is rebuilt only when the lists change). */
export function resolveAgentRefCached<E extends AgentRefEntry>(index: ReadonlyMap<string, E>, ref: AgentRef): E | null {
  let byRef = cache.get(index);
  if (!byRef) { byRef = new Map(); cache.set(index, byRef); }
  const key = [ref.id ?? "", ref.name ?? "", ref.hostId ?? "", ref.projectId ?? ""].join("\u0000");
  if (byRef.has(key)) return byRef.get(key) as E | null;
  const hit = resolveAgentRef(index, ref);
  byRef.set(key, hit);
  return hit;
}

/** A click that ends a text selection over `el` (a drag to select): the link does nothing then. */
export function selectionIn(el: Element): boolean {
  const sel = el.ownerDocument.getSelection();
  return !!sel && !sel.isCollapsed && sel.rangeCount > 0 && sel.toString().length > 0 && sel.getRangeAt(0).intersectsNode(el);
}
