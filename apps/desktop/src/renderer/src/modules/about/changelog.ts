// 更新记录 on Settings → 关于: this desktop's release history, bundled at build time from CHANGELOG.md
// (shared/changelog.ts; regenerate with `node apps/desktop/scripts/bundle-changelog.mjs`,
// test/changelog.test.ts fails when the copy is stale). Released sections only, newest first.
import bundledJson from "./changelog.bundled.json";
import { readChangelogDoc, releaseVersion, type ChangelogDoc, type ChangelogRelease } from "../../../../shared/changelog";
import { compareVersions, parseVersion } from "../../../../shared/binaryUpdate";

export const BUNDLED_CHANGELOG: ChangelogDoc = readChangelogDoc(bundledJson);

/** The newest version the owner has seen in 更新记录 (a per-viewer convenience: unavailable storage = nothing marked new). */
const SEEN_KEY = "cutex-desktop.about.changelogSeen";

export function readSeenVersion(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function writeSeenVersion(version: string): void {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    // ignore: the same entries show as new next time
  }
}

/**
 * Versions newer than the one last seen (none on the first visit: without a baseline, everything
 * would be "new"). Unparsable versions are never new.
 */
export function newSince(releases: readonly ChangelogRelease[], seen: string | null): Set<string> {
  const base = seen ? parseVersion(seen) : null;
  if (!base) return new Set();
  return new Set(
    releases.filter((r) => {
      const v = parseVersion(r.version);
      return !!v && compareVersions(v, base) > 0;
    }).map((r) => r.version),
  );
}

/**
 * The listed release this build is (marked 当前版本), or null. The running build's version comes from its
 * package (`status.current.version`, e.g. `0.2.13-r338` on our own builds, `0.2.13` on public ones); both are
 * the `0.2.13` section (one section per public desktop version, owner 2026-12-18; releaseVersion). This list is
 * bundled into the same build, so a listed release newer than that version means the code is past it and the
 * version label lags (builds after 0.2.4 still said 0.2.4): then nothing is marked rather than an older release.
 */
export function installedRelease(releases: readonly ChangelogRelease[], build: string | null | undefined): string | null {
  const installed = build ? releaseVersion(build) : null;
  const listed = installed ? releases.find((r) => releaseVersion(r.version) === installed)?.version : undefined;
  if (!installed || !listed) return null;
  const own = parseVersion(installed);
  if (!own) return listed;
  const newer = releases.some((r) => {
    const v = parseVersion(releaseVersion(r.version));
    return !!v && compareVersions(v, own) > 0;
  });
  return newer ? null : listed;
}

/** The release to open first: the installed one (see installedRelease), else the newest. */
export function initialOpen(releases: readonly ChangelogRelease[], installed: string | null | undefined): string | null {
  return installedRelease(releases, installed) ?? releases[0]?.version ?? null;
}

/** Inline Markdown of a changelog text as tokens: `code`, **bold**, [label](url) → label; the rest plain. */
export type InlineToken = { kind: "text" | "code" | "bold"; text: string };

export function inlineTokens(text: string): InlineToken[] {
  const out: InlineToken[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\([^)\s]+\)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: "code", text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: "bold", text: m[2] });
    else out.push({ kind: "text", text: m[3]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
