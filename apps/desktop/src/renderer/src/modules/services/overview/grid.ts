// The wide rows' shared columns (owner 2026-12-07): the list is one grid and every group / row a subgrid of it, so a
// column is as wide as its widest cell (capped), the same in every row. mark | name and tags (takes the rest, at least
// 12rem) | state | stop policy | uptime | last visit | memory · CPU | actions — the columns after the name sized to their
// content and packed to the right with one even gap. Short of ~64rem drops uptime. Literal classes (Tailwind sees only
// whole strings).
const GRID = {
  full: "grid-cols-[auto_minmax(12rem,1fr)_fit-content(9rem)_fit-content(14rem)_fit-content(7rem)_fit-content(9rem)_auto]",
  fullUsage: "grid-cols-[auto_minmax(12rem,1fr)_fit-content(9rem)_fit-content(14rem)_fit-content(7rem)_fit-content(9rem)_fit-content(10rem)_auto]",
  medium: "grid-cols-[auto_minmax(10rem,1fr)_fit-content(8rem)_fit-content(11rem)_fit-content(8rem)_auto]",
  mediumUsage: "grid-cols-[auto_minmax(10rem,1fr)_fit-content(8rem)_fit-content(11rem)_fit-content(8rem)_fit-content(9rem)_auto]",
} as const;

/** The list's grid (a `ul` of rows or the groups' container); rows and groups inside take `SUBGRID`. */
export function rowGrid(dense: boolean | undefined, usage: boolean): string {
  return `grid max-w-[80rem] gap-x-4 ${GRID[`${dense ? "medium" : "full"}${usage ? "Usage" : ""}`]}`;
}

/** A group, list or row inside `rowGrid`: spans every column and keeps them. */
export const SUBGRID = "col-span-full grid grid-cols-subgrid";
