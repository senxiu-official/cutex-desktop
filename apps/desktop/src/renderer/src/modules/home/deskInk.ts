// 自动 text colour on the desktop (./ink): the cover is drawn once on a small canvas the shape of the background box
// (object-fit: cover, the theme's veil over it) and kept (by image, box shape and theme); each widget then reads the
// luminance under its own rectangle and gets dark or light text, plus a soft plate when neither reads well. Measured
// again when the widgets move, the area scrolls or resizes, or the background changes. No canvas (tests, a cover not
// decoded yet): the theme's tone everywhere.
import { useEffect, useState, type RefObject } from "react";
import type { DeskBackdrop } from "./backdrop";
import { coverCrop, customTone, DARK_INK, effectiveInk, LIST_PLATE_BELOW, lumaFromRgba, pickInk, plateFor, PLATE_BELOW, regionStats, themeTone, type DeskInk, type InkTone, type LumaMap, type WidgetInkEff } from "./ink";

export interface WidgetInk {
  tone: InkTone | "custom";
  plate: boolean;
  /** A custom colour's side (light or dark text): the status colours and the plate follow it. */
  side?: InkTone;
}
export type DeskInks = { base: InkTone | "custom"; widgets: Record<string, WidgetInk>; bars: Partial<Record<BarKey, InkTone>> };

const COLS = 48;
const cache = new Map<string, Promise<LumaMap | null>>();

function lumaOf(url: string, boxW: number, boxH: number, theme: InkTone, doc: Document): Promise<LumaMap | null> {
  const rows = Math.max(8, Math.min(96, Math.round((COLS * boxH) / Math.max(1, boxW))));
  const key = `${theme}\n${COLS}x${rows}\n${url}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = new Promise<LumaMap | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = doc.createElement("canvas");
          canvas.width = COLS;
          canvas.height = rows;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx || !img.naturalWidth) return resolve(null);
          const c = coverCrop(img.naturalWidth, img.naturalHeight, boxW, boxH);
          ctx.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, COLS, rows);
          resolve(lumaFromRgba(ctx.getImageData(0, 0, COLS, rows).data, COLS, rows, theme));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    cache.set(key, hit);
    // A few covers × shapes × themes at most.
    while (cache.size > 6) cache.delete(cache.keys().next().value!);
  }
  return hit;
}

/** The window bar's groups over the cover (components/TitleBar `data-window-bar`; the window buttons' capsule included). */
export const BAR_KEYS = ["scope", "search", "page", "actions", "caption"] as const;
export type BarKey = (typeof BAR_KEYS)[number];
const barBox = (bar: Element): Element => (bar.matches(".titlebar-capsule") ? bar : (bar.querySelector(".titlebar-capsule") ?? bar));

const fixed = (tone: WidgetInk["tone"], bars: Partial<Record<BarKey, InkTone>> = {}): DeskInks => ({ base: tone, widgets: {}, bars });

export function useDeskInks(area: RefObject<HTMLElement | null>, backdrop: DeskBackdrop, theme: InkTone, ink: DeskInk, layoutKey: string): DeskInks {
  const cover = backdrop.kind === "cover" ? backdrop.dataUrl : null;
  const [inks, setInks] = useState<DeskInks>(() => fixed(themeTone(theme)));
  const inkKey = JSON.stringify(ink);
  useEffect(() => {
    // Each widget's text: its (or the desktop's) fixed choice, else sampled. The window bar's icons always follow
    // the cover (owner 2026-12-02: the floating bars read like 自动 whatever the text colour is).
    const fixedTone = (mode: DeskInk["mode"], color: string | null): WidgetInk["tone"] | null => (mode === "custom" && color ? "custom" : mode === "light" || mode === "dark" ? mode : null);
    const chosen = fixedTone(ink.mode, ink.color);
    const base = themeTone(theme);
    const el = area.current;
    if (!el) return setInks(fixed(chosen ?? base));
    const doc = el.ownerDocument;
    const win = doc.defaultView;
    if (!win) return;
    let map: LumaMap | null = null;
    let frame = 0;
    let gone = false;
    const measure = () => {
      frame = 0;
      // The background box: the window's backdrop (Parts DesktopBackdrop), else the window.
      const bg = doc.querySelector<HTMLElement>("[data-home-backdrop]")?.getBoundingClientRect() ?? { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight };
      const under = (r: DOMRect) => (map && bg.width > 0 && bg.height > 0 ? regionStats(map, { x: (r.left - bg.left) / bg.width, y: (r.top - bg.top) / bg.height, w: r.width / bg.width, h: r.height / bg.height }) : null);
      const widgets: Record<string, WidgetInk> = {};
      let lightish = 0;
      let total = 0;
      for (const w of el.querySelectorAll<HTMLElement>("[data-desk-widget]")) {
        const id = w.dataset.deskWidget!;
        const shape = w.dataset.shape ?? "card";
        const eff = effectiveInk(ink, id, w.dataset.deskKind ?? "", shape);
        const own = fixedTone(eff.mode, eff.color);
        // A card shown without its card: small list text, the plate comes sooner. A card keeps the theme's colours.
        const below = shape === "card" ? LIST_PLATE_BELOW : PLATE_BELOW;
        const stats = shape === "card" && eff.look === "card" ? null : under(w.getBoundingClientRect());
        let pick: WidgetInk;
        if (own) {
          const side = own === "custom" ? customTone(eff.color!) : own;
          pick = { tone: own, plate: !!stats && plateFor(side, stats, below), ...(own === "custom" ? { side } : {}) };
        } else pick = stats ? pickInk(stats, below) : { tone: base, plate: false };
        widgets[id] = pick;
        if (shape === "card" && eff.look === "card") continue;
        total++;
        if ((pick.side ?? pick.tone) === "light") lightish++;
      }
      const bars: Partial<Record<BarKey, InkTone>> = {};
      for (const bar of doc.querySelectorAll<HTMLElement>("[data-window-bar]")) {
        const key = bar.dataset.windowBar as BarKey;
        if (!BAR_KEYS.includes(key)) continue;
        const r = barBox(bar).getBoundingClientRect();
        const stats = r.width > 0 && r.height > 0 ? under(r) : null;
        if (stats) bars[key] = pickInk(stats).tone;
      }
      // Text outside a widget (the 「N 个被 Shelf 挡住」 note): what most widgets use.
      const next: DeskInks = { base: chosen ?? (total ? (lightish * 2 >= total ? "light" : "dark") : base), widgets, bars };
      setInks((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    const soon = () => {
      if (!frame && !gone) frame = win.requestAnimationFrame(measure);
    };
    soon();
    if (cover) {
      const box = doc.querySelector<HTMLElement>("[data-home-backdrop]")?.getBoundingClientRect() ?? { width: win.innerWidth, height: win.innerHeight };
      void lumaOf(cover, box.width, box.height, theme, doc).then((m) => {
        map = m;
        soon();
      });
    }
    const scroller = el.closest<HTMLElement>("[data-home-content]");
    scroller?.addEventListener("scroll", soon, { passive: true });
    win.addEventListener("resize", soon);
    // The bars change width with the sidebar or the search going compact.
    const titlebar = doc.querySelector("[data-window-titlebar]");
    // The desk's own window: a desk window's bars live in its realm (multi-window).
    const ro = cover && titlebar && win.ResizeObserver ? new win.ResizeObserver(soon) : null;
    if (titlebar && ro) for (const bar of titlebar.querySelectorAll("[data-window-bar]")) ro.observe(bar);
    return () => {
      gone = true;
      ro?.disconnect();
      scroller?.removeEventListener("scroll", soon);
      win.removeEventListener("resize", soon);
      if (frame) win.cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, cover, theme, inkKey, layoutKey]);
  return inks;
}

/**
 * The window bar's tone over the desktop on <html> (styles.css `:root[data-desk-state="empty"]`, components/TitleBar
 * caption symbols): `data-bar-ink` the default (the theme's), `data-bar-ink-<bar>` what the cover under each group asks.
 * On the <html> of the window the desk is drawn in (`area`'s document: the main window's or a desk window's).
 */
export function useBarInks(area: RefObject<HTMLElement | null>, bars: DeskInks["bars"], theme: InkTone): void {
  const key = JSON.stringify(bars);
  useEffect(() => {
    const root = area.current?.ownerDocument.documentElement;
    if (!root) return;
    root.dataset.barInk = themeTone(theme);
    for (const k of BAR_KEYS) {
      const name = `barInk${k[0]!.toUpperCase()}${k.slice(1)}`;
      const tone = bars[k];
      if (tone) root.dataset[name] = tone;
      else delete root.dataset[name];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, theme]);
  useEffect(() => {
    // Taken now: the ref is already cleared when the clean-up runs.
    const root = area.current?.ownerDocument.documentElement;
    return () => {
      if (!root) return;
      delete root.dataset.barInk;
      for (const k of BAR_KEYS) delete root.dataset[`barInk${k[0]!.toUpperCase()}${k.slice(1)}`];
    };
  }, [area]);
}

/** The inline variables of a custom colour / an accent (on the desk area or one widget; home.css reads them). */
export function inkStyle(ink: Pick<WidgetInkEff, "mode" | "color" | "accent">): Record<string, string> {
  const out: Record<string, string> = {};
  if (ink.mode === "custom" && ink.color) {
    out["--home-ink-custom"] = ink.color;
    out["--home-ink-custom-shadow"] = customTone(ink.color) === "light" ? "var(--home-ink-shadow-dark-edge)" : "var(--home-ink-shadow-light-glow)";
  }
  if (ink.accent) out["--home-ink-accent"] = ink.accent;
  return out;
}

/**
 * The colour 自动 shows now (the desk's majority tone: white or the dark ink), where 自定义 starts (owner 2026-12-02:
 * a fixed yellow start read poorly on a light cover). No desk on screen: the theme's.
 */
export function currentInkColor(theme: InkTone, doc: Document = document): string {
  const tone = doc.querySelector<HTMLElement>(".desk-area[data-ink]")?.dataset.ink;
  return (tone === "light" || tone === "dark" ? tone : themeTone(theme)) === "light" ? "#ffffff" : DARK_INK;
}
