// The 改动 card's untracked files (owner 2026-12-03: ~150k untracked files under an agent's folder): a few are listed
// as files; many are summarised level by level by folder (a folder row with its file count opens to its own level),
// and any one level lists at most a page of files, so the card never renders the whole list.
import type { GitFileStatus } from "../../../../shared/ipc";

/** Up to this many untracked files are listed flat (no folders). */
export const UNTRACKED_FLAT = 50;
/** Files listed at one level (or in the tracked list) before 「再显示」. */
export const FILE_PAGE = 200;

export interface UntrackedLevel {
  /** Sub-folders at this level: name, the folder's path prefix (with a trailing "/") and its files (any depth). */
  dirs: { name: string; prefix: string; files: GitFileStatus[] }[];
  /** Files directly at this level. */
  files: GitFileStatus[];
}

/** Split `files` (all under `prefix`, "" = the root) into this level's folders and files, both by name. */
export function untrackedLevel(files: readonly GitFileStatus[], prefix: string): UntrackedLevel {
  const dirs = new Map<string, GitFileStatus[]>();
  const here: GitFileStatus[] = [];
  for (const f of files) {
    const rest = f.path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash < 0) here.push(f);
    else {
      const name = rest.slice(0, slash);
      let list = dirs.get(name);
      if (!list) dirs.set(name, (list = []));
      list.push(f);
    }
  }
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    dirs: [...dirs.entries()].sort(([a], [b]) => byName(a, b)).map(([name, list]) => ({ name, prefix: `${prefix}${name}/`, files: list })),
    files: here.sort((a, b) => byName(a.path, b.path)),
  };
}

/** The tracked changes and the untracked files of a status list. */
export function splitChanges(files: readonly GitFileStatus[]): { tracked: GitFileStatus[]; untracked: GitFileStatus[] } {
  const tracked: GitFileStatus[] = [];
  const untracked: GitFileStatus[] = [];
  for (const f of files) (f.status === "untracked" ? untracked : tracked).push(f);
  return { tracked, untracked };
}
