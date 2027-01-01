// The reason a button cannot act yet (components/ReasonButton, owner 2026-12-09).

/** The first reason that applies, in the order the user should fix them. */
export function firstReason(...reasons: (string | false | null | undefined)[]): string | null {
  for (const r of reasons) if (r) return r;
  return null;
}
