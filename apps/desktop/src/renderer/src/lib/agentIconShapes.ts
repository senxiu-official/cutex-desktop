// Agent-role glyphs that lucide does not have (owner 2026-11-29, maid icons round 6, picked R6-3; study at
// .claude/previews/maid-icons/index.html). lucide grammar: 24 grid, round caps / joins, no fill, currentColor.
//
// maid: the bow is the agent (two rounded-triangle loops, a small rounded-square knot, two long S-curved
// round-ended tails). New agent = the bow a size down + the user-plus "+"; personal assistant = the same bow +
// the 十字星 top right (S1); subagent = the bow a size down with shorter tails. Drawn at stroke 1.5 (the owner's
// pick for the bow set only; the lucide icons around them stay 2).
// personStar: the default theme's personal assistant: a person + the same 十字星 (the bell is gone).
export type GlyphElement = { d: string } | { rect: { x: number; y: number; width: number; height: number; rx: number } };

/** Stroke width of the bow set at lucide's default 2 (callers passing strokeWidth scale it by the same 3/4). */
export const MAID_STROKE_RATIO = 0.75;

export const MAID_GLYPHS = {
  agent: [
    { d: "M10.3 8.1Q7.3 4.9 4.2 4.5Q1.8 4.3 1.6 6.9Q1.4 9.5 2.4 11.7Q3.4 13.6 5.6 12.7Q8 11.6 10.3 10.3" },
    { d: "M13.7 8.1Q16.7 4.9 19.8 4.5Q22.2 4.3 22.4 6.9Q22.6 9.5 21.6 11.7Q20.6 13.6 18.4 12.7Q16 11.6 13.7 10.3" },
    { rect: { x: 10.3, y: 7.1, width: 3.4, height: 3.9, rx: 1.1 } },
    { d: "M12.03 12.05Q8.87 15.38 7.78 21.46Q6.12 22.71 5.02 20.94Q6.33 14.22 9.97 10.15" },
    { d: "M11.97 12.05Q15.13 15.38 16.22 21.46Q17.88 22.71 18.98 20.94Q17.67 14.22 14.03 10.15" },
  ],
  newAgent: [
    { d: "M8.64 10.28Q6.24 7.72 3.76 7.4Q1.84 7.24 1.68 9.32Q1.52 11.4 2.32 13.16Q3.12 14.68 4.88 13.96Q6.8 13.08 8.64 12.04" },
    { d: "M11.36 10.28Q13.76 7.72 16.24 7.4Q18.16 7.24 18.32 9.32Q18.48 11.4 17.68 13.16Q16.88 14.68 15.12 13.96Q13.2 13.08 11.36 12.04" },
    { rect: { x: 8.64, y: 9.48, width: 2.72, height: 3.12, rx: 0.88 } },
    { d: "M10.02 13.44Q7.5 16.1 6.62 20.97Q5.3 21.97 4.42 20.55Q5.46 15.18 8.38 11.92" },
    { d: "M9.98 13.44Q12.5 16.1 13.38 20.97Q14.7 21.97 15.58 20.55Q14.54 15.18 11.62 11.92" },
    { d: "M19.5 1.8v6" },
    { d: "M22.5 4.8h-6" },
  ],
  assistant: [
    { d: "M8.64 10.28Q6.24 7.72 3.76 7.4Q1.84 7.24 1.68 9.32Q1.52 11.4 2.32 13.16Q3.12 14.68 4.88 13.96Q6.8 13.08 8.64 12.04" },
    { d: "M11.36 10.28Q13.76 7.72 16.24 7.4Q18.16 7.24 18.32 9.32Q18.48 11.4 17.68 13.16Q16.88 14.68 15.12 13.96Q13.2 13.08 11.36 12.04" },
    { rect: { x: 8.64, y: 9.48, width: 2.72, height: 3.12, rx: 0.88 } },
    { d: "M10.02 13.44Q7.5 16.1 6.62 20.97Q5.3 21.97 4.42 20.55Q5.46 15.18 8.38 11.92" },
    { d: "M9.98 13.44Q12.5 16.1 13.38 20.97Q14.7 21.97 15.58 20.55Q14.54 15.18 11.62 11.92" },
    { d: "M19.4 1.8Q20.1 4.3 22.6 5Q20.1 5.7 19.4 8.2Q18.7 5.7 16.2 5Q18.7 4.3 19.4 1.8Z" },
  ],
  subagent: [
    { d: "M10.64 9.88Q8.24 7.32 5.76 7Q3.84 6.84 3.68 8.92Q3.52 11 4.32 12.76Q5.12 14.28 6.88 13.56Q8.8 12.68 10.64 11.64" },
    { d: "M13.36 9.88Q15.76 7.32 18.24 7Q20.16 6.84 20.32 8.92Q20.48 11 19.68 12.76Q18.88 14.28 17.12 13.56Q15.2 12.68 13.36 11.64" },
    { rect: { x: 10.64, y: 9.08, width: 2.72, height: 3.12, rx: 0.88 } },
    { d: "M12.06 13.01Q9.98 15.38 9.59 18.59Q8.31 19.66 7.37 18.29Q7.94 14.46 10.34 11.55" },
    { d: "M11.94 13.01Q14.02 15.38 14.41 18.59Q15.69 19.66 16.63 18.29Q16.06 14.46 13.66 11.55" },
  ],
  // The window-bar entry with a count badge (owner 2026-11-29): the badge keeps the top right, so the 十字星 goes to
  // the bottom right and the bow moves up-left, a size down, to leave it room.
  assistantStarLow: [
    { d: "M7.98 7.59Q5.82 5.29 3.58 5Q1.86 4.86 1.71 6.73Q1.57 8.6 2.29 10.18Q3.01 11.55 4.59 10.9Q6.32 10.11 7.98 9.18" },
    { d: "M10.42 7.59Q12.58 5.29 14.82 5Q16.54 4.86 16.69 6.73Q16.83 8.6 16.11 10.18Q15.39 11.55 13.81 10.9Q12.08 10.11 10.42 9.18" },
    { rect: { x: 7.98, y: 6.87, width: 2.45, height: 2.81, rx: 0.79 } },
    { d: "M9.22 10.44Q6.95 12.83 6.16 17.21Q4.97 18.11 4.17 16.84Q5.12 12 7.74 9.07" },
    { d: "M9.18 10.44Q11.45 12.83 12.24 17.21Q13.43 18.11 14.23 16.84Q13.28 12 10.66 9.07" },
    { d: "M19.4 15.6Q20.1 18.1 22.6 18.8Q20.1 19.5 19.4 22Q18.7 19.5 16.2 18.8Q18.7 18.1 19.4 15.6Z" },
  ],
} as const satisfies Record<string, readonly GlyphElement[]>;

/** The default theme's personal assistant: lucide's person (user-round, moved left) + the 十字星 top right. */
export const PERSON_STAR: readonly GlyphElement[] = [
  { d: "M13.2 12.2a3.2 3.2 0 1 1-6.4 0a3.2 3.2 0 1 1 6.4 0" },
  { d: "M16 22a6 6 0 0 0-12 0" },
  { d: "M19.2 3Q19.86 5.34 22.2 6Q19.86 6.66 19.2 9Q18.54 6.66 16.2 6Q18.54 5.34 19.2 3Z" },
];

/** PERSON_STAR with the 十字星 bottom right (the window-bar entry while its count badge shows): a slightly smaller person. */
export const PERSON_STAR_LOW: readonly GlyphElement[] = [
  { d: "M12.5 12.8a3 3 0 1 1-6 0a3 3 0 1 1 6 0" },
  { d: "M15.2 22a5.7 5.7 0 0 0-11.4 0" },
  { d: "M19.6 15.8Q20.22 17.98 22.4 18.6Q20.22 19.22 19.6 21.4Q18.98 19.22 16.8 18.6Q18.98 17.98 19.6 15.8Z" },
];
