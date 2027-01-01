// A chat bubble a module may skin (`timeline.bubbleSkin`, contract 1.36, docs/desktop-modules.md §33; owner 2026-12-07
// 聊天气泡). Without an enabled item, or when the item returns null, it is the plain element it always was. With a
// skin, the element keeps its content and DOM (selection, links, the context menu, folding stay on it) and gains:
//   1. the body layer under the text (z-index -1, pointer-events none);
//   2. the content;
//   3. the overlay layer above the text (the animated pack's figure lives there; pointer-events none): its cover frame,
//      or its frames while the pointer is over the bubble when the owner turned hover play on (never under reduced
//      motion, never while the page is hidden);
//   4. the failure ring above both, so a failed send still reads as failed.
// The skin's `box` replaces the element's padding / background and adds the outset as margins, so art reaching outside
// the bubble is not clipped by the column or laid over the row above. A narrow column (< 360 px) is measured here and
// passed on: the item cuts outsets past 12 px there.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { nineLayerStyle, ninePlan, paintNine } from "@cutex-desktop/cutex-client/bubble";
import { useSlot } from "../modules/react";
import type { AppSlotEntry } from "../modules/slots";
import type { BubblePaint, BubbleSkinTarget, BubbleSkinView } from "../modules/slots";
import { sharedResizeObserver } from "../lib/resizeHub";
import { reducedMotion } from "../lib/motion";
import { ownerWindowOf } from "../lib/ownerWindow";

/** A conversation column narrower than this (px) is narrow for a skin (plan §2.3). */
export const NARROW_BUBBLE_COLUMN = 360;

type Target = Omit<BubbleSkinTarget, "narrow">;
type DivProps = Omit<HTMLAttributes<HTMLDivElement>, "className" | "style" | "children">;

export interface SkinnedBubbleProps extends DivProps {
  /** null: never skinned (e.g. a sub-agent view). */
  target: Target | null;
  /** The built-in look. */
  className: string;
  /** What stays when skinned: width, font, selection (no padding, border or background). */
  skinnedClassName: string;
  failed?: boolean;
  children: ReactNode;
}

export function SkinnedBubble({ target, className, skinnedClassName, failed = false, children, ...rest }: SkinnedBubbleProps) {
  const entry = useSlot("timeline.bubbleSkin")[0];
  if (!entry || !target) return <div {...rest} className={className}>{children}</div>;
  return <WithSkin key={entry.item.id} entry={entry} target={target} className={className} skinnedClassName={skinnedClassName} failed={failed} rest={rest}>{children}</WithSkin>;
}

/** The parent's width is under NARROW_BUBBLE_COLUMN (measured; false until laid out). */
function useNarrowParent(): [(el: HTMLElement | null) => void, boolean] {
  const [narrow, setNarrow] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    const parent = el?.parentElement;
    if (!parent) return;
    const apply = (w: number) => { if (w > 0) setNarrow(w < NARROW_BUBBLE_COLUMN); };
    apply(parent.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const ro = sharedResizeObserver((entries) => { const e = entries[entries.length - 1]; if (e) apply(e.contentRect.width); });
    ro.observe(parent);
    stop.current = () => ro.disconnect();
  }, []);
  useEffect(() => () => stop.current?.(), []);
  return [ref, narrow];
}

function WithSkin({ entry, target, className, skinnedClassName, failed, rest, children }: { entry: AppSlotEntry<"timeline.bubbleSkin">; target: Target; className: string; skinnedClassName: string; failed: boolean; rest: DivProps; children: ReactNode }): ReactNode {
  const [measure, narrow] = useNarrowParent();
  const skin = entry.item.useSkin({ ...target, narrow });
  return <BubbleSkinBox {...rest} boxRef={measure} skin={skin} className={skin ? skinnedClassName : className} failed={failed}>{children}</BubbleSkinBox>;
}

/**
 * The layered element for a resolved skin (null = plain `className`). Also the previews' (settings cards, 气泡库): the
 * same layers as the timeline.
 */
export function BubbleSkinBox({ skin, className, failed = false, boxRef, children, ...rest }: DivProps & { skin: BubbleSkinView | null; className: string; failed?: boolean; boxRef?: (el: HTMLElement | null) => void; children: ReactNode }) {
  const [hover, setHover] = useState(false);
  const playable = !!skin?.playOnHover && !!skin.anim && skin.frames.length > 1;
  return (
    <div
      {...rest}
      ref={boxRef}
      className={className}
      style={skin ? (skin.box as CSSProperties) : undefined}
      data-bubble-skin={skin ? skin.key : undefined}
      onPointerEnter={playable ? () => setHover(true) : undefined}
      onPointerLeave={playable ? () => setHover(false) : undefined}
    >
      {skin && (skin.paint?.body && canvasLayers()
        ? <CanvasLayer key="body" kind="body" plan={skin.paint} layer={skin.paint.body} />
        : skin.body && <span key="body" aria-hidden data-skin-layer="body" style={skin.body as CSSProperties} />)}
      {children}
      {skin && (skin.paint?.over && canvasLayers()
        ? <CanvasLayer key="over" kind="over" plan={skin.paint} layer={skin.paint.over} skin={skin} playing={playable && hover} />
        : skin.over && <OverLayer key="over" skin={skin} playing={playable && hover} />)}
      {skin && failed && <span key="ring" aria-hidden data-skin-layer="failed" className="pointer-events-none absolute inset-0 z-[2] border-2 border-danger/70" style={{ borderRadius: skin.outlineRadius }} />}
    </div>
  );
}

/** The overlay at its cover frame; frames advance by elapsed time while `playing` (reduced motion: the cover only). */
function OverLayer({ skin, playing }: { skin: BubbleSkinView; playing: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    const anim = skin.anim;
    if (!el || !anim || !playing || reducedMotion()) return;
    const doc = el.ownerDocument;
    const t0 = performance.now();
    let shown = -1;
    const tick = () => {
      if (doc.hidden) return;
      const step = Math.floor((performance.now() - t0) / anim.frameMs);
      const i = anim.loops > 0 && step >= anim.loops * skin.frames.length ? skin.frames.length - 1 : step % skin.frames.length;
      if (i !== shown) { shown = i; el.style.borderImageSource = `url("${skin.frames[i]}")`; }
    };
    tick();
    const timer = setInterval(tick, anim.frameMs);
    const cover = skin.frames[Math.max(0, Math.min(skin.frames.length - 1, anim.cover - 1))];
    return () => { clearInterval(timer); if (cover) el.style.borderImageSource = `url("${cover}")`; };
  }, [skin, playing]);
  return <span ref={ref} aria-hidden data-skin-layer="over" style={skin.over as CSSProperties} />;
}

// ---------------------------------------------------------------- canvas layers (seam-free; cutex-client ninePlan / paintNine)
// After the phone's (packages/cutex-mobile/src/bubbles/react.tsx): each layer is a canvas sized in device pixels from its
// CSS box (ResizeObserver; scale = device-pixel width ÷ CSS width), painted by whole-pixel pieces with the mirror drawn
// in. Until it has painted, and off screen (bitmap released), the border-image fallback shows, so a bubble is never blank.

/** A 2D canvas and ResizeObserver are there (not jsdom). */
const canvasLayers = (): boolean => typeof ResizeObserver !== "undefined" && typeof CanvasRenderingContext2D !== "undefined";

const decoded = new Map<string, HTMLImageElement>();
const decoding = new Map<string, Promise<HTMLImageElement>>();
/** A layer picture (a blob: URL of the pack), decoded once per URL. */
function layerImage(url: string): Promise<HTMLImageElement> {
  const done = decoded.get(url);
  if (done) return Promise.resolve(done);
  let p = decoding.get(url);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => { decoded.set(url, img); decoding.delete(url); resolve(img); };
      img.onerror = () => { decoding.delete(url); reject(new Error("bubble picture did not load")); };
      img.src = url;
    });
    decoding.set(url, p);
  }
  return p;
}

class LayerPainter {
  private w = 0;
  private h = 0;
  private scale = 1;
  private onScreen = true;
  private painted = false;
  constructor(private cv: HTMLCanvasElement, private fallback: HTMLElement, private plan: BubblePaint, private url: string) {}
  resize(w: number, h: number, scale: number): void { this.w = w; this.h = h; this.scale = scale; this.paint(); }
  setUrl(url: string): void { this.url = url; this.fallback.style.borderImageSource = `url("${url}")`; this.paint(); }
  setOnScreen(on: boolean): void {
    this.onScreen = on;
    if (on) return this.paint();
    this.cv.width = 0; this.cv.height = 0;
    this.show(false);
  }
  private show(painted: boolean): void {
    if (this.painted === painted) return;
    this.painted = painted;
    this.fallback.style.visibility = painted ? "hidden" : "";
    this.cv.style.visibility = painted ? "" : "hidden";
  }
  paint(): void {
    if (!this.onScreen || this.w <= 0 || this.h <= 0) return;
    const url = this.url;
    const img = decoded.get(url);
    if (!img) { void layerImage(url).then(() => { if (this.url === url) this.paint(); }, () => undefined); return; }
    if (this.cv.width !== this.w) this.cv.width = this.w;
    if (this.cv.height !== this.h) this.cv.height = this.h;
    const ctx = this.cv.getContext("2d");
    if (!ctx) return;
    const pieces = ninePlan({ width: img.naturalWidth, height: img.naturalHeight }, this.plan.nine, this.plan.density, this.w, this.h, this.scale);
    paintNine(ctx, img, pieces, this.w, this.h, this.plan.mirror);
    this.show(true);
  }
}

/**
 * One canvas layer. The overlay sits on its cover frame; with `playing` (hover play on, the pointer over the bubble,
 * no reduced motion, page visible) its frames advance by elapsed time, and it returns to the cover afterwards.
 */
function CanvasLayer({ kind, plan, layer, skin, playing = false }: { kind: "body" | "over"; plan: BubblePaint; layer: NonNullable<BubblePaint["body"]>; skin?: BubbleSkinView; playing?: boolean }) {
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const fbRef = useRef<HTMLSpanElement | null>(null);
  const painter = useRef<LayerPainter | null>(null);
  useEffect(() => {
    const cv = cvRef.current, fb = fbRef.current;
    if (!cv || !fb) return;
    // The window the bubble is drawn in (a desk window has its own scale and observers).
    const win = ownerWindowOf(cv);
    const p = new LayerPainter(cv, fb, plan, layer.url);
    painter.current = p;
    const ro = new win.ResizeObserver((entries) => {
      const e = entries[entries.length - 1]!;
      const css = e.contentRect;
      const dpr = win.devicePixelRatio || 1;
      const dev = e.devicePixelContentBoxSize?.[0];
      const fits = !!dev && Math.abs(dev.inlineSize - css.width * dpr) <= 2 && Math.abs(dev.blockSize - css.height * dpr) <= 2;
      const w = fits ? dev!.inlineSize : Math.round(css.width * dpr);
      const h = fits ? dev!.blockSize : Math.round(css.height * dpr);
      p.resize(w, h, css.width > 0 ? w / css.width : dpr);
    });
    try { ro.observe(cv, { box: "device-pixel-content-box" }); } catch { ro.observe(cv); }
    // A scale change (another monitor, zoom) need not change the observed box: re-measure from the CSS size then.
    let mq: MediaQueryList | null = null;
    const onScale = () => {
      const css = cv.getBoundingClientRect();
      const dpr = win.devicePixelRatio || 1;
      if (css.width > 0) p.resize(Math.round(css.width * dpr), Math.round(css.height * dpr), Math.round(css.width * dpr) / css.width);
      watchScale();
    };
    const watchScale = () => {
      mq?.removeEventListener("change", onScale);
      // A narrow window, not `(resolution: Xdppx)`: the ratio can be 1.0000000298, which an exact query never matches.
      const r = win.devicePixelRatio || 1;
      mq = typeof win.matchMedia === "function" ? win.matchMedia(`(min-resolution: ${r - 0.005}dppx) and (max-resolution: ${r + 0.005}dppx)`) : null;
      mq?.addEventListener("change", onScale);
    };
    watchScale();
    const io = typeof win.IntersectionObserver !== "undefined" ? new win.IntersectionObserver((es) => { const e = es[es.length - 1]; if (e) p.setOnScreen(e.isIntersecting); }, { rootMargin: "200px" }) : null;
    io?.observe(cv);
    return () => { ro.disconnect(); io?.disconnect(); mq?.removeEventListener("change", onScale); painter.current = null; };
  }, [plan, layer]);
  const anim = kind === "over" ? skin?.anim ?? null : null;
  const frames = kind === "over" ? skin?.frames ?? null : null;
  useEffect(() => {
    const p = painter.current;
    if (!p || !anim || !frames || !playing || frames.length < 2 || reducedMotion()) return;
    for (const u of frames) void layerImage(u).catch(() => undefined);
    const doc = cvRef.current?.ownerDocument ?? document;
    const t0 = performance.now();
    let shown = -1;
    const tick = () => {
      if (doc.hidden) return;
      const step = Math.floor((performance.now() - t0) / anim.frameMs);
      const i = anim.loops > 0 && step >= anim.loops * frames.length ? frames.length - 1 : step % frames.length;
      if (i !== shown) { shown = i; p.setUrl(frames[i]!); }
    };
    tick();
    const timer = setInterval(tick, anim.frameMs);
    return () => { clearInterval(timer); p.setUrl(layer.url); };
  }, [anim, frames, playing, layer]);
  const fallback: CSSProperties = {
    position: "absolute", inset: 0, boxSizing: "border-box",
    ...(nineLayerStyle(layer.url, plan.nine, plan.density) as CSSProperties),
    ...(plan.mirror ? { transform: "scaleX(-1)" } : {}),
  };
  return (
    <span aria-hidden data-skin-layer={kind} data-skin-canvas="" style={layer.style as CSSProperties}>
      <span ref={fbRef} style={fallback} />
      <canvas ref={cvRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", visibility: "hidden" }} />
    </span>
  );
}
