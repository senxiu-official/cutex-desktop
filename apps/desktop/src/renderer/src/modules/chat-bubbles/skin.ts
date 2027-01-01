// `timeline.bubbleSkin` (contract 1.36, §33): whose bubble a message gets, and the two-layer styles for it.
// - owner role: this connection's own record (with the owner's 「使用聊天气泡」 switch), or another user's record when
//   the message names its sender;
// - assistant role: the assistant's record (config.chatBubble).
// Hosts without `chat-bubbles-v1` draw the built-in look. The overlay shows its cover frame; hover play is the
// owner's choice (module pref `hoverPlay`, off by default), and the shell never plays under reduced motion.
// Viewer colours (chat-bubble-colors-v1): the caller's own text / fill for the pack in the current mode go into the skin;
// cutex-client keeps text readable (pack, theme, then black / white) and draws the original style when the result
// cannot be measured (no body surface, or a page colour that is not opaque).
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useApp } from "../../store";
import { hostData } from "../../lib/hostScope";
import { usePa } from "../../lib/personalAssistantStore";
import { appSchemeNow, watchAppScheme } from "../../lib/theme";
import { useModulePref } from "../react";
import { CHAT_BUBBLE_COLORS_FEATURE, CHAT_BUBBLES_FEATURE, type BubbleColorFallback, type BubbleColorMode, type BubbleRef } from "../../../../shared/chatBubbles";
import { bubbleSkin, type BubbleSkin } from "@cutex-desktop/cutex-client/bubble";
import { useOwnerDocument } from "../../lib/ownerContext";
import type { BubbleSkinTarget, BubbleSkinView } from "../slots";
import { assistantBubble, colorsKey, ensureColors, ensureHost, ensurePack, ensureUser, useBubbles, type PackState } from "./store";
import { CHAT_BUBBLES_MODULE, HOVER_PLAY_PREF } from "./ids";

/** The host announces chat-bubbles-v1. */
export function useBubblesSupported(hostId: string): boolean {
  return useApp((s) => !!hostData(s, hostId)?.features.has(CHAT_BUBBLES_FEATURE));
}

/** The host lets this viewer keep colours per pack. */
export function useBubbleColorsSupported(hostId: string): boolean {
  return useApp((s) => !!hostData(s, hostId)?.features.has(CHAT_BUBBLE_COLORS_FEATURE));
}

const byte = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0").toUpperCase();
/** A channel: `12`, `12.5` or `40%` (of 255). */
const channel = (v: string) => (v.endsWith("%") ? (Number.parseFloat(v) / 100) * 255 : Number.parseFloat(v));
/** An alpha: `0.5` or `50%`. */
const alphaOf = (v: string | undefined) => (v === undefined ? 1 : v.endsWith("%") ? Number.parseFloat(v) / 100 : Number.parseFloat(v));

/**
 * A CSS colour as Chromium computes it → `#RRGGBB`, or `#RRGGBBAA` when it is not opaque (so a see-through page
 * colour is never taken for an opaque one); null for anything it cannot read (the check then says it cannot verify).
 * Reads #hex, rgb() / rgba() (commas or spaces, `/ alpha`), color(srgb …) and `transparent`.
 */
export function cssColorHex(input: string): string | null {
  const c = input.trim().toLowerCase();
  if (c === "transparent") return "#00000000";
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(c);
  if (hex) {
    let h = hex[1]!;
    if (h.length <= 4) h = [...h].map((x) => x + x).join("");
    return `#${(h.length === 8 && h.endsWith("ff") ? h.slice(0, 6) : h).toUpperCase()}`;
  }
  const parts = (body: string) => body.replace(/\s*\/\s*/, " / ").split(/[\s,]+/).filter(Boolean);
  const out = (r: number, g: number, b: number, a: number) => {
    if (![r, g, b, a].every(Number.isFinite)) return null;
    const alpha = Math.min(1, Math.max(0, a));
    return `#${byte(r)}${byte(g)}${byte(b)}${alpha >= 1 ? "" : byte(alpha * 255)}`;
  };
  const rgb = /^rgba?\((.*)\)$/.exec(c);
  if (rgb) {
    const p = parts(rgb[1]!);
    const slash = p.indexOf("/");
    const [r, g, b, a] = slash >= 0 ? [...p.slice(0, slash), p[slash + 1]] : p;
    if (!r || !g || !b) return null;
    return out(channel(r), channel(g), channel(b), alphaOf(a));
  }
  const srgb = /^color\(srgb\s+(.*)\)$/.exec(c);
  if (srgb) {
    const p = parts(srgb[1]!);
    const slash = p.indexOf("/");
    const [r, g, b] = p;
    if (!r || !g || !b) return null;
    const unit = (v: string) => (v.endsWith("%") ? Number.parseFloat(v) / 100 : Number.parseFloat(v)) * 255;
    return out(unit(r), unit(g), unit(b), alphaOf(slash >= 0 ? p[slash + 1] : undefined));
  }
  return null;
}

/** `--name` on `doc`'s root, resolved by the engine (var(), color-mix…) through a hidden probe; null when unset. */
function resolvedVar(doc: Document, name: string): string | null {
  const win = doc.defaultView;
  if (!win || !win.getComputedStyle(doc.documentElement).getPropertyValue(name).trim()) return null;
  const probe = doc.createElement("span");
  probe.style.display = "none";
  probe.style.color = `var(${name})`;
  doc.documentElement.append(probe);
  try {
    return cssColorHex(win.getComputedStyle(probe).color);
  } finally {
    probe.remove();
  }
}

/**
 * The page colour behind the timeline and the theme's text colour now (the contrast checks). The page colour is
 * passed as read — a see-through one keeps its alpha, an unreadable one is "" — so cutex-client reports it as not
 * measurable instead of checking against an assumed white (peer-relay P3-2).
 */
/**
 * The page under a bubble preview drawn for the scheme the app is not in (浅色 / 深色 side by side), and the text
 * colour a pack falls back to on it. One place for the skin and both previews (Cards, Colors; UI audit P1-15): the
 * theme tokens are set on :root only, so a preview of the other scheme cannot borrow them.
 */
export const PREVIEW_PAGE = { light: { bg: "#FFFFFF", text: "#1D1D1F" }, dark: { bg: "#161616", text: "#ECECEC" } } as const;

function pageColors(doc: Document | null, scheme: "light" | "dark"): { bg: string; text: string } {
  const fallbackText = scheme === "dark" ? "#ECECEC" : "#1D1D1F";
  if (!doc?.defaultView) return { bg: "", text: fallbackText };
  const text = resolvedVar(doc, "--fg");
  return { bg: resolvedVar(doc, "--bg") ?? "", text: text && text.length === 7 ? text : fallbackText };
}

/** The viewer's colours for `sha` in `mode` (undefined: none kept, not read yet, or the host has no colours). */
function useViewerColors(hostId: string, sha: string | null, mode: "light" | "dark"): BubbleColorMode | undefined {
  const supported = useBubbleColorsSupported(hostId);
  const c = useBubbles((s) => (supported && sha ? s.colors[colorsKey(hostId, sha)] : undefined));
  useEffect(() => {
    if (supported && sha) ensureColors(hostId, sha);
  }, [supported, hostId, sha]);
  return c?.state === "ready" ? c.value[mode] : undefined;
}

/** The selection that applies to `target` (null = the built-in look). */
export function useTargetRef(target: Pick<BubbleSkinTarget, "hostId" | "sessionId" | "role" | "userId" | "assistantId">, supported: boolean): BubbleRef | null {
  const { hostId, role, userId, assistantId } = target;
  const host = useBubbles((s) => s.hosts[hostId]);
  const pa = usePa((s) => (role === "assistant" && assistantId ? s.byHost[hostId]?.assistants.find((a) => a.id === assistantId)?.config ?? null : null));
  useEffect(() => {
    if (!supported) return;
    if (role === "owner" && userId) ensureUser(hostId, userId);
    else ensureHost(hostId);
  }, [supported, hostId, role, userId]);
  if (!supported) return null;
  if (role === "assistant") return assistantBubble(pa);
  if (userId) {
    const u = host?.users[userId];
    return u && typeof u === "object" ? u.chatBubble : null;
  }
  const me = host?.me;
  return me && me.chatBubbleEnabled ? me.chatBubble : null;
}

export function useBubbleSkin(target: BubbleSkinTarget): BubbleSkinView | null {
  const doc = useOwnerDocument();
  const supported = useBubblesSupported(target.hostId);
  const ref = useTargetRef(target, supported);
  const sha = ref?.sha256 ?? null;
  const pack = useBubbles((s) => (sha ? s.packs[sha] : undefined));
  useEffect(() => {
    if (sha) ensurePack(target.hostId, sha);
  }, [sha, target.hostId]);
  const scheme = useSyncExternalStore(watchAppScheme, appSchemeNow, appSchemeNow);
  const [hoverPlay] = useModulePref<boolean>(CHAT_BUBBLES_MODULE, HOVER_PLAY_PREF, false);
  const side = target.role === "owner" ? "right" : "left";
  const mode = scheme === "dark" ? "dark" : "light";
  const viewer = useViewerColors(target.hostId, sha, mode);
  return useMemo(() => {
    if (!sha || pack?.state !== "ready") return null;
    const page = pageColors(doc, mode);
    const skin = bubbleSkin(pack.pack, sha, { mode, side, url: (p) => pack.urls.get(p), pageBg: page.bg, fallbackText: page.text, narrow: target.narrow, colors: viewer });
    if (!skin.body) return null;
    return view(skin, hoverPlay);
  }, [sha, pack, mode, side, target.narrow, hoverPlay, viewer, doc]);
}

/** cutex-client's skin as the slot's view: the border-image layers plus the canvas layers that replace them. */
function view(s: BubbleSkin, playOnHover: boolean): BubbleSkinView {
  return { key: s.key, box: s.box, body: s.body, over: s.over, frames: s.frames, anim: s.anim, outlineRadius: s.outlineRadius, playOnHover,
    paint: { nine: s.nine, density: s.density, mirror: s.mirror, body: s.canvas.body, over: s.canvas.over } };
}

/** What a preview reports beside its skin: the pack's own readability, and why the viewer's colours were not used as set. */
export interface PackSkinResult { skin: BubbleSkinView | null; state: PackState | undefined; textOk: boolean; fallback: BubbleColorFallback | null; linkFallback: boolean }

/**
 * A pack drawn for a preview (settings cards, 气泡库): its skin in `mode` (default: the app's), on `side`, with the
 * viewer's kept colours — or `opts.colors` (the colour editor's choice under the pointer).
 */
export function usePackSkin(hostId: string, sha: string | null, side: "left" | "right", opts: { mode?: "light" | "dark"; narrow?: boolean; colors?: BubbleColorMode } = {}): PackSkinResult {
  const doc = useOwnerDocument();
  const pack = useBubbles((s) => (sha ? s.packs[sha] : undefined));
  useEffect(() => {
    if (sha) ensurePack(hostId, sha);
  }, [sha, hostId]);
  const scheme = useSyncExternalStore(watchAppScheme, appSchemeNow, appSchemeNow);
  const mode = opts.mode ?? (scheme === "dark" ? "dark" : "light");
  const narrow = !!opts.narrow;
  const kept = useViewerColors(hostId, sha, mode);
  const colors = opts.colors ?? kept;
  return useMemo(() => {
    if (!sha || pack?.state !== "ready") return { skin: null, state: pack, textOk: true, fallback: null, linkFallback: false };
    const page = mode === scheme ? pageColors(doc, mode) : PREVIEW_PAGE[mode];
    const s = bubbleSkin(pack.pack, sha, { mode, side, url: (p) => pack.urls.get(p), pageBg: page.bg, fallbackText: page.text, narrow, colors });
    return { skin: s.body ? view(s, true) : null, state: pack, textOk: s.textOk, fallback: s.colorFallbackReason, linkFallback: s.linkColorFallback };
  }, [sha, pack, mode, scheme, side, narrow, colors, doc]);
}
