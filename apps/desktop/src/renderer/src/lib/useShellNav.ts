// The state of a settings shell's section nav (owner 2026-12-16: 「顶栏始终固定，顶栏下面给导航」), shared by
// components/settings/SettingsShell (a surface with its own scroller) and components/Page PageBody (the settings page
// column): the sections registered under the scroller, which of them show, which one is current, and the click jump.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { motionAllowed } from "./motion";
import type { SettingsShellApi, ShellSectionEntry } from "./settingsShellContext";
import { currentSection, scrollTopFor, type SectionBox } from "./settingsShellNav";

/** How long a click's jump owns the highlight before scrolling takes it back (a smooth scroll passes other sections). */
const JUMP_HOLD_MS = 700;

export interface ShellNavState {
  api: SettingsShellApi;
  /** Declared sections with something on screen, in page order. */
  shown: readonly ShellSectionEntry[];
  current: string | null;
  jump(id: string): void;
}

export function useShellNav(scroller: RefObject<HTMLElement | null>): ShellNavState {
  const [entries, setEntries] = useState<readonly ShellSectionEntry[]>([]);
  const [shown, setShown] = useState<readonly ShellSectionEntry[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const hold = useRef<{ id: string; until: number } | null>(null);

  const api = useMemo<SettingsShellApi>(() => ({
    register(entry) {
      setEntries((prev) => [...prev.filter((e) => e.id !== entry.id), entry]);
      return () => setEntries((prev) => prev.filter((e) => e !== entry));
    },
  }), []);

  const boxes = useCallback((): SectionBox[] => {
    const box = scroller.current;
    if (!box) return [];
    const top = box.getBoundingClientRect().top - box.scrollTop;
    return shown.map((e) => {
      const r = e.el.getBoundingClientRect();
      return { id: e.id, top: r.top - top, height: r.height };
    });
  }, [shown, scroller]);

  const spy = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const held = hold.current;
    if (held && performance.now() < held.until) return;
    hold.current = null;
    const atBottom = box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    setCurrent(currentSection(boxes(), box.scrollTop, atBottom));
  }, [boxes, scroller]);

  // Which declared sections have something on screen, in page order; again when the page's size changes.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const measure = () => {
      const next = entries
        .filter((e) => e.el.isConnected && e.el.getBoundingClientRect().height > 0)
        .sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      setShown((prev) => (prev.length === next.length && prev.every((e, i) => e === next[i]) ? prev : next));
    };
    measure();
    const view = box.ownerDocument.defaultView;
    const Observer = view?.ResizeObserver;
    if (!Observer) return;
    const ro = new Observer(measure);
    ro.observe(box);
    for (const e of entries) ro.observe(e.el);
    return () => ro.disconnect();
  }, [entries, scroller]);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    spy();
    box.addEventListener("scroll", spy, { passive: true });
    return () => box.removeEventListener("scroll", spy);
  }, [spy, scroller]);

  const jump = (id: string) => {
    const box = scroller.current;
    const target = boxes().find((b) => b.id === id);
    if (!box || !target) return;
    hold.current = { id, until: performance.now() + JUMP_HOLD_MS };
    setCurrent(id);
    box.scrollTo({ top: scrollTopFor(target), behavior: motionAllowed() ? "smooth" : "auto" });
  };

  return { api, shown, current, jump };
}
