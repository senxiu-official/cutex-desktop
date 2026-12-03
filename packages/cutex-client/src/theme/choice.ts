// Which theme a device draws, as it may travel between devices (DESIGN.md §3): only the identity — never the files.
// Stored as its own key (`themeChoice`) beside the appearance section; a device that lacks the same pack (same id
// and digest) keeps its own look and says which theme the other device uses. Default: this device only.

export interface ThemeChoice {
  id: string;
  version: string | null;
  /** packDigest of the pack's files. */
  sha256: string;
}

export const THEME_CHOICE_FIELD = "themeChoice";

export function parseThemeChoice(v: unknown): ThemeChoice | null | undefined {
  if (v === null) return null; // the default look, chosen on purpose
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(o.id)) return undefined;
  if (typeof o.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(o.sha256)) return undefined;
  return { id: o.id, version: typeof o.version === "string" ? o.version.slice(0, 32) : null, sha256: o.sha256 };
}

export const sameChoice = (a: ThemeChoice | null | undefined, b: ThemeChoice | null | undefined): boolean =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.id === b.id && a.sha256 === b.sha256);
