// Scroll-linked animations of the 花名册's stuck titles (components/RosterStick), kept per element (and pseudo-element)
// across plans (owner 2026-12-10: 「科研 / 开发」 jumped by a pixel while hovering Settings or typing).
// - Their progress is in scroll px over a fixed span (slideFrame): on the list's ScrollTimeline every keyframe was a
//   share of the whole scroll range, so a row anywhere changing the list's height moved every stuck title until the
//   next plan reached the compositor.
// - A new plan updates keyframes and ranges in place instead of cancelling and starting new animations (a new one is
//   pending for a frame), and keyframes that did not change are not sent again.

type RangeOffset = { rangeName: "cover"; offset: CSSNumericValue };
type Range = { rangeStart: RangeOffset; rangeEnd: RangeOffset };
type SlideOptions = KeyframeAnimationOptions & { timeline: AnimationTimeline; pseudoElement?: string } & Partial<Range>;
type ScrollTimelineCtor = new (options: { source: Element; axis: "block" }) => AnimationTimeline;
type ViewTimelineCtor = new (options: { subject: Element; axis: "block" }) => AnimationTimeline;

/** Where a slide runs: its timeline and (on a ViewTimeline) the px range its progress spans. */
export interface SlideOn {
  timeline: AnimationTimeline;
  range: Range | null;
}

/** The plan's timeline, and the scroll its keyframes span: progress 0 is scroll 0, progress 1 is scroll `max`. */
export interface SlideFrame {
  on: SlideOn;
  max: number;
}


/** The span the keyframes cover: the scroll range plus headroom, in steps (unchanged while rows come and go). */
export function slideSpan(maxScroll: number): number {
  return Math.ceil((maxScroll + 2048) / 4096) * 4096;
}

/**
 * The plan's timeline, or null without scroll-driven animations.
 * - ViewTimeline (Chromium 115+) of the list's first group (`subject`, at `subjectTop` in the list's content; kept in
 *   `cache`), its range in px: its `cover` range starts where the subject's top meets the list's bottom edge (scroll
 *   subjectTop − viewHeight), so [cover viewHeight − subjectTop, + span] is scroll [0, span] whatever the list's height.
 *   `viewHeight`: the list's exact (fractional) height, as the timeline measures it — not clientHeight (whole px; the
 *   stack sat a tenth of a pixel high at 1.25×).
 * - ScrollTimeline only (older engines): progress is a share of the list's scroll range, as before.
 */
export function slideFrame(win: Window, nav: HTMLElement, subject: HTMLElement, subjectTop: number, viewHeight: number, maxScroll: number, cache: WeakMap<Element, AnimationTimeline>): SlideFrame | null {
  const w = win as unknown as { ViewTimeline?: ViewTimelineCtor; ScrollTimeline?: ScrollTimelineCtor; CSS?: { px?: (n: number) => CSSNumericValue } };
  const px = w.CSS?.px;
  if (w.ViewTimeline && px) {
    let timeline = cache.get(subject);
    if (!timeline) cache.set(subject, (timeline = new w.ViewTimeline({ subject, axis: "block" })));
    const max = slideSpan(maxScroll);
    const start = viewHeight - subjectTop;
    return { on: { timeline, range: { rangeStart: { rangeName: "cover", offset: px(start) }, rangeEnd: { rangeName: "cover", offset: px(start + max) } } }, max };
  }
  if (!w.ScrollTimeline) return null;
  let timeline = cache.get(nav);
  if (!timeline) cache.set(nav, (timeline = new w.ScrollTimeline({ source: nav, axis: "block" })));
  return { on: { timeline, range: null }, max: maxScroll };
}

interface Slide {
  animation: Animation;
  timeline: AnimationTimeline;
  sig: string;
  rangeSig: string;
}

const rangeSig = (range: Range | null) => (range ? `${range.rangeStart.offset.toString()} ${range.rangeEnd.offset.toString()}` : "");

export class ScrollSlides {
  private live = new Map<Element, Map<string, Slide>>();
  private seen = new Set<Animation>();

  /** Starts a plan: slides not set again before end() are cancelled. */
  begin(): void {
    this.seen.clear();
  }

  /** The element's slide (`frames` null: none). Same element, pseudo-element and timeline: updated in place. */
  set(el: Element, frames: Keyframe[] | null, on: SlideOn, pseudoElement = ""): void {
    if (!frames) return;
    const sig = JSON.stringify(frames);
    const range = rangeSig(on.range);
    let byPseudo = this.live.get(el);
    const had = byPseudo?.get(pseudoElement);
    if (had && had.timeline === on.timeline) {
      if (had.sig !== sig) {
        (had.animation.effect as KeyframeEffect).setKeyframes(frames);
        had.sig = sig;
      }
      if (had.rangeSig !== range) {
        if (on.range) Object.assign(had.animation, on.range);
        had.rangeSig = range;
      }
      this.seen.add(had.animation);
      return;
    }
    had?.animation.cancel();
    const options: SlideOptions = { timeline: on.timeline, fill: "both", easing: "linear", ...(pseudoElement ? { pseudoElement } : {}), ...(on.range ?? {}) };
    const animation = el.animate(frames, options);
    if (!byPseudo) this.live.set(el, (byPseudo = new Map()));
    byPseudo.set(pseudoElement, { animation, timeline: on.timeline, sig, rangeSig: range });
    this.seen.add(animation);
  }

  /** Ends the plan: slides not set in it (a header that stopped stacking, an element React removed) are cancelled. */
  end(): void {
    for (const [el, byPseudo] of this.live) {
      for (const [pseudo, slide] of byPseudo) {
        if (this.seen.has(slide.animation)) continue;
        slide.animation.cancel();
        byPseudo.delete(pseudo);
      }
      if (!byPseudo.size) this.live.delete(el);
    }
  }

  clear(): void {
    for (const byPseudo of this.live.values()) for (const slide of byPseudo.values()) slide.animation.cancel();
    this.live.clear();
    this.seen.clear();
  }
}
