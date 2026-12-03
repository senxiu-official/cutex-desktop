import type { InstalledRuntime } from "../../../shared/runtimes";

/** Native release names are not proof of a registered version; only the daemon resolves it. */
export function nativeVersionText(version: string | null | undefined, sha256Prefix: string | null | undefined, unknown: string): string {
  return version || (sha256Prefix ? `${unknown} · ${sha256Prefix}` : unknown);
}

/** The row name a version shows (native: the registered version, else 未知版本 · SHA). */
export function runtimeRowLabel(r: Pick<InstalledRuntime, "release" | "version" | "sha256Prefix" | "verificationPending">, native: boolean, unknown: string): string {
  return r.verificationPending ? r.version || r.release : native ? nativeVersionText(r.version, r.sha256Prefix, unknown) : r.version || r.release;
}
/** Rows whose name another row also shows (EVA 2026-12-01: two 「0.164.0」, two builds of one upstream version): they
 *  add their folder, or the SHA when the folder is the name too. */
export function runtimeTwins<R extends Pick<InstalledRuntime, "release" | "version" | "sha256Prefix" | "verificationPending">>(list: readonly R[], native: boolean, unknown: string): Set<R> {
  const seen = new Map<string, R[]>();
  for (const r of list) { const k = runtimeRowLabel(r, native, unknown); seen.set(k, [...(seen.get(k) ?? []), r]); }
  return new Set([...seen.values()].filter(rows => rows.length > 1).flat());
}
/** What tells a twin apart: its folder when that is not already its name, else its SHA. */
export function twinSuffix(r: Pick<InstalledRuntime, "release" | "version" | "sha256Prefix">, label: string): string | null {
  return r.release && r.release !== label ? r.release : r.sha256Prefix;
}

type Translate = (key: "runtimes.claudeCliVersion" | "runtimes.claudeSdkVersion" | "runtimes.claudeReleaseDir", vars: Record<string, string>) => string;
/** A Claude runtime shown by its display version: the details behind it (CLI / SDK versions, its release folder), for its
 *  (i) or tip; null for an entry still named by its release (older cutex) with nothing more to say. */
export function claudeVersionDetails(r: Pick<InstalledRuntime, "release" | "version" | "cliVersion" | "sdkVersion">, t: Translate): string | null {
  const parts = [
    r.cliVersion ? t("runtimes.claudeCliVersion", { version: r.cliVersion }) : null,
    r.sdkVersion ? t("runtimes.claudeSdkVersion", { version: r.sdkVersion }) : null,
    r.version && r.version !== r.release ? t("runtimes.claudeReleaseDir", { release: r.release }) : null,
  ].filter((p): p is string => !!p);
  return parts.length ? parts.join(" · ") : null;
}
