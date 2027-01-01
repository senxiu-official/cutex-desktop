const STATE_WORDS = {
  queued: "alarms.state.queued",
  cancelled: "alarms.state.cancelled",
  retired_lost: "alarms.state.retired_lost",
} as const;

/** Scheduled alarms show the time. For other states, pass a display-safe code to the fallback label. */
export function alarmStateKey(state: string) {
  return Object.hasOwn(STATE_WORDS, state) ? STATE_WORDS[state as keyof typeof STATE_WORDS] : "alarms.state.other";
}
