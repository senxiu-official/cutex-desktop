// Help contains the full list of next steps. The separate runtime card still uses the conversation overlay.
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { PERSONAL_ASSISTANTS_FEATURE } from "../../../../shared/personalAssistants";
import { Button } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { insertComposerDraft } from "../../lib/composerDrafts";
import { useConvHost } from "../../lib/conversationScope";
import { openSide } from "../../lib/sideOpen";
import type { ItemId } from "../types";
import { replayGuide } from "../../lib/guides";
import { useApp } from "../../store";
import type { OverlayLayout } from "../slots";
import { topCardMaxHeight } from "../../lib/timelineReserve";

/** 自定义桌面 (the look choices, as step 4 of 开始使用): loaded when opened. */
const CustomizePanel = lazy(() => import("./CustomizePanel").then((m) => ({ default: m.CustomizePanel })));
import { markTryNextDone, setTryNextCollapsed, TRY_NEXT_CARDS, useStartState, type TryNextItem } from "./state";
import { AssistantIcon } from "../../components/AgentIcons";
import { RuntimeCard } from "./RuntimeCard";
import { RUNTIME_SETUP_FEATURE } from "../../../../shared/runtimeSetup";
import { checklist, teamDirectorOf, teamProjectOf } from "./model";

/** The Shelf items the cards open (by id: another module's, opened through the side registry). */
const AGENT_PAGE = "conversation.agentView" as ItemId;
const BROWSER_TAB = "browser.tab" as ItemId;

const ICONS: Record<TryNextItem, ReactNode> = {
  side: <Icon name="openSide" />,
  delegate: <Icon name="delegation" />,
  agentPage: <Icon name="agentView" />,
  browser: <Icon name="browser" />,
  device: <Icon name="phone" />,
  assistant: <AssistantIcon size={14} />,
  customize: <Icon name="appearance" />,
};

function SubStep({ n, title, hint, children }: { n: number; title: string; hint: string; children?: ReactNode }) {
  return (
    <li className="flex gap-2 border-t border-border py-1.5 first:border-t-0">
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-accent text-meta font-bold text-accent">{n}</span>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-foreground">{title}</div>
        <div className="text-meta text-subtle">{hint}</div>
        {children && <div className="mt-1 flex flex-wrap gap-1.5">{children}</div>}
      </div>
    </li>
  );
}

function DeviceSteps({ name, onDone }: { name: string; onDone(): void }) {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  return (
    <ol className="m-0 list-none p-0" data-try-next-steps="device">
      <SubStep n={1} title={t("start.device.install")} hint="" />
      <SubStep n={2} title={t("start.device.pair")} hint={t("start.device.pair.hint")}>
        <Button onClick={() => openSettings("access")}>{t("start.device.pair.action")}</Button>
      </SubStep>
      <SubStep n={3} title={t("start.device.open", { name })} hint={t("start.device.open.hint")}>
        <Button primary onClick={onDone}>{t("start.device.open.done")}</Button>
      </SubStep>
    </ol>
  );
}

export function TryNextCard({ hostId, sessionId, name }: { hostId: string; sessionId: string; name: string }) {
  const { t } = useI18n();
  const state = useStartState();
  const openPage = useApp((s) => s.openPage);
  const openAgent = useApp((s) => s.openAgent);
  const assistants = useApp((s) => s.features.has(PERSONAL_ASSISTANTS_FEATURE));
  const director = useApp((s) => {
    const projectId = s.sidebar?.hostRows?.[sessionId]?.projectId;
    return projectId ? teamDirectorOf(s.sidebar?.projects?.projects.filter((p) => p.project_id === projectId)) : null;
  });
  const [open, setOpen] = useState<TryNextItem | null>(null);
  const later = state.launches >= 3;
  const cards = TRY_NEXT_CARDS.filter((item) => (item !== "device" || later) && (item !== "delegate" || director));
  const left = cards.filter((i) => !state.done.includes(i)).length;
  if (state.collapsed) {
    return (
      <button type="button" data-try-next="chip" onClick={() => setTryNextCollapsed(false)} className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-meta text-muted shadow-sm hover:text-foreground">
        ✦ {left ? t("start.next.chip", { n: left }) : t("start.next.chipAll")}
      </button>
    );
  }
  const finish = (item: TryNextItem) => {
    markTryNextDone(item);
    setOpen(null);
  };
  const act = (item: TryNextItem) => {
    if (item === "delegate" && director) {
      // The Director's input box gets a starting sentence; the owner finishes it and sends.
      insertComposerDraft(hostId, director, t("start.next.director.draft"));
      void openAgent(director, hostId);
      markTryNextDone("delegate");
    } else if (item === "agentPage") {
      openSide(AGENT_PAGE, {}, { focus: true, reveal: true });
      markTryNextDone("agentPage");
    } else if (item === "browser") {
      openSide(BROWSER_TAB, { url: "about:blank" }, { focus: true, reveal: true });
      markTryNextDone("browser");
    } else if (item === "side") {
      replayGuide("panel.shelf");
      markTryNextDone("side");
    } else if (item === "assistant") {
      if (!assistants) return;
      openPage("personal-assistants.page");
      markTryNextDone("assistant");
    } else setOpen(item);
  };
  const title: Record<TryNextItem, MessageKey> = { delegate: director ? "start.next.director.title" : "start.next.delegate.title", side: "start.next.side.title", agentPage: "start.next.agentPage.title", browser: "start.next.browser.title", device: "start.next.device.title", assistant: "start.next.assistant.title", customize: "start.customize.title" };
  const body: Record<TryNextItem, MessageKey> = { delegate: director ? "start.next.director.body" : "start.next.delegate.body", side: "start.next.side.body", agentPage: "start.next.agentPage.body", browser: "start.next.browser.body", device: "start.next.device.body", assistant: "start.next.assistant.body", customize: "start.next.customize.body" };
  const more = (item: "assistant" | "customize") => (
    <button key={item} type="button" data-try-next-more={item} data-done={state.done.includes(item)} onClick={() => act(item)} className="text-accent hover:underline">{t(title[item])}</button>
  );
  return (
    <div data-try-next="card" className="pointer-events-auto rounded-xl border border-accent/35 bg-surface p-2.5 text-ui shadow-md">
      <div className="flex items-center gap-2 font-semibold text-foreground">
        <span className="flex-1">{t("start.next.title")}</span>
        <button type="button" onClick={() => setTryNextCollapsed(true)} title={t("start.next.collapse")} className="rounded p-0.5 text-subtle hover:bg-hover hover:text-foreground"><Icon name="expand" /></button>
      </div>
      {open ? (
        <div className="mt-1.5">
          <div className="mb-1 flex items-center gap-2 text-meta">
            <button type="button" onClick={() => setOpen(null)} className="text-accent hover:underline">← {t("start.next.back")}</button>
            <b className="text-foreground">{t(title[open])}</b>
          </div>
          {open === "device" && <DeviceSteps name={name} onDone={() => finish("device")} />}
          {open === "customize" && (
            <div data-try-next-steps="customize" className="max-h-[60vh] overflow-y-auto pr-1">
              <Suspense fallback={null}><CustomizePanel /></Suspense>
              <div className="mt-2"><Button primary onClick={() => finish("customize")}>{t("start.customize.done")}</Button></div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="mt-1.5 grid grid-cols-1 gap-1.5">
            {cards.map((item) => {
              const done = state.done.includes(item);
              return (
                <button key={item} type="button" data-try-next-item={item} data-done={done} onClick={() => act(item)} className="flex gap-2 rounded-lg border border-border bg-background p-2 text-left hover:bg-hover">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted">{done ? <Icon name="checked" className="text-ok" /> : ICONS[item]}</span>
                  <span className="min-w-0">
                    <b className={`block text-ui ${done ? "text-muted line-through decoration-subtle" : "text-foreground"}`}>{t(title[item])}</b>
                    <span className="block text-meta leading-snug text-subtle">{t(body[item])}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-meta text-subtle">
            {t("start.next.more")}
            {later && assistants && more("assistant")}
            {later && more("customize")}
            {(["tray", "sidebar", "conversation"] as const).map((p) => (
              <button key={p} type="button" onClick={() => replayGuide(`panel.${p}`)} className="text-accent hover:underline">{t(`onboarding.panel.${p}.title`)}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The gap above the card, and below another overlay it would otherwise sit under. */
const TOP_GAP = 8;
/** How far down another overlay may start and still count as one at the top. */
const TOP_ZONE = 64;

/**
 * Where the card starts (px from the conversation's top): below the other overlays floating at the top that it would
 * overlap (the status capsule on the right), so neither covers the other's buttons. Re-measured when they change.
 */
function useClearTop(ref: RefObject<HTMLDivElement | null>, shown: boolean): number {
  const [top, setTop] = useState(TOP_GAP);
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.closest("[data-overlay-root]");
    const item = el?.closest("[data-overlay-item]");
    if (!shown || !el || !root || !item) return;
    const win = el.ownerDocument.defaultView!;
    const drawn = (node: Element, out: Element[]) => {
      for (const child of node.children) {
        const cs = win.getComputedStyle(child);
        if (cs.display === "contents" || cs.pointerEvents === "none") drawn(child, out);
        else out.push(child);
      }
      return out;
    };
    const measure = () => {
      const base = (el.offsetParent ?? root.parentElement)?.getBoundingClientRect().top ?? 0;
      const card = el.firstElementChild?.getBoundingClientRect();
      if (!card) return;
      let next = TOP_GAP;
      for (const other of root.querySelectorAll(":scope > [data-overlay-item]")) {
        if (other === item) continue;
        for (const box of drawn(other, []).map((x) => x.getBoundingClientRect())) {
          if (!box.height || box.top - base > TOP_ZONE || box.right <= card.left || box.left >= card.right) continue;
          next = Math.max(next, Math.ceil(box.bottom - base) + TOP_GAP);
        }
      }
      setTop((old) => (old === next ? old : next));
    };
    measure();
    const mo = new win.MutationObserver(measure);
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
    const ro = new win.ResizeObserver(measure);
    ro.observe(root.parentElement ?? el);
    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  }, [ref, shown]);
  return top;
}

/** The height of the conversation area the card floats in (0 until measured). */
function useFrameHeight(ref: RefObject<HTMLDivElement | null>, shown: boolean): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const area = ref.current?.closest("[data-overlay-root]")?.parentElement;
    if (!shown || !area) return;
    const win = area.ownerDocument.defaultView!;
    const measure = () => setHeight((old) => (old === area.clientHeight ? old : area.clientHeight));
    measure();
    const ro = new win.ResizeObserver(measure);
    ro.observe(area);
    return () => ro.disconnect();
  }, [ref, shown]);
  return height;
}

/** 开始使用 is complete on the focus host (as the sidebar bubble counts it), cutex has runtime setup, not closed yet. */
function useRuntimeCardDue(seen: boolean): boolean {
  const connected = useApp((s) => s.daemon.kind === "connected");
  const agents = useApp((s) => (s.sidebar?.active.length ?? 0) + (s.sidebar?.retired?.length ?? 0));
  const team = useApp((s) => teamProjectOf(s.sidebar?.projects?.projects ?? null));
  const setupOn = useApp((s) => s.features.has(RUNTIME_SETUP_FEATURE));
  return !seen && setupOn && checklist({ connected, profileReady: agents > 0, agents, team }).next === null;
}

/** Only runtime setup reserves conversation space. The full list of next steps lives in Help. */
export function TryNextOverlay({ reserve }: { sessionId: string; reserve(layout: OverlayLayout | null): void }) {
  const hostId = useConvHost();
  const state = useStartState();
  const shown = useRuntimeCardDue(state.runtimeCardSeen);
  const frame = useRef<HTMLDivElement>(null);
  const top = useClearTop(frame, shown);
  const room = useFrameHeight(frame, shown);
  useEffect(() => {
    reserve(shown ? { anchor: "top", overColumn: true } : null);
    return () => reserve(null);
  }, [shown, reserve]);
  if (!shown) return null;
  return (
    <div ref={frame} style={{ top }} className="pointer-events-none absolute inset-x-0 z-[5] flex justify-center px-4">
      {/* A short pane: the card scrolls inside so the quick bar and the last messages stay readable (lib/timelineReserve). */}
      <div className="pointer-events-auto w-full max-w-[44rem] overflow-y-auto overscroll-contain" style={room ? { maxHeight: topCardMaxHeight(room, top) } : undefined} data-start-top-card="">
        <RuntimeCard hostId={hostId} />
      </div>
    </div>
  );
}
