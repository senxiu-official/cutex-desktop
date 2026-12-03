// A checked pack → one stylesheet (theme interface DESIGN.md §2): semantic colour tokens onto the platform's CSS
// variables, the font, and every slot onto the elements carrying `data-slot="<id>"` — paint slots in the element's
// ::before layer, text colours on the element. Only values parseThemePack accepted reach here (colours, numbers, our
// own blob: URLs), so the text built is not a way in. Pure: the platform and the URLs are passed in.
//
// The owner's own look wins: an element whose look the owner set (a bubble colour, a chat background) carries
// `data-user-look="<modes>"` and the theme's rules for those modes skip it.
import { THEME_TOKENS, type SlotValue, type ThemeMode, type ThemePack, type ThemeToken } from "./manifest";
import { listSlots, slotChain, slotDef } from "./slots";

/** How one platform's CSS takes a theme (cutex-mobile theme/platform.ts; the desktop renderer later). */
export interface ThemePlatform {
  /** Declarations on :root for a semantic token in `mode` (the owner's own choices stay on top: platform's job). */
  token(token: ThemeToken, value: string, mode: ThemeMode): string;
  /** Declarations that make `family` (a CSS font-family list) the UI font. */
  font(family: string): string;
  /**
   * Built-in colours of the surfaces a page background with `listOpacity` makes see-through: slot id (or `prefix.*`)
   * → its colour expression (`transparent` = cleared). The theme mixes each with transparency.
   */
  seeThrough: readonly (readonly [string, string])[];
}

/** Text colour readable on `bg` (a #hex; other forms: the mode's usual text colour). */
export function readableOn(bg: string, mode: ThemeMode): string {
  const m = /^#([0-9a-f]{3,8})$/i.exec(bg.trim());
  if (!m) return mode === "dark" ? "#e9e9ec" : "#16171a";
  let h = m[1]!;
  if (h.length <= 4) h = [...h].map((c) => c + c).join("");
  const lin = [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]! > 0.4 ? "#16171a" : "#ffffff";
}

/** WCAG contrast ratio of two #hex colours (null when either is not a #hex). */
export function contrastRatio(a: string, b: string): number | null {
  const lum = (c: string) => {
    const m = /^#([0-9a-f]{3,8})$/i.exec(c.trim());
    if (!m) return null;
    let h = m[1]!;
    if (h.length <= 4) h = [...h].map((x) => x + x).join("");
    const lin = [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
  };
  const la = lum(a), lb = lum(b);
  if (la === null || lb === null) return null;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Generic font families stay keywords; every other name is quoted with JSON.stringify (a valid CSS string). */
const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "emoji", "math", "fangsong"]);
export function fontFamilyList(names: readonly string[]): string {
  return names.map((n) => n.trim()).filter(Boolean).map((n) => (GENERIC.has(n) ? n : JSON.stringify(n))).join(", ");
}

const ROOT = "html:root";
/** `body` under the selectors that mean `mode` (system mode unless the app forces one with data-theme). */
function scoped(mode: ThemeMode | null, sel: string, body: string): string {
  if (!body) return "";
  const at = (prefix: string) => sel.split(",").map((s) => `${prefix}${s.trim() ? ` ${s.trim()}` : ""}`).join(", ");
  if (!mode) return `${at(ROOT)} { ${body} }\n`;
  const other = mode === "dark" ? "light" : "dark";
  const media = mode === "dark" ? "(prefers-color-scheme: dark)" : "not (prefers-color-scheme: dark)";
  return `@media ${media} { ${at(`${ROOT}:not([data-theme="${other}"])`)} { ${body} } }\n${at(`${ROOT}[data-theme="${mode}"]`)} { ${body} }\n`;
}

/** The element for `id` in `mode`, unless the owner set its look for that mode. */
const sel = (id: string, mode: ThemeMode | null = null) => `[data-slot~="${id}"]${mode ? `:not([data-user-look~="${mode}"])` : ""}`;
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

/** The declarations drawing `v` (host + its ::before layer). */
function paintRules(v: SlotValue, url: (path: string) => string | undefined): { host: string; layer: string } {
  const u = v.image ? url(v.image) : undefined;
  const host = ["background: none;", "isolation: isolate;"];
  if (v.textColor) host.push(`color: ${v.textColor};`);
  const layer = ['content: "";', "position: absolute;", "inset: 0;", "z-index: -1;", "pointer-events: none;", "border-radius: inherit;"];
  if (v.color) layer.push(`background-color: ${v.color};`);
  if (u && v.fit === "nine" && v.nine) {
    const n = v.nine;
    layer.push("border-style: solid;", `border-width: ${n.top}px ${n.right}px ${n.bottom}px ${n.left}px;`, `border-image: url("${u}") ${n.top} ${n.right} ${n.bottom} ${n.left} fill stretch;`);
  } else if (u) {
    const dim = v.dim ? `linear-gradient(rgba(0,0,0,${v.dim}), rgba(0,0,0,${v.dim})), ` : "";
    const size = v.fit === "contain" ? "contain" : v.fit === "tile" ? "auto" : v.fit === "stretch" ? "100% 100%" : "cover";
    const [x, y] = v.focus ?? [0.5, 0.5];
    layer.push(`background-image: ${dim}url("${u}");`, `background-size: ${dim ? "100% 100%, " : ""}${size};`, `background-position: ${dim ? "center, " : ""}${pct(x)} ${pct(y)};`, `background-repeat: ${v.fit === "tile" ? "no-repeat, repeat" : "no-repeat"};`);
  } else if (v.dim) layer.push(`background-image: linear-gradient(rgba(0,0,0,${v.dim}), rgba(0,0,0,${v.dim}));`);
  if (v.blur) layer.push(`filter: blur(${v.blur}px);`, "transform: scale(1.04);");
  // a slot with only a text colour leaves the surface as built in
  if (!v.image && !v.color && !v.dim) return { host: v.textColor ? `color: ${v.textColor};` : "", layer: "" };
  return { host: host.join(" "), layer: layer.join(" ") };
}

export interface ThemeCssOptions {
  platform: ThemePlatform;
  /** path → URL the page can load (runtime: blob: URLs). */
  url(path: string): string | undefined;
}

export function themeCss(pack: ThemePack, { platform, url }: ThemeCssOptions): string {
  const { manifest } = pack;
  let css = `/* cutex theme ${manifest.id} */\n`;
  const modes: ThemeMode[] = ["light", "dark"];
  // A one-mode theme: its values serve both (the shell forces the mode while it is on).
  const values = (mode: ThemeMode) => (manifest.modes.includes(mode) ? pack.slots[mode] : pack.slots[manifest.modes[0]!]);
  const tokens = (mode: ThemeMode) => manifest.tokens?.[manifest.modes.includes(mode) ? mode : manifest.modes[0]!] ?? {};

  if (manifest.font?.file) {
    const f = pack.files.get(manifest.font.file);
    const u = url(manifest.font.file);
    if (f && u) css += `@font-face { font-family: "cutex-theme-font"; src: url("${u}") format("${{ "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "truetype", "font/otf": "opentype" }[f.type] ?? "woff2"}"); font-display: swap; }\n`;
  }
  const family = fontFamilyList([manifest.font?.file ? "cutex-theme-font" : "", ...(manifest.font?.family ?? "").split(",")]);
  if (family) css += scoped(null, "", platform.font(family));

  for (const mode of modes) {
    // A theme bubble colour without its text colour gets a readable one (never the built-in text on a new background).
    const set: Partial<Record<ThemeToken, string>> = { ...tokens(mode) };
    for (const who of ["own", "peer"] as const) {
      const bg = set[`bubble-${who}`];
      if (bg && !set[`bubble-${who}-text`]) set[`bubble-${who}-text`] = readableOn(bg, mode);
    }
    const decl = Object.entries(set).filter(([k]) => (THEME_TOKENS as readonly string[]).includes(k)).map(([k, v]) => platform.token(k as ThemeToken, v!, mode)).join(" ");
    css += scoped(mode, "", decl);
  }

  const styled = listSlots().filter((d) => d.kind === "paint" || d.kind === "text").map((d) => d.id);
  for (const mode of modes) {
    const vs = values(mode);
    // see-through surfaces first (lower), explicit values after (they win)
    for (const [id, v] of Object.entries(vs)) {
      if (!v.listOpacity || v.listOpacity >= 1) continue;
      for (const [target, base] of platform.seeThrough) {
        const targets = target.endsWith(".*") ? styled.filter((s) => s.startsWith(target.slice(0, -1))) : [target];
        if (!targets.length) continue;
        const colour = base === "transparent" ? "transparent" : `color-mix(in srgb, ${base} ${pct(v.listOpacity)}, transparent)`;
        css += scoped(mode, targets.map((t) => `:where(${sel(id)}) ${sel(t, mode)}`).join(", "), `background-color: ${colour};`);
      }
    }
    const unknown = Object.keys(vs).filter((id) => !slotDef(id));
    for (const id of [...styled, ...unknown]) {
      // a slot's own value, else the first fallback that has one
      const from = slotChain(id).find((c) => vs[c] && (slotDef(c)?.kind ?? "paint") !== "icon" && slotDef(c)?.kind !== "image");
      const v = from ? vs[from] : undefined;
      if (!v) continue;
      const { host, layer } = paintRules(v, url);
      css += scoped(mode, sel(id, mode), host);
      if (layer) css += scoped(mode, `${sel(id, mode)}::before`, layer);
    }
  }
  return css;
}

export interface ContrastProblem { mode: ThemeMode; what: string; ratio: number }

/**
 * Text the pack's colours make hard to read (WCAG < 4.5 for body text, < 3 for muted text): checked on import so the
 * preview can say so before the owner keeps it. Only #hex pairs are measured; pictures are not.
 */
export function contrastProblems(pack: ThemePack): ContrastProblem[] {
  const out: ContrastProblem[] = [];
  for (const mode of pack.manifest.modes) {
    const t = pack.manifest.tokens?.[mode] ?? {};
    const pairs: [string, string | undefined, string | undefined, number][] = [
      ["text / background", t.text, t.background, 4.5],
      ["text / surface", t.text, t.surface, 4.5],
      ["text / card", t.text, t.card, 4.5],
      ["muted text / surface", t["text-muted"], t.surface, 3],
      // buttons draw white text on the accent
      ["accent button", t.accent ? "#ffffff" : undefined, t.accent, 3],
      ["own bubble", t["bubble-own-text"] ?? (t["bubble-own"] ? readableOn(t["bubble-own"], mode) : undefined), t["bubble-own"], 4.5],
      ["peer bubble", t["bubble-peer-text"] ?? (t["bubble-peer"] ? readableOn(t["bubble-peer"], mode) : undefined), t["bubble-peer"], 4.5],
    ];
    for (const [what, fg, bg, min] of pairs) {
      if (!fg || !bg) continue;
      const r = contrastRatio(fg, bg);
      if (r !== null && r < min) out.push({ mode, what, ratio: Math.round(r * 10) / 10 });
    }
    for (const [id, v] of Object.entries(pack.slots[mode] ?? {})) {
      if (!v.textColor || !v.color) continue;
      const r = contrastRatio(v.textColor, v.color);
      if (r !== null && r < 4.5) out.push({ mode, what: id, ratio: Math.round(r * 10) / 10 });
    }
  }
  return out;
}
