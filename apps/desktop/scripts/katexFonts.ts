// font-src excludes data: URLs. Even KaTeX_Size3 (below Vite's inline
// threshold) must load from a same-origin file in both renderer builds.
export function katexFontInlineLimit(file: string): false | undefined {
  return /(?:^|[\\/])katex[\\/]dist[\\/]fonts[\\/][^\\/]+\.(?:woff2?|ttf)$/.test(file) ? false : undefined;
}
