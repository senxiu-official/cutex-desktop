// How the desktop reads a Codex sub-agent's own thread (owner 2026-12-12: the Maidling card stayed on 「…」).
//
// `thread/read` with `includeTurns: true` makes Native flush a running child and hydrate every turn
// of a paginated thread before it answers; Native 0.177 deprecates it for paginated threads. On a
// busy child that held the parent's single cutex heavy-read slot past cutex's 30 s forward timeout.
// The child is read in two short calls instead: the thread without turns, then one page of its
// latest turns from `thread/turns/list`. Both r76 (0.172) and r77 (0.177) answer
// these, and r77 adds `clientTurnId` / `metadata` to each turn, which the timeline ignores
// (test/fixtures/subagent-read). A legacy-history thread, or a runtime whose `thread/turns/list`
// refuses, is read the old way.

/** `full`: the card's read (latest turns with their items). `settle`: the status read (last turn,
 *  no items). `light`: the thread alone (nickname / role / model). */
export type SubAgentReadMode = "full" | "settle" | "light";

/** Turns shown on a sub-agent's card; older ones stay unread (`olderTurnsOmitted`). */
export const SUBAGENT_CARD_TURNS = 20;

export type NativeCall = (method: string, params: Record<string, unknown>) => Promise<unknown>;

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | null => (value && typeof value === "object" && !Array.isArray(value) ? value as Obj : null);

/** cutex codes for a native method it does not forward: denied by policy, or (an older cutex) not one of
 *  the read methods it allows on a sub-agent thread. */
const NOT_FORWARDED = new Set(["native_method_denied", "foreign_thread"]);

/**
 * Whether the runtime does not offer `thread/turns/list`, the only case read the old way (review
 * 95c18cf7b P2-1): Native's method-not-found (-32601), or -32600 naming the method as an unknown
 * variant (as cutex's active_turn.rs decides), or a cutex that does not forward it. Any other error
 * (busy, timeout, unknown outcome, Native's internal errors, an offline session) is passed on to the
 * card's retry: the full read is what holds the parent's single heavy-read slot.
 */
function refusedMethod(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return false;
  if (code === "native_-32601" || NOT_FORWARDED.has(code)) return true;
  const message = error instanceof Error ? error.message : "";
  return code === "native_-32600" && message.includes("unknown variant `thread/turns/list`");
}

/** A `thread/turns/list` entry as a `Turn` (0.172: the turn itself; 0.177: its fields plus `metadata`). */
function turnOf(entry: unknown): Obj | null {
  const row = obj(entry);
  if (!row) return null;
  return obj(row.turn) ?? row;
}

/**
 * Reads sub-agent `threadId` with `native` (a forwarded app-server request). The answer has the shape of
 * `thread/read`: `{ thread: { …, turns } }` (turns oldest first), plus `olderTurnsOmitted: true` when
 * the thread has older turns than the page returned.
 */
export async function readSubAgentThread(native: NativeCall, threadId: string, mode: SubAgentReadMode): Promise<unknown> {
  const light = await native("thread/read", { threadId, includeTurns: false });
  if (mode === "light") return light;
  const thread = obj(obj(light)?.thread);
  const fullRead = () => native("thread/read", { threadId, includeTurns: true });
  if (!thread || thread.historyMode !== "paginated") return fullRead();
  let page: Obj | null;
  try {
    page = obj(await native("thread/turns/list", {
      threadId,
      limit: mode === "full" ? SUBAGENT_CARD_TURNS : 1,
      sortDirection: "desc",
      itemsView: mode === "full" ? "full" : "notLoaded",
    }));
  } catch (error) {
    if (!refusedMethod(error)) throw error;
    return fullRead();
  }
  if (!page || !Array.isArray(page.data)) return fullRead();
  const turns = page.data.map(turnOf).filter((turn): turn is Obj => turn !== null).reverse();
  const olderTurnsOmitted = typeof page.nextCursor === "string" && page.nextCursor !== "";
  return { ...obj(light), thread: { ...thread, turns }, ...(olderTurnsOmitted ? { olderTurnsOmitted } : {}) };
}

/** Whether a read's answer left out the thread's older turns. */
export function olderTurnsOmitted(result: unknown): boolean {
  return obj(result)?.olderTurnsOmitted === true;
}
