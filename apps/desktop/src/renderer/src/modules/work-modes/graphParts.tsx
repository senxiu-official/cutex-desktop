// 构筑 › 图's small pieces shared by the canvas, the list and the inspectors: a member's face with the app's own status
// (StatusAvatar), and the loadout's symbol in the avatar's free top-left corner.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { sharedResizeObserver } from "../../lib/resizeHub";
import { StatusAvatar } from "../../components/AgentStatus";
import { Avatar } from "../../components/Avatar";
import { avatarBadge, avatarPresence } from "../../lib/avatarStatus";
import { showsRunningRing } from "../../lib/agentAttention";
import { SYMBOL_ICON, SYMBOL_TONE, type NodeSymbol } from "./graph";
import type { MemberLook } from "./graphLook";

export function MemberFace({ id, name, look, size }: { id: string; name: string; look: MemberLook | undefined; size: number }) {
  const row = look?.row;
  if (row && look.signal) {
    const badge = look.signal === "needsYou" ? avatarBadge("needsYou", look.needs) : look.signal === "error" ? avatarBadge("error") : null;
    return (
      <StatusAvatar hostId={row.hostId}
        name={row.name} initial={row.initial} color={row.color} avatar={row.session.avatar} seed={row.session.cutexSessionId} size={size}
        signal={look.signal} running={showsRunningRing(look.signal, row.session)} badge={badge}
      />
    );
  }
  return <Avatar name={name} seed={id} size={size} status={{ presence: avatarPresence(look?.signal ?? undefined, true) }} />;
}

/** The loadout's symbol in the avatar's free top-left corner (the other corners carry the app's own status). */
export function SymbolMark({ symbol }: { symbol: NodeSymbol }) {
  const tone = SYMBOL_TONE[symbol] === "danger" ? "text-danger-text" : "text-warn-text";
  return (
    <span aria-hidden className={`pointer-events-none absolute -top-1 -left-1 flex size-[18px] items-center justify-center rounded-full bg-raised ${tone}`} style={{ boxShadow: "0 0 0 1.5px var(--color-border)" }} data-work-mode-symbol={symbol}>
      <Icon name={SYMBOL_ICON[symbol]} size="xs" />
    </span>
  );
}

/** A symbol in a row of words (列表, the inspector's head). */
export function SymbolIcon({ symbol }: { symbol: NodeSymbol }) {
  return <Icon name={SYMBOL_ICON[symbol]} size="xs" className={SYMBOL_TONE[symbol] === "danger" ? "text-danger-text" : "text-warn-text"} />;
}

/**
 * The main area and the side panel side by side, or one under the other when the page is narrow (the Shelf); narrow,
 * the panel is brought into view when what it shows (`focus`) changes (review P3-3). Used by 图 and 流量.
 */
export function Split({ kind, label, main, side, focus }: { kind: "graph" | "traffic"; label: string; main: ReactNode; side: ReactNode; focus: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWide(el.getBoundingClientRect().width === 0 || el.getBoundingClientRect().width >= 720);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const o = sharedResizeObserver(measure); o.observe(el);
    return () => o.disconnect();
  }, []);
  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!wide && focus !== null) aside.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [wide, focus]);
  return (
    <div ref={ref} className={wide ? "flex items-start gap-6" : "flex flex-col gap-4"} {...{ [`data-work-mode-${kind}-split`]: wide ? "wide" : "narrow" }}>
      <div className="min-w-0 flex-1">{main}</div>
      <aside ref={aside} className={wide ? `${kind === "graph" ? "w-72" : "w-80"} shrink-0` : "min-w-0"} aria-label={label}>{side}</aside>
    </div>
  );
}
