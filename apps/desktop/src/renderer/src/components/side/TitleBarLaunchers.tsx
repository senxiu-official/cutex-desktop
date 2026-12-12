// The title bar's right-side part (docs/desktop-modules.md §18.3, owner 2026-10-12): a launcher bar of
// side-component TYPES, Chrome side-panel style — [pinned launchers…] [＋] [side toggle].
// - A launcher (lib/sideLaunchers launcherClickAction): on the current page → the page-button icon rule;
//   on another page → reveal it there; nowhere → open it here; Ctrl/⌘ / middle click = a new instance (multi, background; + Shift = shown). Right-click = 新… /
//   从标题栏取消固定. Badges = the kind's visible instances' useTab probes (no polling of its own).
// - ＋ = the launcher menu (every launchable kind with a pin toggle, 「新…」, 新的一列, 本列 ▸).
// - The toggle (Ctrl+Alt+B) carries the column's summary badge while the tool area is hidden with one column.
// Narrow windows: pinned launchers that do not fit move into ＋ (lib/sideLauncherView useLauncherFit).
// Column actions (钉住, ⤢ ⛶, 列菜单) live in ＋ → 本列 (v1.17: no page buttons, every tool column is on screen).
import { useRef, type MouseEvent } from "react";
import { PanelRight, PanelRightClose, Plus } from "lucide-react";
import { useI18n } from "../../i18n";
import { ICON_GHOST } from "../Button";
import { preloadPage } from "../../lib/lazyPage";
import { contextMenu, openMenuFrom } from "../../lib/contextMenu";
import { sideRegistry, useSideView } from "../../lib/sideComponents";
import { shownPages, visibleCards } from "../../lib/sideLayout";
import { useSide } from "../../lib/sideLayoutStore";
import { useLauncherFit, useLaunchers } from "../../lib/sideLauncherView";
import { launcherContextMenu, launcherMenu, pressLauncher, type Launchable } from "../../lib/sideMenus";
import { toggleSideColumn } from "../../lib/sideOpen";
import { newInstanceKey, openModifiers, PLAIN_OPEN } from "../../lib/openModifiers";
import { attentionText, kindBadges, pillContent } from "../../lib/sidePills";
import { keyVar } from "../../lib/keybindings";
import { InfoMark } from "../InfoMark";

/** A launcher's badges: red count (attention), else the unread dot; busy = a green pulse. */
function Badges({ attention, unread, busy }: { attention: number; unread: boolean; busy: boolean }) {
  const ring = "ring-2 ring-(--win)";
  return (
    <>
      {attention > 0 && (
        <span className={`absolute -top-[3px] -right-[5px] z-[1] h-3.5 min-w-3.5 rounded-full bg-danger-solid px-[3px] text-center text-[9px] leading-[14px] font-bold text-white ${ring}`}>{attentionText(attention)}</span>
      )}
      {attention === 0 && unread && <span className={`absolute top-px right-px h-[7px] w-[7px] rounded-full bg-accent ${ring}`} />}
      {busy && <span className="side-busy absolute right-px bottom-px h-1.5 w-1.5 rounded-full bg-ok" />}
    </>
  );
}

// The shared bar icon button (components/Button ICON_GHOST: hover, pressed fill and press-in, focus ring); no-drag in the window bar.
const BTN = `[app-region:no-drag] relative ${ICON_GHOST}`;

function Launcher({ item, inView }: { item: Launchable; inView: boolean }) {
  const layout = useSide((s) => s.layout);
  const tabInfo = useSide((s) => s.tabInfo);
  const ctx = useSideView();
  const badges = kindBadges(layout, item.kind, ctx, (id) => tabInfo[id]);
  const press = (e: MouseEvent) => pressLauncher(item.kind, item.multi ? openModifiers(e) : PLAIN_OPEN);
  const Icon = item.Icon;
  const preload = () => void preloadPage(sideRegistry().get(item.kind)?.item.Body);
  return (
    <button
      onPointerEnter={preload}
      onFocus={preload}
      onClick={press}
      onAuxClick={(e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        press(e);
      }}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault(); // no autoscroll
      }}
      onContextMenu={contextMenu(() => launcherContextMenu(item.kind))}
      data-tip={item.label}
      aria-label={item.label}
      aria-pressed={inView}
      data-side-launcher={item.kind}
      className={`${BTN} ${inView ? "bg-hover text-foreground" : ""}`}
    >
      <Icon size={16} />
      <Badges attention={badges.attention} unread={badges.unread} busy={badges.busy} />
    </button>
  );
}

export function TitleBarLaunchers() {
  const { t } = useI18n();
  const ctx = useSideView();
  const layout = useSide((s) => s.layout);
  const tabInfo = useSide((s) => s.tabInfo);
  const { pinned } = useLaunchers();
  // The launchers with their ⓘ (it shows once one that opens several is among them): the fit counts both.
  const group = useRef<HTMLSpanElement>(null);
  const fit = useLauncherFit(group, pinned.length, pinned.findIndex((item) => item.multi));
  const shown = pinned.slice(0, fit);
  const hidden = pinned.length - shown.length;

  // Kinds with a visible pane in a tool column on screen (pressed look).
  const inView = new Set(shownPages(layout, ctx).flatMap((page) => visibleCards(layout, page, ctx).flatMap((c) => c.tabs.map((id) => layout.instances[id]?.kind ?? c.kind))));

  // Closed, one page: its summary (attention count or unread dot) on the toggle.
  let badge: { attention: number; unread: boolean } | null = null;
  if (!layout.open && layout.pages.length === 1) {
    const p = pillContent(layout, layout.pages[0]!, ctx, (id) => tabInfo[id]);
    if (p.attention || p.unread) badge = { attention: p.attention, unread: p.unread };
  }

  const plusTip = hidden ? t("side.launcherMenuMore", { n: hidden }) : t("side.launcherMenu");
  // What a modifier / middle click on a launcher that can open several does (design 040 §2.1: not in the tips).
  const multiInfo = shown.filter((item) => item.multi).map((item) => t("side.launcherTipMulti", { name: item.label, key: newInstanceKey() })).join("\n");
  return (
    <>
      <span ref={group} data-side-launcher-group className="flex shrink-0 items-center">
      <span data-side-launchers className="flex shrink-0 items-center gap-0.5">
        {shown.map((item) => (
          <Launcher key={item.kind} item={item} inView={inView.has(item.kind)} />
        ))}
      </span>
      {multiInfo && <InfoMark text={multiInfo} className="hover-info px-0.5 [app-region:no-drag]" />}
      </span>
      <button onClick={(e) => openMenuFrom(e.currentTarget, launcherMenu())} data-tip={plusTip} aria-label={plusTip} aria-haspopup="menu" data-side-launcher-menu className={BTN}>
        <Plus size={16} />
        {hidden > 0 && <span className="absolute top-1 right-1 h-[5px] w-[5px] rounded-full bg-subtle" />}
      </button>
      <button onClick={toggleSideColumn} data-tip={t("side.toggleHint", keyVar("sideToggle"))} aria-label={t("side.toggle")} aria-pressed={layout.open} className={`${BTN} ${layout.open ? "bg-hover text-foreground" : ""}`}>
        {layout.open ? <PanelRightClose size={16} /> : <PanelRight size={16} />}
        {badge &&
          (badge.attention ? (
            <span className="absolute -top-0.5 -right-0.5 h-3.5 min-w-3.5 rounded-full bg-danger-solid px-[3px] text-center text-[9px] leading-[14px] font-bold text-white">{attentionText(badge.attention)}</span>
          ) : (
            <span className="absolute top-1 right-1 h-[7px] w-[7px] rounded-full bg-accent" />
          ))}
      </button>
    </>
  );
}
