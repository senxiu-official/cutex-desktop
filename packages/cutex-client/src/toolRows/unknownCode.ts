// Backend codes an app may not know yet (a state, a reason, an error code, an item type from a newer host): the owner
// helps debug, so an unknown code stays visible on the line next to generic words — 「其他状态（retired_foo）」 — never
// only generic words, never a dropped row, never an i18n key path (owner 2026-12-06). Each app injects its catalog's
// `t` and `has` (whether a key has words); the desktop's lib/unknownCode and the phone's chat words use these. Pure.

type T<K extends string> = (key: K, vars?: Record<string, string | number>) => string;
type Vars = Record<string, string | number>;

/** A code as shown: strings as they are, anything else as JSON (null / an object a host sent by mistake). */
export function codeText(code: unknown): string {
  if (typeof code === "string") return code || "\"\"";
  try {
    return JSON.stringify(code) ?? String(code);
  } catch {
    return String(code);
  }
}

/** 「words（code）」 / "words (code)", through the app's `with` key (`{words}（{code}）`). */
export function withCode<K extends string>(t: T<K>, withKey: K, words: string, code: unknown): string {
  return t(withKey, { words, code: codeText(code) });
}

/** Whether `${prefix}.${code}` has words in the app's catalog. */
export function knownCode(has: (key: string) => boolean, prefix: string, code: unknown): code is string {
  return typeof code === "string" && code !== "" && has(`${prefix}.${code}`);
}

/**
 * The words of `${prefix}.${code}` when the app has them, else the generic words with the code: 「其他状态（foo）」.
 * `vars` go to both.
 */
export function knownOr<K extends string>(t: T<K>, has: (key: string) => boolean, withKey: K, prefix: string, code: unknown, genericKey: K, vars?: Vars): string {
  if (knownCode(has, prefix, code)) return t(`${prefix}.${code}` as K, vars);
  return withCode(t, withKey, t(genericKey, vars), code);
}

/** An error text the app has no words for, on one line and at most `max` characters (the whole text stays in logs). */
export function shortError(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
