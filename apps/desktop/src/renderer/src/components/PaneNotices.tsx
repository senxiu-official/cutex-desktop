// 窗格提示条 (UI audit P1-10, docs/ui/states.md): the one-line notices under a pane's toolbar — a browser tab's
// refusals, held navigations, permission waits, a search alternative. One look for all of them (PaneNotice), and the
// stack (PaneNotices) shows at most two: the rest fold into 「另有 N 条提示」, so a narrow Shelf card keeps its page.
import { Children, createContext, isValidElement, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { btnShape, PANE_ICON_GHOST, PRESS_ROW } from "./Button";

export type PaneNoticeTone = "info" | "warn" | "danger";
/**
 * A notice's action: the 24 px button shape with accent text and a hover face — a secondary face would vanish on the
 * bar's `--surface-2`. A second, quieter action (不再提醒, 结束) is `btn({ variant: "ghost", size: "sm" })`.
 */
export const PANE_NOTICE_ACTION = `${btnShape({ size: "sm" })} text-accent hover:bg-hover active:bg-pressed`;
/** At most this many notices show at once; the rest fold (owner-facing ones are passed first). */
export const PANE_NOTICES_SHOWN = 2;

const TONE: Record<PaneNoticeTone, { bar: string; icon: string }> = {
  info: { bar: "border-border bg-surface-2 text-muted", icon: "text-subtle" },
  // Warn = the owner has something to decide (a held send, a lost display): the Banner's warn tint.
  warn: { bar: "border-warn/40 bg-warn/10 text-foreground", icon: "text-warn-text" },
  danger: { bar: "border-border bg-surface-2 text-danger-text", icon: "text-danger-text" },
};

type DataAttrs = { [key: `data-${string}`]: string | boolean | undefined };

/**
 * One notice line: icon, the words (wrapping; `tip` = the full text when the words are cut to one line), the actions
 * (PANE_NOTICE_ACTION), × (`onDismiss`, an app tip) and an `error` line under it when its action failed.
 */
export function PaneNotice({ tone = "info", icon, children, tip, actions, onDismiss, dismissLabel, dismissAttrs, error, errorAttrs, role = "status", ...data }: {
  tone?: PaneNoticeTone; icon?: ReactNode; children: ReactNode; tip?: string; actions?: ReactNode;
  onDismiss?(): void; dismissLabel?: string; /** The caller's data-* hooks on × and on the error line. */ dismissAttrs?: DataAttrs; error?: ReactNode; errorAttrs?: DataAttrs; role?: "status" | "alert" | "alertdialog";
} & DataAttrs) {
  const { t } = useI18n();
  const look = TONE[tone];
  // Tell the stack this notice shows a failure (it then never stays folded).
  const report = useContext(SlotFailure);
  const failure = !!error;
  useEffect(() => { report?.(failure); }, [report, failure]);
  useEffect(() => () => report?.(false), [report]);
  const close = dismissLabel ?? t("common.close");
  return (
    <div {...data} role={role} data-pane-notice={tone} className={`flex min-h-8 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b py-1 pr-1.5 pl-3 text-xs ${look.bar}`}>
      {icon && <span aria-hidden="true" className={`flex shrink-0 ${look.icon}`}>{icon}</span>}
      <span className={`min-w-0 flex-1 ${tip ? "truncate" : "break-words"}`} data-tip={tip}>{children}</span>
      {actions}
      {onDismiss && <button type="button" {...dismissAttrs} data-pane-notice-dismiss="" className={PANE_ICON_GHOST} data-tip={close} aria-label={close} onClick={onDismiss}><Icon name="close" /></button>}
      {/* Its own line under the notice: a narrow card keeps the words and the buttons readable. */}
      {error && <p {...errorAttrs} role="alert" data-pane-notice-error="" className="order-last w-full pb-0.5 text-danger-text [overflow-wrap:anywhere]">{error}</p>}
    </div>
  );
}

/**
 * What may never fold (review P1-10 8a2652700): the security and identity notices and the refusals — a held send, the
 * login identity warning, a refusal or address error, a site permission, a held private-network navigation. Wrap one in
 * the stack: `<PaneNoticePin key=…>…</PaneNoticePin>`. Pinned notices always show, first, and take no fold slot.
 */
export function PaneNoticePin({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** A slot tells the stack its notice shows a failed action (PaneNotice `error`): a failure never stays folded. */
const SlotFailure = createContext<((failed: boolean) => void) | null>(null);

/**
 * The stack under a pane's toolbar. Pinned notices (PaneNoticePin) always show, first; the others fill up to
 * PANE_NOTICES_SHOWN lines in the order given and the rest fold into 「另有 N 条提示」 — so only information folds.
 * Folded notices stay mounted (a pending action, its failure are kept), and one whose action fails comes out of the fold.
 * Focus (review P1-10 P2): a notice holding the focus keeps its place when a new one arrives; unfolded notices come
 * after the toggle, so Tab goes on into them; when the toggle goes away while focused, the focus moves to the stack.
 */
export function PaneNotices({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const items = Children.toArray(children).filter(isValidElement) as ReactElement[];
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const reporters = useRef(new Map<string, (failure: boolean) => void>());
  const lastGroup = useRef(new Map<string, "shown" | "folded">());
  const box = useRef<HTMLDivElement>(null);
  const toggleHadFocus = useRef(false);
  const reporter = (key: string) => {
    let report = reporters.current.get(key);
    if (!report) {
      report = (failure) => setFailed((set) => {
        if (set.has(key) === failure) return set;
        const next = new Set(set);
        if (failure) next.add(key); else next.delete(key);
        return next;
      });
      reporters.current.set(key, report);
    }
    return report;
  };
  const keyed = items.map((item, i) => ({ item, key: String(item.key ?? i), pinned: item.type === PaneNoticePin }));
  const ordered = [...keyed.filter((s) => s.pinned), ...keyed.filter((s) => !s.pinned)];
  const shown = new Set<string>();
  for (const s of ordered) {
    const focusedHere = focusKey === s.key;
    if (s.pinned) shown.add(s.key);
    // A failure comes out of the fold, unless the owner is in it right now (it is unfolded then: moving would drop focus).
    else if (failed.has(s.key) && !(focusedHere && lastGroup.current.get(s.key) === "folded")) shown.add(s.key);
    // The focused notice keeps the line it had.
    else if (focusedHere && lastGroup.current.get(s.key) === "shown") shown.add(s.key);
  }
  for (const s of ordered) {
    if (shown.size >= PANE_NOTICES_SHOWN) break;
    if (shown.has(s.key) || (focusKey === s.key && lastGroup.current.get(s.key) === "folded")) continue;
    shown.add(s.key);
  }
  const visible = ordered.filter((s) => shown.has(s.key));
  const rest = ordered.filter((s) => !shown.has(s.key));
  useLayoutEffect(() => {
    lastGroup.current = new Map(ordered.map((s) => [s.key, shown.has(s.key) ? "shown" : "folded"]));
    // A notice that left (dismissed, replaced by main under a new id) takes its callback along (review P1-10 r2 P3).
    for (const key of reporters.current.keys()) if (!lastGroup.current.has(key)) reporters.current.delete(key);
    // The toggle went away while it had the focus (the fold emptied): the stack takes it, not <body>.
    // Only when the focus really fell to <body>: never taken from the address row or the page.
    if (!rest.length && toggleHadFocus.current) {
      toggleHadFocus.current = false;
      const doc = box.current?.ownerDocument;
      if (doc && (!doc.activeElement || doc.activeElement === doc.body)) box.current?.focus({ preventScroll: true });
    }
  });
  useEffect(() => { if (!rest.length) setOpen(false); }, [rest.length]);
  // …and its failure mark.
  const present = ordered.map((s) => s.key).join(" ");
  useEffect(() => {
    const keys = new Set(present.split(" "));
    setFailed((set) => ([...set].every((k) => keys.has(k)) ? set : new Set([...set].filter((k) => keys.has(k)))));
  }, [present]);
  if (!items.length) return null;
  // Shown lines, the toggle and the folded lines are ONE keyed child list: a notice moving between the shown and the
  // folded group is moved, not remounted — its pending action and its failure stay (review P1-10 r2 P2).
  const slot = (s: (typeof ordered)[number], hide: boolean) => (
    <div key={s.key} className={hide ? "hidden" : "contents"} data-pane-notice-folded={hide ? "" : undefined}
      onFocus={() => setFocusKey(s.key)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusKey((k) => (k === s.key ? null : k)); }}>
      <SlotFailure.Provider value={reporter(s.key)}>{s.item}</SlotFailure.Provider>
    </div>
  );
  return (
    <div ref={box} tabIndex={-1} data-pane-notices={items.length} className="flex shrink-0 flex-col outline-none">
      {[
        ...visible.map((s) => slot(s, false)),
        rest.length > 0 && (
        <button key="pane-notices-more" type="button" data-pane-notices-more={open ? "open" : "folded"} aria-expanded={open} onClick={() => setOpen((o) => !o)}
          onFocus={() => { toggleHadFocus.current = true; }}
          onBlur={(e) => { if (e.relatedTarget) toggleHadFocus.current = false; }}
          className={`flex h-6 w-full shrink-0 items-center gap-1 border-b border-border bg-surface-2 px-3 text-caption text-subtle hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${PRESS_ROW}`}>
          <Icon name={open ? "up" : "expand"} size="xs" />
          {open ? t("paneNotices.less") : t("paneNotices.more", { n: rest.length })}
        </button>
        ),
        ...rest.map((s) => slot(s, !open)),
      ]}
    </div>
  );
}
