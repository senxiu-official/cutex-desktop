/**
 * Route C phase 2: which of the owner's keys in a focused native page belong to the app. A native page holds real OS
 * focus, so the app document never sees its keys; the app's own shortcuts (the renderer's current key scheme, combos
 * like "Mod+KeyK") are passed to the app instead. Bare keys and Shift-only combos stay with the page (typing).
 */
export interface NativeKeyInput { type: string; code?: string; key?: string; control?: boolean; meta?: boolean; alt?: boolean; shift?: boolean }

export function nativeShortcutMatch(combos: readonly string[], input: NativeKeyInput, platform: NodeJS.Platform = process.platform): boolean {
  if (input.type !== "keyDown" && input.type !== "rawKeyDown") return false;
  const code = input.code;
  if (!code) return false;
  const mac = platform === "darwin";
  // Windows reports AltGr as Ctrl+Alt: a character typed with AltGr ("@" on a German layout) stays with the page.
  if (platform === "win32" && input.control && input.alt) return false;
  for (const combo of combos) {
    const parts = combo.split("+"), key = parts.pop()!;
    const want = { control: false, meta: false, alt: false, shift: false };
    for (const part of parts) {
      if (part === "Mod") want[mac ? "meta" : "control"] = true;
      else if (part === "Ctrl") want.control = true;
      else if (part === "Meta") want.meta = true;
      else if (part === "Alt") want.alt = true;
      else if (part === "Shift") want.shift = true;
    }
    if (!want.control && !want.meta && !want.alt) continue;
    const keyMatches = key === "Digits" ? /^Digit[1-9]$/.test(code) : key === code;
    if (keyMatches && !!input.control === want.control && !!input.meta === want.meta && !!input.alt === want.alt && !!input.shift === want.shift) return true;
  }
  return false;
}

/** Esc with no modifier: the owner leaves the page for the app (its focus returns to the app document). */
export const nativeEscape = (input: NativeKeyInput) => input.type === "keyDown" && input.key === "Escape" && !input.control && !input.meta && !input.alt && !input.shift;
