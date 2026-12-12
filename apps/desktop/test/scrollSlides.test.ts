// The 花名册's stuck-title slides (lib/scrollSlides; owner 2026-12-10: 「科研 / 开发」 jumped by a pixel while hovering
// Settings or typing): progress in scroll px over a fixed span on a ViewTimeline, and keyframes changed in place.
import { describe, expect, it, vi } from "vitest";
import { ScrollSlides, slideFrame, slideSpan, type SlideOn } from "../src/renderer/src/lib/scrollSlides";

const px = (n: number) => ({ value: n, unit: "px", toString: () => `${n}px` }) as unknown as CSSNumericValue;

function fakeEl() {
  const made: { frames: Keyframe[]; options: Record<string, unknown>; cancel: ReturnType<typeof vi.fn>; setKeyframes: ReturnType<typeof vi.fn>; anim: Record<string, unknown> }[] = [];
  const el = {
    animate: vi.fn((frames: Keyframe[], options: Record<string, unknown>) => {
      const cancel = vi.fn(), setKeyframes = vi.fn();
      const anim: Record<string, unknown> = { cancel, effect: { setKeyframes } };
      made.push({ frames, options, cancel, setKeyframes, anim });
      return anim;
    }),
  };
  return { el: el as unknown as Element, made };
}

const frames = (y: number): Keyframe[] => [{ transform: "translateY(0px)", offset: 0 }, { transform: `translateY(${y}px)`, offset: 1 }];

describe("slideSpan", () => {
  it("covers the scroll range with headroom and stays put while the list changes a little", () => {
    expect(slideSpan(5000)).toBeGreaterThanOrEqual(5000 + 2048);
    expect(slideSpan(5000)).toBe(slideSpan(5100));
    expect(slideSpan(5000) % 4096).toBe(0);
  });
});

describe("slideFrame", () => {
  it("ViewTimeline of the first group: px range from scroll 0 to the span, kept per subject", () => {
    const made: unknown[] = [];
    const win = { ViewTimeline: class { constructor(o: unknown) { made.push(o); } }, CSS: { px } } as unknown as Window;
    const nav = {} as HTMLElement, subject = {} as HTMLElement;
    const cache = new WeakMap<Element, AnimationTimeline>();
    const f = slideFrame(win, nav, subject, 12, 416.1, 5000, cache)!;
    expect(f.max).toBe(slideSpan(5000));
    expect(f.on.range!.rangeStart.rangeName).toBe("cover");
    expect(f.on.range!.rangeStart.offset.toString()).toBe(`${416.1 - 12}px`);
    expect(f.on.range!.rangeEnd.offset.toString()).toBe(`${416.1 - 12 + slideSpan(5000)}px`);
    expect(slideFrame(win, nav, subject, 12, 416.1, 5300, cache)!.on.timeline).toBe(f.on.timeline);
    expect(made).toHaveLength(1);
  });
  it("ScrollTimeline only: a share of the scroll range, as before; neither: nothing slides", () => {
    const win = { ScrollTimeline: class {} } as unknown as Window;
    const f = slideFrame(win, {} as HTMLElement, {} as HTMLElement, 0, 400, 5000, new WeakMap())!;
    expect(f).toMatchObject({ max: 5000, on: { range: null } });
    expect(slideFrame({} as Window, {} as HTMLElement, {} as HTMLElement, 0, 400, 5000, new WeakMap())).toBeNull();
  });
});

describe("ScrollSlides", () => {
  const on = (timeline: object, start = 400): SlideOn => ({ timeline: timeline as AnimationTimeline, range: { rangeStart: { rangeName: "cover", offset: px(start) }, rangeEnd: { rangeName: "cover", offset: px(start + 8192) } } });

  it("one animation per element and pseudo-element; a new plan changes its keyframes in place, unchanged ones are not sent", () => {
    const slides = new ScrollSlides();
    const { el, made } = fakeEl();
    const tl = {};
    slides.begin();
    slides.set(el, frames(10), on(tl));
    slides.set(el, frames(1), on(tl), "::after");
    slides.end();
    expect(made).toHaveLength(2);
    expect(made[0]!.options).toMatchObject({ timeline: tl, fill: "both", easing: "linear" });
    expect(made[1]!.options.pseudoElement).toBe("::after");
    slides.begin();
    slides.set(el, frames(10), on(tl));
    slides.set(el, frames(2), on(tl), "::after");
    slides.end();
    expect(made).toHaveLength(2);
    expect(made[0]!.setKeyframes).not.toHaveBeenCalled();
    expect(made[1]!.setKeyframes).toHaveBeenCalledWith(frames(2));
    for (const m of made) expect(m.cancel).not.toHaveBeenCalled();
  });

  it("a moved range is assigned to the same animation; a slide not set again is cancelled; a new timeline starts afresh", () => {
    const slides = new ScrollSlides();
    const { el, made } = fakeEl();
    const a = fakeEl();
    const tl = {};
    slides.begin();
    slides.set(el, frames(10), on(tl));
    slides.set(a.el, frames(5), on(tl));
    slides.end();
    slides.begin();
    slides.set(el, frames(10), on(tl, 380));
    slides.end();
    expect((made[0]!.anim.rangeStart as { offset: CSSNumericValue }).offset.toString()).toBe("380px");
    expect(a.made[0]!.cancel).toHaveBeenCalled();
    slides.begin();
    slides.set(el, frames(10), on({}));
    slides.end();
    expect(made[0]!.cancel).toHaveBeenCalled();
    expect(made).toHaveLength(2);
    slides.clear();
    expect(made[1]!.cancel).toHaveBeenCalled();
  });
});
