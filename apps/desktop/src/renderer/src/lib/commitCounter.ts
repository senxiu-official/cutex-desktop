// React commit counts for freeze records (shared/commitCounter). The preload installs the counter before any bundle;
// a page without a preload (mock preview, tests) installs it here, imported by main.tsx before react-dom (which injects into the hook).
import { commitsBetween, installCommitCounter } from "../../../shared/commitCounter";

installCommitCounter();

/** Commits inside [start, end] (performance.now()), or null when no counter runs. */
export function commitsIn(start: number, end: number): number | null {
  return commitsBetween((globalThis as { __cutexCommits?: { times: Float64Array; total: number } }).__cutexCommits, start, end);
}
