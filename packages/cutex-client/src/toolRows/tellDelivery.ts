// What an agent_tell delivered (owner 2026-12-11: the sender's row said 唤醒 for a wake cutex sent as a note), shared by
// the desktop timeline (lib/taskRows) and the phone's agent chat (cutex-mobile chat/cutexTools). Pure.
//
// From the tool's result when cutex said (`deliveryKind`, `wakeDowngraded`; src/asks/tools.rs, src/peers/tells.rs): a wake
// only when it went as one; a requested wake sent as a note is downgraded — by this host's loop guard (two agents woke
// each other repeatedly with no other input; the detail starts "Wake loop guard") or, to another host, by that host's
// hourly limit of wakes from this one. r332 names it: `wakeDowngradedReason` `loop_guard` / `rate_limited` (receipts only,
// not persisted events, so the older signs stay: `reason` rate_limited, `remote`, the detail). A result without
// `deliveryKind` (an older cutex, or still running): the request's `wake`.

export type WakeDowngrade = "loop" | "rateLimited";

export interface TellDelivery {
  wake: boolean;
  wakeDowngraded: WakeDowngrade | null;
  /** The result names why (r332 `wakeDowngradedReason`, a rate_limited reason, the loop guard's detail); false: `wakeDowngraded` is the best guess (the loop guard, as the desktop has shown it). */
  reasonKnown?: boolean;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function tellDelivery(args: Record<string, unknown>, result: Record<string, unknown> | null | undefined): TellDelivery {
  const asked = args.wake === true;
  const r = result ?? null;
  const kind = str(r?.deliveryKind);
  if (kind !== "wake" && kind !== "note") return { wake: asked, wakeDowngraded: null };
  const reason = str(r?.wakeDowngradedReason);
  const flagged = r?.wakeDowngraded === true || typeof r?.wakeDowngraded === "string" || !!reason || /^Wake loop guard:/.test(str(r?.detail) ?? "");
  if (kind === "wake" || !asked || !flagged) return { wake: kind === "wake", wakeDowngraded: null };
  if (reason === "loop_guard") return { wake: false, wakeDowngraded: "loop", reasonKnown: true };
  const named = reason === "rate_limited" || r?.wakeDowngraded === "rate_limited" || str(r?.reason) === "rate_limited";
  if (named || r?.remote === true) return { wake: false, wakeDowngraded: "rateLimited", reasonKnown: named };
  return { wake: false, wakeDowngraded: "loop", reasonKnown: /^Wake loop guard:/.test(str(r?.detail) ?? "") };
}
