// Top row while loaded turns are outside the render window (owner 2026-11-29): reaching it shows the earlier turns at
// once, like OlderHistoryRow fetches host pages; the row being read stays where it is (lib/readingAnchor, via
// Timeline). Again while it stays in view after a short widening; the button is the keyboard / screen-reader way.
import { useEffect, useRef, useState, type RefObject } from "react";
import { useI18n } from "../i18n";
import { useOwnerWindow } from "../lib/ownerContext";
import { inScrollView } from "./OlderHistoryRow";

export function EarlierTurnsRow({ hidden, onShow, rowRef }: { hidden: number; onShow(): void; rowRef?: RefObject<HTMLDivElement | null> }) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const ownRow = useRef<HTMLDivElement>(null);
  const row = rowRef ?? ownRow;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = row.current;
    if (!el || typeof win.IntersectionObserver === "undefined") return;
    const io = new win.IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [win, row]);
  const show = useRef(onShow);
  show.current = onShow;
  // Not before the conversation's first frame is painted: a conversation opening on the screen it was left on (lib/
  // lastScreen) has this row in view until it settles at the bottom, and the widening held that frame back.
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = win.requestAnimationFrame(() => { timer = setTimeout(() => setPainted(true), 0); });
    return () => { win.cancelAnimationFrame(frame); if (timer !== undefined) clearTimeout(timer); };
  }, [win]);
  useEffect(() => {
    // Once per widening (`hidden` changes with each): the observer can lag a frame behind the anchored scroll, so the
    // row's real position decides.
    if (painted && visible && hidden > 0 && row.current && inScrollView(row.current)) show.current();
  }, [painted, visible, hidden]);
  return (
    <div ref={row} data-earlier-turns={hidden} className="my-2 flex h-7 items-center justify-center text-xs text-subtle">
      <button onClick={onShow} className="rounded-full border border-border px-3 py-1 text-muted hover:bg-surface-2 hover:text-foreground">
        {t("conversation.showEarlier", { n: hidden })}
      </button>
    </div>
  );
}
