// The owner's 唤醒 to handle pending notes (cutex/agentBus/wake, shared/ipc MESSAGES_WAKE_METHOD) is an owner input cutex
// submits with fixed text (owner 2026-12-06: it showed as an ordinary message bubble). The timeline draws it as one
// compact system line (desktop components/BusWakeLine, phone cutex-mobile ChatParts). Pure: unit-tested.
//
// How it is known (cutex management/v2/agent_bus_wake.rs): the submit's `clientUserMessageId` is
// `agent-bus-wake-<requestId>` (origin clientId `cutex-agent-bus-wake`). That id is the ledger record's `inputId` and
// the native userMessage's `clientId` when cutex passes it through. Only when neither is there does the text decide:
// the exact old text, or the new wording's fixed opening (readnow-backend, Director 2026-12-06; its ending may still
// change). Any other text stays an ordinary bubble.

export const BUS_WAKE_INPUT_PREFIX = "agent-bus-wake-";

/** The wake texts cutex has sent (exact, trimmed). Add a new wording here when cutex changes it. */
export const BUS_WAKE_TEXTS: readonly string[] = [
  "Read and handle the unread notes other agents left for you.",
  // cutex fix/agent-bus-wake-text 10c4b566 (r322).
  "The owner triggered this wake-up without writing a message. Handle any notes from agents or services delivered here, without looking for more.",
];

/** Fixed openings of wake texts, matched as a prefix (a later rewording of the same sentence). */
export const BUS_WAKE_PREFIXES: readonly string[] = ["The owner triggered this wake-up without writing a message.", "The owner started this turn without a message so that pending notes"];

/** Whether a user entry is the owner's notes wake. */
export function isBusWakeInput(o: { clientId?: string | null; inputId?: string | null; text?: string | null }): boolean {
  if (o.clientId?.startsWith(BUS_WAKE_INPUT_PREFIX) || o.inputId?.startsWith(BUS_WAKE_INPUT_PREFIX)) return true;
  if (o.clientId || o.inputId || typeof o.text !== "string") return false;
  const text = o.text.trim();
  return BUS_WAKE_TEXTS.includes(text) || BUS_WAKE_PREFIXES.some((p) => text.startsWith(p));
}
