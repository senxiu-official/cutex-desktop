import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { installAltOverlay } from "../lib/altOverlayKeys";
import { readOverlay, type Hint, type OverlayModel, type PaneSummary, type Rail, type RailPage } from "../lib/altOverlayModel";
import { operationsSummary, useBackgroundOperations } from "../lib/backgroundOperations";
import { scopeTitle } from "../lib/hostScope";
import { needReason, useNeedsYouView } from "../lib/needsYouView";
import { useOwnerWindow } from "../lib/ownerContext";
import { resizeObserverFor } from "../lib/ownerWindow";
import { useUiPrefs } from "../lib/prefs";
import { rowStatusWords, shownName } from "../lib/sidebar";
import { inWindow, useWindowKey } from "../lib/windowScope";
import { useApp } from "../store";
import { OverlayKey } from "./OverlayKey";
import { Tag } from "./Tag";

type Density = "light" | "medium" | "full";

interface Navigation {
  jump(key: string): boolean;
  page(delta: number): boolean;
}

export function AltOverlay() {
  const win = useOwnerWindow();
  const { altOverlayTrigger, altOverlayTerminal, altOverlayDensity } = useUiPrefs();
  const [open, setOpen] = useState(false);
  const focus = useRef<HTMLDivElement>(null);
  const hintsId = useId();
  const detailsId = useId();
  const nav = useRef<Navigation | null>(null);
  const { t } = useI18n();
  useEffect(() => installAltOverlay(win, { altOverlayTrigger, altOverlayTerminal }, {
    show: () => setOpen(true),
    hide: () => setOpen(false),
    focus: () => focus.current?.focus({ preventScroll: true }),
    jump: key => nav.current?.jump(key) ?? false,
    page: delta => nav.current?.page(delta) ?? false,
  }), [win, altOverlayTrigger, altOverlayTerminal]);
  // A permanent, non-editable focus stop lets the IME release the composer
  // synchronously, before the very next key, even with a busy React tree.
  return win && createPortal(<>
    <div ref={focus} tabIndex={-1} role="group" aria-label={open ? t("altOverlay.guide") : undefined}
      aria-describedby={open ? hintsId : undefined} aria-details={open ? detailsId : undefined} className="pointer-events-none sr-only outline-none" />
    {/* Focus precedes the first measurement. Announce the key list when it arrives. */}
    <div className="pointer-events-none sr-only" id={hintsId} aria-live="polite" aria-atomic="true">
      {open && <Layer navigation={nav} density={altOverlayDensity} detailsId={detailsId} />}
    </div>
  </>, win.document.body);
}

function Layer({ navigation, density, detailsId }: { navigation: React.RefObject<Navigation | null>; density: Density; detailsId: string }) {
  const { t } = useI18n();
  const win = useOwnerWindow();
  const windowKey = useWindowKey();
  const view = useNeedsYouView();
  const running = useBackgroundOperations(s => operationsSummary(s.operations).running);
  const [model, setModel] = useState<OverlayModel | null>(null);
  const [prefix, setPrefix] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const [pagination, setPagination] = useState("");
  const full = density === "full";

  useLayoutEffect(() => {
    const measure = () => setModel(inWindow(windowKey, () => readOverlay(win.document, view.scope, view.rows, view.items, full)));
    measure();
    let frame = 0;
    const refresh = (e?: Event) => {
      if (e?.target === list.current || frame) return;
      frame = win.requestAnimationFrame(() => { frame = 0; measure(); });
    };
    // A drawer or another workspace may still be sliding into place.
    const observer = resizeObserverFor(win, () => refresh());
    for (const el of win.document.querySelectorAll("[data-conv-pane], [data-shelf-body], [data-shelf-rail], [data-sidebar-mode]")) observer?.observe(el);
    win.addEventListener("resize", refresh);
    win.addEventListener("scroll", refresh, true);
    win.addEventListener("transitionend", refresh, true);
    return () => {
      observer?.disconnect();
      win.removeEventListener("resize", refresh);
      win.removeEventListener("scroll", refresh, true);
      win.removeEventListener("transitionend", refresh, true);
      win.cancelAnimationFrame(frame);
    };
  }, [win, windowKey, view.scope, view.rows, view.items, full]);

  useLayoutEffect(() => {
    if (!model) return;
    const scroll = (delta: number) => {
      const el = list.current;
      if (!el || !el.clientHeight || el.scrollHeight <= el.clientHeight) {
        setPagination("");
        return false;
      }
      const step = Math.max(1, el.clientHeight - 28);
      el.scrollTop += step * delta;
      const last = el.scrollHeight - el.clientHeight;
      const total = Math.ceil(last / step) + 1;
      setPagination(t("altOverlay.pagesGuide", { n: el.scrollTop >= last - 1 ? total : 1 + Math.round(el.scrollTop / step), total }));
      return true;
    };
    scroll(0);
    navigation.current = {
      page: scroll,
      jump: key => {
        const sequence = prefix + key;
        const match = model.hints.find(h => h.key === sequence);
        if (match) {
          inWindow(windowKey, match.run);
          return true;
        }
        setPrefix(model.hints.some(h => h.key.startsWith(sequence)) ? sequence : "");
        return false;
      },
    };
    return () => { navigation.current = null; };
  }, [navigation, model, prefix, t, windowKey]);

  if (!model) return null;
  const needs = model.needs.length;
  const notifications = <>
    {needs > 0 && <span className="text-warn-text">{t("altOverlay.needs", { n: needs })}</span>}
    {running > 0 && <span>{t("altOverlay.operations", { n: running })}</span>}
  </>;
  const guide = <>{prefix && <OverlayKey value={prefix} />}{t("altOverlay.guide")}</>;
  const visual = (
    <div id={detailsId} data-alt-overlay={density} data-native-occludes="" className={`pointer-events-none fixed inset-0 z-[200] overflow-hidden text-caption tabular-nums select-none ${full ? "bg-black/30" : "bg-black/10"}`}>
      {density === "medium" && <>
        {model.sidebar && <Summary rect={model.sidebar}>
          <strong>{t("altOverlay.sidebar")}</strong>
          {view.rows.length > 0 && <span>{t("altOverlay.agents", { n: view.rows.length })}</span>}
          {needs > 0 && <span className="text-warn-text">{t("altOverlay.needs", { n: needs })}</span>}
        </Summary>}
        {model.workspaces.map((pane, i) => <Summary rect={pane.rect} key={i}><PaneLine pane={pane} index={model.workspaces.length > 1 ? i + 1 : null} /></Summary>)}
        {model.rails.map((rail, i) => rail.body && <Summary rect={rail.body} key={i} below={model.workspaces.some(({ rect }) =>
          Math.abs(rect.top - rail.body!.top) < 26 && rect.left < rail.body!.right && rect.right > rail.body!.left)}>
          <strong>{t("altOverlay.shelf")}</strong>
          <span className="min-w-0">{rail.pages.find(p => p.current)?.name}</span>
          {rail.pages.length > 0 && <span>{t("altOverlay.pages", { n: rail.pages.length })}</span>}
          <TabCount n={rail.pages.reduce((n, p) => n + p.facts.tabs, 0)} />
        </Summary>)}
        {model.bell && (needs > 0 || running > 0) && <div data-overlay-summary="notifications" className={SUMMARY}
          style={{ ...(model.bell.left > win.innerWidth / 2 ? { right: Math.max(6, win.innerWidth - model.bell.right - 18) } : { left: Math.max(6, model.bell.left - 18) }),
            top: model.bell.top > 40 ? model.bell.top - 36 : model.bell.bottom + 4 }}>
          {notifications}
        </div>}
      </>}
      {!full && model.rails.map((rail, i) => <RailLabels key={i} rail={rail} light={density === "light"} />)}
      {model.hints.map(h => h.rect && h.key.startsWith(prefix) && <KeyAt key={h.key} hint={h} prefix={prefix} />)}
      {full ? (
        <div className="absolute top-1/2 left-1/2 flex max-h-[calc(100%-6rem)] w-[min(640px,calc(100%-6rem))] -translate-1/2 flex-col gap-2 rounded-card bg-float p-3.5 text-meta shadow-e2">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="truncate text-ui">{t("altOverlay.summary", { name: scopeTitle(view.scope.scope, useApp.getState().hosts, { all: t("hostSwitcher.all") }) })}</strong>
            {needs > 0 && <Tag tone="attention">{t("altOverlay.needs", { n: needs })}</Tag>}
            {running > 0 && <Tag>{t("altOverlay.operations", { n: running })}</Tag>}
          </div>
          <div ref={list} className="grid min-h-0 grid-cols-1 gap-3 overflow-hidden min-[660px]:grid-cols-2">
            <Overview model={model} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border pt-2 text-caption text-muted">
            {guide}{pagination && <span>{pagination}</span>}
          </div>
        </div>
      ) : <div className="absolute bottom-28 left-1/2 flex max-w-[95%] -translate-x-1/2 items-center gap-2 rounded-ctl bg-(--tip-bg) px-3 py-1.5 text-meta text-(--tip-fg) shadow-e2">{guide}</div>}
    </div>
  );
  // Chromium limits traversal of aria-describedby descendants. One text
  // node keeps long lists intact, including the multi-letter sequences.
  const description = model.hints.filter(h => h.key.startsWith(prefix))
    .map(h => `${h.key.split("").join(" ")} · ${h.name}`).join(", ");
  return <>{description}{createPortal(visual, win.document.body)}</>;
}

const SUMMARY = "absolute flex items-center gap-2 rounded-ctl bg-float px-2 py-1 text-muted whitespace-nowrap shadow-e2 [&_strong]:text-foreground";
function Summary({ rect, below, children }: { rect: DOMRect; below?: boolean; children: ReactNode }) {
  return <div data-overlay-summary="" className={`${SUMMARY} overflow-hidden [&>span]:truncate`}
    style={{ left: rect.left + 6, top: Math.max(4, rect.top + (below ? 30 : 3)), maxWidth: rect.width - 12 }}>{children}</div>;
}

function KeyAt({ hint, prefix }: { hint: Hint; prefix: string }) {
  const r = hint.rect!;
  const title = hint.el?.closest("[data-window-bar]");
  const right = hint.el?.closest('[data-shelf-card="rail-right"], [data-ws-rail-at="right"]');
  const position: CSSProperties = title
    ? { left: r.left + Math.min(r.width / 2, 16), transform: "translateX(-50%)", top: r.bottom - 4 }
    : { left: Math.max(1, right ? r.right + 6 : r.left - 6), transform: right ? "translateX(-100%)" : undefined, top: Math.max(1, r.top - 5) };
  return <OverlayKey value={hint.key.slice(prefix.length)} style={{ position: "absolute", ...position }} />;
}

function PaneLine({ pane, index }: { pane: PaneSummary; index: number | null }) {
  const { t } = useI18n();
  const { row, pending, alarms, delegations } = pane;
  return <>
    <strong>{t("altOverlay.workspace")}{index ? ` ${index}` : ""}</strong>
    {row && <span className="min-w-0 truncate text-foreground">{shownName(row)}</span>}
    {pending > 0 && <span className="text-warn-text">{t("altOverlay.pending", { n: pending })}</span>}
    {row && <span>{rowStatusWords(t, row)}</span>}
    {delegations > 0 && <span>{t("altOverlay.delegations", { n: delegations })}</span>}
    {alarms > 0 && <span>{t("altOverlay.alarms", { n: alarms })}</span>}
  </>;
}

function TabCount({ n }: { n: number }) {
  const { t } = useI18n();
  return n > 0 ? <span>{t("altOverlay.tabs", { n })}</span> : null;
}

function PageLine({ page, light, chip }: { page: RailPage; light?: boolean; chip?: boolean }) {
  const { t } = useI18n();
  const { tabs, running, pending, unread } = page.facts;
  const attention = chip ? "rounded-chip bg-float px-1 text-warn-text" : "text-warn-text";
  return <>
    <span className={`min-w-0 truncate ${chip ? "font-semibold" : "mr-auto text-meta text-foreground"}`}>{page.name}</span>
    {unread > 0 && <span className={attention}>{t("altOverlay.unread", { n: unread })}</span>}
    {pending > 0 && <span className={attention}>{t("altOverlay.pending", { n: pending })}</span>}
    {!light && tabs > 0 && <span className={chip ? "opacity-75" : ""}><TabCount n={tabs} /></span>}
    {!light && running > 0 && <span className={chip ? "opacity-75" : ""}>{t("altOverlay.running", { n: running })}</span>}
  </>;
}

function RailLabels({ rail, light }: { rail: Rail; light: boolean }) {
  const win = useOwnerWindow();
  const left = rail.body ? rail.body.left < rail.rect.left : rail.rect.left > win.innerWidth / 2;
  return <>{rail.pages.map((p, i) => {
    const r = p.rect;
    if (!r) return null;
    // On a portrait rail each label grows away from its own button, so
    // neighbouring names never stack over one another.
    const style: CSSProperties = rail.edge ? {
      writingMode: "vertical-rl", left: r.left + r.width / 2, transform: "translateX(-50%)",
      ...(r.top > win.innerHeight / 2 ? { bottom: win.innerHeight - r.top - 5 } : { top: r.bottom - 5 }),
      maxHeight: win.innerHeight * 0.42,
    } : {
      top: r.top + r.height / 2, transform: "translateY(-50%)",
      ...(left ? { right: win.innerWidth - r.left - 5 } : { left: r.right - 5 }),
      maxWidth: Math.min(320, (left ? r.left : win.innerWidth - r.right) - 6),
    };
    return <span key={i} data-overlay-label="" style={style} className="absolute flex items-center gap-1.5 overflow-hidden rounded-chip bg-(--tip-bg) px-1.5 py-1 text-caption whitespace-nowrap text-(--tip-fg) shadow-e2">
      <PageLine page={p} light={light} chip />
    </span>;
  })}</>;
}

function Overview({ model }: { model: OverlayModel }) {
  const { t } = useI18n();
  const items = model.needs;
  const pages = model.rails.flatMap(r => r.pages);
  const heading = "mt-2 mb-1 text-caption text-subtle first:mt-0";
  const line = "flex min-h-6 items-center gap-1.5 overflow-hidden whitespace-nowrap text-caption text-muted";
  return <>
    <div className="min-w-0">
      {[false, true].map(shared => {
        const group = pages.filter(p => p.shared === shared);
        return group.length > 0 && <Fragment key={String(shared)}>
          <h3 className={heading}>{t(shared ? "altOverlay.shared" : "altOverlay.private")} · {t("altOverlay.pages", { n: group.length })}</h3>
          {group.map(p => <div className={line} key={p.key}><OverlayKey value={p.key} /><PageLine page={p} /></div>)}
        </Fragment>;
      })}
    </div>
    <div className="min-w-0">
      <h3 className={heading}>{t("altOverlay.alerts")}</h3>
      {items.length === 0 && <div className={line}>{t("altOverlay.empty")}</div>}
      {items.map(item => <div key={item.key} className={line}>
        <OverlayKey value={model.agents.get(item.key)!.key} />
        <span className="mr-auto max-w-1/2 truncate text-meta text-foreground">{item.chip.name}</span>
        <span className="truncate text-warn-text">{needReason(t, item)}</span>
      </div>)}
      {model.workspaces.length > 0 && <h3 className={heading}>{t("altOverlay.panes")}</h3>}
      {model.workspaces.map((pane, i) => <div key={i} className={line}><PaneLine pane={pane} index={model.workspaces.length > 1 ? i + 1 : null} /></div>)}
    </div>
  </>;
}
