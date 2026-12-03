// An action id that survives a retry of the same write (owner-facing writes of 个人助理: reminders, 记一下, rules, brief
// times, 项目范围). cutex replays a write with the same action id and payload, so retrying after a lost reply with the
// same id cannot create a second reminder or note; a refusal (cutex answered with a code) or a success starts a new id.
import { useRef } from "react";
import { newActionId, paErrorCode } from "../../lib/personalAssistants";

export interface RetryId {
  /** The id for this input: the last one while the input is the same and the last try did not settle. */
  next(input: unknown): string;
  /** After a try: success (no error) or a refusal settles it; an unknown outcome (no reply) keeps the id. */
  settle(error?: unknown): void;
}

export function retryId(prefix: string): RetryId {
  let key: string | null = null;
  let id = "";
  return {
    next(input) {
      const k = JSON.stringify(input);
      if (k !== key) {
        key = k;
        id = newActionId(prefix);
      }
      return id;
    },
    settle(error) {
      if (error === undefined || paErrorCode(error)) key = null;
    },
  };
}

export function useRetryId(prefix: string): RetryId {
  const ref = useRef<RetryId | null>(null);
  return (ref.current ??= retryId(prefix));
}

/** UTF-8 bytes of a text (cutex bounds texts in bytes). */
export const utf8Bytes = (s: string): number => new TextEncoder().encode(s).length;
/** The first `max` characters, never splitting an emoji's surrogate pair. */
export const cutChars = (s: string, max: number): string => Array.from(s).slice(0, max).join("");
