/** A null value inherits the pack or the transparent fill. */
export interface BubbleColorMode {
  text: string | null;
  fill: string | null;
}

export interface BubbleColors {
  publisherId: string;
  packId: string;
  revision: number;
  light: BubbleColorMode;
  dark: BubbleColorMode;
}

export interface BubbleColorsPatch {
  expectedRevision: number;
  light?: Partial<BubbleColorMode>;
  dark?: Partial<BubbleColorMode>;
}

/** Only canonical hex enters a skin. Text is opaque, while fill can include alpha. */
export function normalizeBubbleColor(value: unknown, field: keyof BubbleColorMode): string | null {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value)) return null;
  if (value.length !== 7 && !(field === "fill" && value.length === 9)) return null;
  return value.toUpperCase();
}
