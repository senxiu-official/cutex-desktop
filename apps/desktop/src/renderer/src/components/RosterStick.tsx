// The 花名册's sticky headers (lib/rosterStick; owner 2026-11-18 「我始终能看见所有分区标题」). The real 文件夹 / 系统行
// headers of groups above the view stack at the top edge, those below at the bottom edge, moved by scroll-linked
// animations run by the compositor (no script per scroll; lib/scrollSlides: progress in scroll px, so a list changing
// height does not move them, and a new plan changes their keyframes in place). The plan is redone only when the
// list's size or contents change. A click on a header while it sits in a stack brings its group into view
// (opening it if folded, through its own toggle) instead of folding it. Groups left out for space (small windows
// only) are behind one 「+N」 row with a menu of them. Without ScrollTimeline (older engine) the headers fall back to
// plain CSS sticky at the top (styles.css; nav[data-stick-js] marks the animated mode).
import { useLayoutEffect, useRef, useState } from "react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { openMenuAbove } from "../lib/contextMenu";
import { ownerWindowOf, resizeObserverFor } from "../lib/ownerWindow";
import { ScrollSlides, slideFrame, type SlideOn } from "../lib/scrollSlides";
import { bottomKeys, coverKeys, lineKeys, stickReach, hiddenOverflow, moreBottom, moreKeys, nestStickTops, planStack, spanStickHeaders, stuckAt, type EdgeHeader } from "../lib/rosterStick";

/** The height of the 「+N」 row (a header row's height). */
const MORE_HEIGHT = 28;
const MENU_OWNER = "roster-stick-more";

type TimelineCtor = new (options: { source: Element; axis: "block" }) => AnimationTimeline;

const groupsOf = (nav: HTMLElement) => [...nav.querySelectorAll<HTMLElement>(":scope > section[data-stick-group]")];
const headerOf = (section: HTMLElement) => section.querySelector<HTMLElement>(":scope > [data-stick]");
const toggleOf = (section: HTMLElement) => headerOf(section)?.querySelector<HTMLElement>("button[aria-expanded]") ?? null;

/**
 * An element's top in the list's content (scroll 0), as laid out — fractional, never rounded: a stuck title sits at
 * its slot only when its shift is computed from its real place (rounded, it was off by the place's fraction, which
 * changed whenever a row above it changed height).
 */
function exactTop(el: HTMLElement, nav: HTMLElement, box: DOMRect): number {
  return el.getBoundingClientRect().top - box.top + nav.scrollTop - nav.clientTop;
}

/**
 * Dev only, `?rosterTrace` (owner 2026-12-10 jitter: what changes the 花名册 while you hover Settings or type): once a
 * second, how many changes the list saw (by kind and element), whether its height changed, and each re-plan.
 */
function rosterTrace(win: Window, holder: HTMLElement): { plan(maxScroll: number, tops: number[]): void; stop(): void } | null {
  if (!new URLSearchParams(win.location.search).has("rosterTrace")) return null;
  const counts = new Map<string, number>();
  let height = -1;
  const what = (n: Node) => (n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest<HTMLElement>("[data-session-id], [data-stick], section[data-stick-group]");
  const observer = new (win as Window & typeof globalThis).MutationObserver((records) => {
    for (const r of records) {
      const at = what(r.target);
      const key = `${r.type}${r.attributeName ? `:${r.attributeName}` : ""} @ ${at?.dataset.sessionId ?? at?.dataset.stickGroup ?? at?.dataset.stick ?? "list"}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  });
  observer.observe(holder, { subtree: true, childList: true, attributes: true, characterData: true });
  const timer = win.setInterval(() => {
    const nav = holder.querySelector<HTMLElement>('nav[data-sidebar-roster="roster"]');
    const now = nav?.scrollHeight ?? 0;
    if (counts.size || now !== height) console.debug("[rosterTrace]", { height: now, heightChanged: height >= 0 && now !== height, changes: Object.fromEntries(counts) });
    height = now;
    counts.clear();
  }, 1000);
  return {
    plan: (maxScroll, tops) => console.debug("[rosterTrace] plan", { maxScroll, tops: tops.map((t) => Math.round(t * 100) / 100) }),
    stop: () => {
      observer.disconnect();
      win.clearInterval(timer);
    },
  };
}

/** Sets a custom property only when it changes (no style invalidation for an unchanged plan). */
function setStyle(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

/** Scroll so the group starts right under the top stack (`above`: the stack's height above its header). */
function scrollToGroup(nav: HTMLElement, section: HTMLElement, above: number): void {
  const top = section.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop - above;
  const win = ownerWindowOf(nav);
  const reduce = typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  nav.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
}

export function RosterStick() {
  const { t } = useI18n();
  const anchor = useRef<HTMLSpanElement>(null);
  const [more, setMore] = useState<{ bottom: number; below: { id: string; label: string }[] } | null>(null);
  const jumpRef = useRef<(id: string) => void>(() => {});
  // The 「+N」 row's element and (re)attaching its scroll-linked slide (lib/rosterStick moreKeys) when it mounts.
  const moreRef = useRef<HTMLDivElement>(null);
  const attachMoreRef = useRef<() => void>(() => {});
  const shows = more !== null;
  useLayoutEffect(() => attachMoreRef.current(), [shows]);

  useLayoutEffect(() => {
    const holder = anchor.current?.parentElement;
    if (!holder) return;
    const win = ownerWindowOf(holder);
    const Timeline = (win as unknown as { ScrollTimeline?: TimelineCtor }).ScrollTimeline;
    // Every title's slide, its band's edge line (styles.css: its ::after) and each 项目 title's cover: kept across plans
    // and updated in place (lib/scrollSlides; a re-created animation moved the stuck titles for a frame).
    const slides = new ScrollSlides();
    // The slides' timeline (lib/scrollSlides slideFrame), kept while its list and first group live.
    const timelines = new WeakMap<Element, AnimationTimeline>();
    // 「+N」: the list's scroll listener while there are left-out groups.
    let unscroll: (() => void) | null = null;
    let raf = 0;
    let bypass = false;
    // The last plan's inputs: the roster re-renders often (rows, counts); the plan is redone only when they change.
    let last = "";
    // Element identity is part of the inputs: a header React mounts anew needs its animation again.
    const ids = new WeakMap<HTMLElement, number>();
    let nextId = 0;
    const idOf = (el: HTMLElement | null) => (el ? (ids.get(el) ?? (ids.set(el, ++nextId), nextId)) : 0);
    // Per group: the top stack's height above its header when it is brought into view (its top slot).
    let aboveOf = new Map<string, number>();
    let markedNav: HTMLElement | null = null;
    const stacked = new Set<HTMLElement>();
    // Groups whose box reaches past their end so their title stays CSS-sticky in the top stack (styles.css --stick-reach).
    const reaching = new Set<HTMLElement>();
    // 「+N」 slides with the titles under it on the same timeline (no script per scroll; owner 2026-11-19); set when it
    // mounts and again by every plan while it is shown.
    let moreSlide: { frames: Keyframe[]; on: SlideOn } | null = null;
    const attachMore = () => {
      const el = moreRef.current;
      if (el && moreSlide) slides.set(el, moreSlide.frames, moreSlide.on);
    };
    attachMoreRef.current = attachMore;
    const navOf = () => holder.querySelector<HTMLElement>('nav[data-sidebar-roster="roster"]');
    const traceRoster = import.meta.env.DEV ? rosterTrace(win, holder) : null;

    const jump = (id: string) => {
      const nav = navOf();
      const section = nav && groupsOf(nav).find((s) => s.dataset.stickGroup === id);
      if (!nav || !section) return;
      const toggle = toggleOf(section);
      // After the click being handled (a nested click() on the same button is ignored while its own click runs).
      queueMicrotask(() => {
        if (toggle?.getAttribute("aria-expanded") === "false") {
          bypass = true;
          try {
            toggle.click();
          } finally {
            bypass = false;
          }
        }
        toggle?.focus({ preventScroll: true });
        win.requestAnimationFrame(() => scrollToGroup(nav, section, aboveOf.get(id) ?? 0));
      });
    };
    jumpRef.current = jump;

    let watched = new Set<HTMLElement>();
    const plan = () => {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      const nav = navOf();
      if (markedNav && markedNav !== nav) delete markedNav.dataset.stickJs;
      markedNav = Timeline ? nav : null;
      if (nav && Timeline && nav.dataset.stickJs !== "") nav.dataset.stickJs = "";
      const box = nav?.getBoundingClientRect();
      const groups = nav ? groupsOf(nav) : [];
      // Reuse this scan for resize subscriptions. A row changing inside a group needs no new subscription.
      if (resize) {
        const next = new Set(groups);
        for (const section of watched) if (!next.has(section)) resize.unobserve(section);
        for (const section of next) if (!watched.has(section)) resize.observe(section);
        watched = next;
      }
      const headers: (EdgeHeader & { section: HTMLElement })[] = [];
      for (const section of groups) {
        const header = headerOf(section);
        if (!header || !nav || !box) continue;
        headers.push({ id: section.dataset.stickGroup!, system: section.dataset.stickSystem !== undefined, top: exactTop(section, nav, box), height: header.offsetHeight, section });
      }
      const listHeight = nav?.clientHeight ?? 0;
      const maxScroll = nav ? nav.scrollHeight - nav.clientHeight : 0;
      const stack = planStack(headers, listHeight, MORE_HEIGHT);
      // Nested headers stick under the top stack of their group (cheap; also when the plan below is unchanged).
      if (nav) nestStickTops(nav, Timeline ? (g) => stack.under[g.dataset.stickGroup ?? ""] ?? 0 : undefined);
      // Group titles span the list edge to edge (lib/rosterStick spanStickHeaders).
      if (nav && box) spanStickHeaders(nav, box);
      // 项目 titles (CSS sticky inside their block, under --stick-top): where each leaves its place, for its cover.
      const projects = nav && box ? [...nav.querySelectorAll<HTMLElement>('[data-stick="project"]')].flatMap((header) => {
        const cover = header.querySelector<HTMLElement>(":scope > [data-stick-cover]");
        const block = header.parentElement;
        if (!cover || !block) return [];
        const style = win.getComputedStyle(block);
        const padTop = parseFloat(style.paddingTop) || 0, padBottom = parseFloat(style.paddingBottom) || 0;
        // The block's box is not moved by its sticky title: its top is the title's place (the title is its first child).
        const top = exactTop(block, nav, box) + (block.clientTop || 0) + padTop;
        const stickTop = parseFloat(block.style.getPropertyValue("--stick-top")) || 0;
        const group = block.closest<HTMLElement>("section[data-stick-group]")?.dataset.stickGroup ?? "";
        return [{ cover, top, stickTop, room: block.clientHeight - padTop - padBottom - header.offsetHeight, height: header.offsetHeight, group }];
      }) : [];
      const key = JSON.stringify([headers.map((h) => [h.id, idOf(headerOf(h.section)), h.system, h.top, h.height, h.section.dataset.stickLabel]),
        projects.map((p) => [idOf(p.cover), p.top, p.stickTop, p.room, p.group]), listHeight, maxScroll]);
      if (key === last) return;
      last = key;
      traceRoster?.plan(maxScroll, headers.map((h) => h.top));
      const live = new Set<HTMLElement>();
      unscroll?.();
      unscroll = null;
      moreSlide = null;
      // Progress in scroll px over a fixed span (lib/scrollSlides): a list changing height leaves the keyframes as they are.
      const viewHeight = nav && box ? box.height - nav.clientTop - (parseFloat(win.getComputedStyle(nav).borderBottomWidth) || 0) : 0;
      const frame = nav && Timeline && maxScroll > 0 && headers.length ? slideFrame(win, nav, headers[0]!.section, headers[0]!.top, viewHeight, maxScroll, timelines) : null;
      slides.begin();
      const reach = new Set<HTMLElement>();
      const finish = () => {
        slides.end();
        for (const el of stacked) if (!live.has(el)) {
          delete el.dataset.stacked;
          el.style.removeProperty("--stick-slot");
        }
        stacked.clear();
        for (const el of live) stacked.add(el);
        for (const el of reaching) if (!reach.has(el)) {
          delete el.dataset.stickReach;
          el.style.removeProperty("--stick-reach");
        }
        reaching.clear();
        for (const el of reach) reaching.add(el);
      };
      aboveOf = new Map(headers.map((h) => [h.id, Timeline ? (stack.under[h.id] ?? 0) - (stack.slots.some((x) => x.id === h.id) ? h.height : 0) : 0]));
      if (!nav) {
        finish();
        return void setMore(null);
      }
      if (frame) {
        const keys = moreKeys(headers, stack, listHeight, frame.max);
        if (keys) moreSlide = { frames: keys.map((k) => ({ transform: `translateY(${k.y}px)`, offset: k.offset })), on: frame.on };
        // Already shown (a new plan while it is up): its new slide now; a 「+N」 still to mount gets it as it mounts.
        attachMore();
        for (const [i, slot] of stack.slots.entries()) {
          const h = headers.find((x) => x.id === slot.id)!;
          const header = headerOf(h.section);
          if (!header) continue;
          // A stacking header paints over the headers that only scroll (left out for space).
          header.dataset.stacked = "";
          live.add(header);
          // The top stack: CSS sticky at its slot, its group's box reaching as far as the list scrolls (lib/rosterStick
          // stickReach; its own reach is left out of its measured height).
          setStyle(header, "--stick-slot", `${slot.top}px`);
          const reachNow = parseFloat(h.section.style.getPropertyValue("--stick-reach")) || 0;
          const need = stickReach(h.top + h.section.getBoundingClientRect().height - reachNow, slot.top, h.height, maxScroll);
          if (need > 0) {
            h.section.dataset.stickReach = "";
            setStyle(h.section, "--stick-reach", `${need}px`);
            reach.add(h.section);
          }
          // The bottom stack: a scroll-linked slide while its place is below its slot.
          const keys = bottomKeys(h, slot, listHeight, frame.max);
          slides.set(header, keys && keys.map((k) => ({ transform: `translateY(${k.y}px)`, offset: k.offset })), frame.on);
          // The stuck band's edge line (owner 2026-12-03 「无缝的黑条」): only where the band meets the rows, never between two
          // stuck titles; while one of its 项目 titles is stuck under it, that title's cover has the line instead.
          const titleOf = (at: (typeof stack.slots)[number] | undefined) => (at ? { header: headers.find((x) => x.id === at.id)!, slot: at } : null);
          const covers = projects.filter((p) => p.group === h.id && p.room > 0).map((p): [number, number] => [p.top - p.stickTop, p.top - p.stickTop + p.room + p.height]);
          const line = lineKeys(titleOf(slot)!, titleOf(stack.slots[i - 1]), titleOf(stack.slots[i + 1]), listHeight, frame.max, covers);
          slides.set(header, line && line.map((k) => ({ opacity: k.opacity, transform: `translateY(${k.y}px)`, offset: k.offset })), frame.on, "::after");
        }
        // A 项目 title's cover, likewise only while it is stuck under its group's stack.
        for (const p of projects) {
          const keys = coverKeys(p.top, p.stickTop, p.room, frame.max);
          slides.set(p.cover, keys && keys.map((k) => ({ opacity: k.opacity, offset: k.offset })), frame.on);
        }
      }
      finish();
      if (stack.more === null || !stack.overflow.length) return void setMore(null);
      // 「+N」 is placed in the box, whose padding is below the list (Sidebar data-roster-box): from the list's bottom.
      const pad = Math.max(0, Math.round((holder.getBoundingClientRect().bottom - (box?.bottom ?? 0)) * 100) / 100);
      // 「+N」 lists the left-out groups whose header cannot be seen: out of the list, or covered by either stack
      // (lib/rosterStick hiddenOverflow; review 2026-11-18 — an observer on the whole list counted a header under the
      // top stack as seen). From the plan and the scroll position only: no layout read per scroll, a render only when
      // the list changes.
      const label = (id: string) => groups.find((s) => s.dataset.stickGroup === id)?.dataset.stickLabel ?? id;
      // Unset per plan: its first result is always published, an empty one included (it clears the last plan's row).
      let shown: string | null = null;
      const publish = () => {
        // Without ScrollTimeline nothing stacks (CSS sticky fallback): only the 「+N」 row covers.
        const live = Timeline ? stack : { ...stack, slots: [] };
        const hidden = hiddenOverflow(headers, live, listHeight, MORE_HEIGHT, nav.scrollTop);
        // Its planned slot, on the titles stuck below it; it slides down as they rise (moreSlide, on the compositor).
        const bottom = moreBottom(headers, live, listHeight, -Infinity);
        const key = `${bottom}\n${hidden.join("\n")}`;
        if (key === shown) return;
        shown = key;
        // Kept mounted (hidden) while nothing is listed: its scroll-linked slide keeps running, so it shows at its place
        // the frame it appears (a fresh element's animation applies a frame late; owner 2026-11-19, bottom jitter).
        setMore({ bottom: bottom + pad, below: hidden.map((id) => ({ id, label: label(id) })) });
      };
      publish();
      nav.addEventListener("scroll", publish, { passive: true });
      unscroll = () => nav.removeEventListener("scroll", publish);
    };
    const later = () => (raf ||= win.requestAnimationFrame(plan));
    // A size change is planned before it is painted (no frame with the old keyframes on the new layout).
    const resize = resizeObserverFor(holder, plan);
    resize?.observe(holder);
    plan();

    // A click on a header sitting in a stack brings its group into view instead of folding it.
    const click = (e: MouseEvent) => {
      if (bypass) return;
      const target = e.target as HTMLElement | null;
      const toggle = target?.closest<HTMLElement>('[data-stick="edge"] button[aria-expanded]');
      const section = toggle?.closest<HTMLElement>("section[data-stick-group]");
      if (!toggle || !section || !stuckAt(section)) return;
      e.preventDefault();
      e.stopPropagation();
      jump(section.dataset.stickGroup!);
    };
    holder.addEventListener("click", click, { capture: true });
    const mutate = new (win as Window & typeof globalThis).MutationObserver(later);
    mutate.observe(holder, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-folded", "aria-expanded", "data-stick-group"] });
    return () => {
      holder.removeEventListener("click", click, { capture: true });
      resize?.disconnect();
      mutate.disconnect();
      traceRoster?.stop();
      unscroll?.();
      slides.clear();
      attachMoreRef.current = () => {};
      for (const el of stacked) {
        delete el.dataset.stacked;
        el.style.removeProperty("--stick-slot");
      }
      for (const el of reaching) {
        delete el.dataset.stickReach;
        el.style.removeProperty("--stick-reach");
      }
      if (markedNav) delete markedNav.dataset.stickJs;
      if (raf) win.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <>
      <span ref={anchor} hidden />
      {more && (
        <div ref={moreRef} className="pointer-events-none absolute inset-x-0 z-[4]" style={{ bottom: more.bottom, visibility: more.below.length ? undefined : "hidden" }} aria-hidden={more.below.length ? undefined : true} inert={!more.below.length} data-stick-more="">
          <button
            type="button"
            data-system-row=""
            aria-haspopup="menu"
            onClick={(e) => openMenuAbove(e.currentTarget, more.below.map((g) => ({ label: g.label, onSelect: () => jumpRef.current(g.id) })), { owner: MENU_OWNER })}
            className="pointer-events-auto flex h-7 w-full items-center gap-1.5 bg-[var(--bg)] py-1 pr-3 pl-1 text-left text-caption/[inherit] whitespace-nowrap text-subtle hover:bg-surface-2"
          >
            <span className="flex h-5 w-[18px] shrink-0 items-center justify-center text-muted">
              <ICONS.more size={14} strokeWidth={2.2} aria-hidden />
            </span>
            <span className="truncate text-ui/[inherit] font-semibold text-muted">{t("sidebar.stickMore", { count: more.below.length })}</span>
            <span className="system-line min-w-2 flex-1" aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}
