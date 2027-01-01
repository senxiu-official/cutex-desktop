// Words for a pack check's error, through the app's injected `t` (lift rule: no strings here). Each app's catalog has
// `<prefix>.<code>` for the codes it knows; a code from a newer check (the host's, a newer client) stays visible inline
// through the app's `with` key — 「气泡包有问题（some_new_code）」.
import { withCode } from "../toolRows/unknownCode";
import { BUBBLE_ERROR_CODES, BubbleError } from "./manifest";

type T<K extends string> = (key: K, vars?: Record<string, string | number>) => string;

export interface BubbleErrorKeys<K extends string> {
  /** `${prefix}.${code}` for each of BUBBLE_ERROR_CODES, e.g. "bubbles.error". */
  prefix: string;
  /** The generic words for an unknown code. */
  other: K;
  /** `{words}（{code}）`. */
  with: K;
}

const KNOWN = new Set<string>(BUBBLE_ERROR_CODES);

/** The error code of anything thrown while opening a pack (a BubbleError's, else "bad_zip"). */
export const bubbleErrorCode = (e: unknown): string => (e instanceof BubbleError ? e.code : e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : "bad_zip");

export function bubbleErrorText<K extends string>(t: T<K>, keys: BubbleErrorKeys<K>, code: string): string {
  return KNOWN.has(code) ? t(`${keys.prefix}.${code}` as K) : withCode(t, keys.with, t(keys.other), code);
}
