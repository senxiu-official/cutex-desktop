// A project mutation's `action_id` that outlives one request (dsh-runtime 2026-12-06: a retry after a timeout with a
// fresh id only saw 「项目已改变」). The renderer makes one when an archive / restore confirm starts and sends it with
// the identical request on every retry; cutex replays the first answer for the same id and request. Main accepts only
// this shape (the bridge's one optional field); without it main makes a fresh one as before.

/** `desktop-` + a UUID (crypto.randomUUID), the form main also makes. */
export const PROJECT_ACTION_ID = /^desktop-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A new action id for one confirm. */
export function newProjectActionId(): string {
  return `desktop-${crypto.randomUUID()}`;
}

/** The id main sends: the caller's when it has the shape, a fresh one when absent; anything else is refused. */
export function projectActionIdOf(opts: unknown): string {
  if (opts === undefined || opts === null) return newProjectActionId();
  if (typeof opts !== "object") throw new Error("bad action id");
  const id = (opts as { actionId?: unknown }).actionId;
  if (id === undefined) return newProjectActionId();
  if (typeof id !== "string" || !PROJECT_ACTION_ID.test(id)) throw new Error("bad action id");
  return id;
}

/** The code main puts on a confirm's write whose reply proves nothing (timeout, lost connection, 5xx): retry it as is. */
export const OUTCOME_UNKNOWN = "outcome_unknown";
