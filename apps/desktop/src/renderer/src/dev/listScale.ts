// Mock preview only: `?longLists=N` makes each long list (docs/ui/long-list.md §6, both batches) N rows long in total —
// its usual rows plus generated ones — so a card shows its first five and 「全部（M）›」 and a sub-page has pages. A bare
// `?longLists` is 30; without it each mock keeps its usual rows. The count is dev/longListsBatch1's (one meaning).
import { LONG_LISTS, longListExtra } from "./longListsBatch1";

/** Rows per long list under `?longLists=N` (0 without it). */
export function mockListScale(): number {
  return LONG_LISTS ?? 0;
}

/** The rows from `make(i)` (i from 1) that make a list with `existing` usual rows N long, or none without `?longLists`. */
export function mockExtraRows<T>(make: (i: number) => T, existing: number): T[] {
  return Array.from({ length: longListExtra(existing) }, (_, i) => make(i + 1));
}
