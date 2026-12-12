// 开始使用's sidebar bubble (owner 2026-12-09, `sidebar.banner`; docs/desktop-modules.md §28.1): after the first agent the
// checklist shrinks to one bubble above the roster — 「开始使用 n/4」 with the next step, 新建项目, 新建独立智能体 and
// 不再显示 — and goes away by itself once everything is done. 不再显示 points at where those two live from now on: the
// window bar's 新建智能体 and 项目 entries (or the ⋯ they are folded into) are ringed, with one 「我知道了」 beside
// them; nothing else closes it (no timer, no Esc, no click elsewhere; owner 2026-12-09). Nothing here takes the focus
// from an input box.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { btn, Button } from "../../components/Button";
import { useI18n, type MessageKey } from "../../i18n";
import { useGuideState, markGuideSeen } from "../../lib/guides";
import { useOverlayRoot, useOwnerDocument } from "../../lib/ownerContext";
import { useApp } from "../../store";
import { bubbleShown, checklist, teamProjectOf, type ChecklistItem } from "./model";
import { START_PAGE } from "./pages";
import { bubbleGuideId, setStartSpotlight, useStartState } from "./state";

/** The window bar's entries the highlight points at (components/SidebarNav `data-titlebar-entry`). */
const TARGETS = ["agent-config.newAgent", "projects.nav"] as const;
/** Where a folded entry lives: the wide bar's ⋯ 更多 (unpinned) or the narrow bar's ⋯. */
const FOLDS = ["fold", "more"] as const;

const NEXT: Record<ChecklistItem, MessageKey> = {
  host: "start.bubble.next.host",
  profile: "start.bubble.next.profile",
  agent: "start.bubble.next.agent",
  team: "start.bubble.next.team",
};

export function StartBubble() {
  const start = useStartState();
  const guides = useGuideState();
  const connected = useApp((s) => s.daemon.kind === "connected");
  const agents = useApp((s) => (s.sidebar?.active.length ?? 0) + (s.sidebar?.retired?.length ?? 0));
  const projects = useApp((s) => s.sidebar?.projects?.projects ?? null);
  // With an agent on the host a Profile ran, so the Profile item counts as done here.
  const list = checklist({ connected, profileReady: agents > 0, agents, team: teamProjectOf(projects) });
  const shown = bubbleShown({ fresh: start.fresh, dismissed: guides.seen.includes(bubbleGuideId(start.bubbleRound)), list, agents });
  const keyboard = useRef(false);
  return (
    <>
      {shown && <Bubble count={list.count} total={list.total} next={list.next} onDismiss={(viaKeyboard) => (keyboard.current = viaKeyboard)} round={start.bubbleRound} />}
      {start.spotlight && <Spotlight focusOk={keyboard} />}
    </>
  );
}

function Bubble({ count, total, next, round, onDismiss }: { count: number; total: number; next: ChecklistItem | null; round: number; onDismiss(viaKeyboard: boolean): void }) {
  const { t } = useI18n();
  const hostId = useApp((s) => s.hosts?.active ?? "local");
  const openPage = useApp((s) => s.openPage);
  return (
    <section data-start-bubble="" aria-label={t("start.bubble.title")} className="mx-2 mt-1 mb-1.5 rounded-lg border border-accent/30 bg-accent/5 px-2.5 py-2 text-meta">
      <button type="button" onClick={() => openPage(START_PAGE)} data-tip={t("start.bubble.open")} className="flex w-full items-center gap-2 text-left">
        <span className="font-semibold text-foreground">{t("start.bubble.title")}</span>
        <span className="text-subtle tabular-nums" data-start-bubble-count="">{t("start.card.progress", { n: count, total })}</span>
        <span aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-border">
          <span className="block h-full rounded-full bg-accent" style={{ width: `${(count / total) * 100}%` }} />
        </span>
      </button>
      {next && <p className="mt-0.5 text-muted">{t(NEXT[next])}</p>}
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <Button size="sm" variant="primary" data-start-bubble-project="" onClick={() => openPage("projects.page", { project: "__new__" })}>{t("start.bubble.newProject")}</Button>
        <Button size="sm" data-start-bubble-agent="" onClick={() => openPage("agent-config.newAgent", { host: hostId })}>{t("start.bubble.newAgent")}</Button>
        <button
          type="button"
          data-start-bubble-dismiss=""
          onClick={(e) => {
            // A keyboard press (detail 0) moves on to 「我知道了」: this button goes away with the bubble.
            onDismiss(e.detail === 0);
            markGuideSeen(bubbleGuideId(round));
            setStartSpotlight(true);
          }}
          className="ml-auto px-1 text-subtle hover:text-foreground hover:underline"
        >
          {t("start.bubble.dismiss")}
        </button>
      </div>
    </section>
  );
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The highlighted entries: both bar entries when shown, else the ⋯ holding the folded ones. */
function findTargets(doc: Document): { boxes: Box[]; folded: boolean } {
  const visible = (el: Element | null): Box | null => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
  };
  const boxes: Box[] = [];
  let folded = false;
  for (const id of TARGETS) {
    const box = visible(doc.querySelector(`[data-titlebar-entry="${id}"]`));
    if (box) boxes.push(box);
    else folded = true;
  }
  if (folded) {
    for (const id of FOLDS) {
      const box = visible(doc.querySelector(`[data-titlebar-entry="${id}"]`));
      if (box) {
        boxes.push(box);
        break;
      }
    }
  }
  return { boxes, folded };
}

const same = (a: Box[], b: Box[]) => a.length === b.length && a.every((x, i) => x.left === b[i]!.left && x.top === b[i]!.top && x.width === b[i]!.width && x.height === b[i]!.height);

/**
 * The rings and the 「我知道了」 note, drawn over the window bar. Pointer events pass through the rings; the note only
 * takes its own clicks. It stays until 「我知道了」 (kept across restarts), so the owner can look and come back.
 */
function Spotlight({ focusOk }: { focusOk: RefObject<boolean> }) {
  const { t } = useI18n();
  const doc = useOwnerDocument();
  const overlay = useOverlayRoot();
  const [targets, setTargets] = useState<{ boxes: Box[]; folded: boolean }>(() => findTargets(doc));
  const ok = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const win = doc.defaultView;
    const measure = () => setTargets((prev) => {
      const next = findTargets(doc);
      return same(prev.boxes, next.boxes) && prev.folded === next.folded ? prev : next;
    });
    measure();
    // The bar folds / unfolds with the window width and the panes; entries come and go with pins and modules.
    const Resize = win?.ResizeObserver;
    const resize = Resize ? new Resize(measure) : null;
    resize?.observe(doc.documentElement);
    const bar = doc.querySelector("[data-titlebar-entry]")?.parentElement;
    const Mutation = win?.MutationObserver;
    const mutate = Mutation ? new Mutation(measure) : null;
    if (bar) mutate?.observe(bar.parentElement ?? bar, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-titlebar-entry", "class"] });
    win?.addEventListener("resize", measure);
    return () => {
      resize?.disconnect();
      mutate?.disconnect();
      win?.removeEventListener("resize", measure);
    };
  }, [doc]);
  // Only when 不再显示 was pressed from the keyboard (its button just went away): the focus goes on to 「我知道了」.
  // Never from an input box, never after a restart.
  useEffect(() => {
    if (!focusOk.current) return;
    focusOk.current = false;
    const active = doc.activeElement;
    if (!active || active === doc.body) ok.current?.focus();
  }, [doc, focusOk]);
  const { boxes, folded } = targets;
  const view = doc.documentElement.clientWidth || 800;
  const anchor = boxes.length
    ? { left: Math.min(...boxes.map((b) => b.left)), top: Math.max(...boxes.map((b) => b.top + b.height)) + 8 }
    : { left: 12, top: 44 };
  const width = 288;
  const left = Math.max(8, Math.min(anchor.left, view - width - 8));
  return createPortal(
    <div data-start-spotlight="" data-folded={folded ? "" : undefined}>
      {boxes.map((b, i) => (
        <span
          key={i}
          aria-hidden
          data-start-spotlight-ring=""
          className="pointer-events-none fixed z-[45] rounded-md ring-2 ring-accent ring-offset-1 ring-offset-background motion-safe:animate-pulse"
          style={{ left: b.left - 2, top: b.top - 2, width: b.width + 4, height: b.height + 4 }}
        />
      ))}
      <div
        role="note"
        aria-label={t("start.spotlight.label")}
        data-start-spotlight-note=""
        className="float fixed z-[45] px-3 py-2 text-meta text-foreground"
        style={{ left, top: anchor.top, width }}
      >
        <p aria-live="polite">{t(folded ? "start.spotlight.textFolded" : "start.spotlight.text")}</p>
        <div className="mt-2 flex justify-end">
          <button ref={ok} type="button" data-start-spotlight-ok="" onClick={() => setStartSpotlight(false)} className={btn({ size: "sm", variant: "primary" })}>{t("start.spotlight.ok")}</button>
        </div>
      </div>
    </div>,
    overlay,
  );
}
