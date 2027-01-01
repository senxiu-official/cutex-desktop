// A Shelf's Shelf Rail (docs/desktop-modules.md §24.12; canvas principles §6; prototype
// .claude/preview-shelves.html scenario A): a column of page buttons on the Shelf's outer edge (or inner,
// per Shelf) — each the page's icon with its name as tooltip (Alt+n), the page in view marked — then ＋ (a
// new page, ≤ 50) and, at the bottom, the collapse button and ⋯ (the Shelf's menu). A collapsed Shelf (owner
// 2026-10-21; prototype .claude/preview-design-v1.html §3 a) is this rail only, on its own backdrop, no page
// marked: a page button expands the Shelf to that page; the page in view of an expanded Shelf does nothing (owner
// 2026-10-22) — the avatar at the top is the toggle (ShelfAvatar: click = 收起 / 展开, right-click = the Shelf's menu). Right-click a page button: 重命名 / 换图标 /
// 上移 / 下移 / 删除. Page buttons and ＋ are drop targets while a pane is dragged (lib/sideDnd: hovering
// 0.4 s shows the page; data-shelf-page / data-shelf-add). The name / icon / colour popover (./PagePopover) opens beside a page.
// Shelf Rail 常驻 (owner 2026-10-21, default on): a closed tool area's Shelves draw this rail as collapsed (a page
// button opens it to that page); an empty Shelf draws EmptyShelfRail (the avatar + ＋ = the launchers).
// Portrait (lib/portrait RailEdgeContext, owner 2026-10-30): the same rail drawn horizontally across its Shelf's edge toward
// the conversation — the avatar, the page buttons in a row, ⋯ at the far end; the page in view marked on the edge toward
// the panes. Landscape (no context) draws exactly as before.
import { useIconBindings, pageIconKey, paneIconKey } from "../../lib/iconPacks";
import { shelfAvatarHowTo, shelfAvatarMenu, shelfAvatarTip, shelfToggleEffect, type ShelfOwner } from "../../lib/shelfAvatar";
import { useForetell, withHandlers } from "../../lib/foretell";
import { focusPeer } from "../../lib/shelfSource";
import { toggleShelfGrow } from "../../lib/panelGrow";
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Plus, X } from "lucide-react";
import { PRESS_AVATAR, PRESS_ICON, PRESS_ROW, REVEAL_ON_FOCUS } from "../Button";
import { useI18n } from "../../i18n";
import type { ItemId } from "../../modules/types";
import { contextMenu, openMenuAt, openMenuFrom } from "../../lib/contextMenu";
import { panelGuideTail } from "../../lib/panelGuideMenu";
import { cardName, pageLabel, toggleShelfMode } from "../../lib/sideActions";
import { useSideRegistry } from "../../lib/sideComponents";
import { MAX_SHELF_PAGES, NARROW_RAIL_BOX, RAIL_WIDE, findPage, pageAsShown, shownCards, type Shelf, type ShelfSide, type SidePage, type SideViewContext } from "../../lib/sideLayout";
import { emptySlots, slotInfo } from "../../lib/hiddenPage";
import { emptySlotsTip, ownerName } from "../../lib/hiddenPageNames";
import { useApp } from "../../store";
import { useConvSession } from "../../lib/workspaceRowView";
import { shelfLauncherMenu } from "../../lib/convPaneControls";
import { Avatar } from "../Avatar";
import { useRailLabels } from "../../lib/railLabels";
import { liveConversation, useSide } from "../../lib/sideLayoutStore";
import { useRailNews } from "../../lib/railNews";
import { useShelfLayout } from "../../lib/shelfSource";
import { sideDragHandle, useSideDnd } from "../../lib/sideDnd";
import { DROP_TINT, dropTint } from "../../lib/dropTint";
import { autoGlyph, pageGlyph, pageInkStyle } from "../../lib/shelfIcons";
import { GlyphView, PagePopover } from "./PagePopover";
import { pageMenu, shelfMenu } from "../../lib/shelfMenus";
import { useHostScope } from "../../lib/useHostScope";
import { addPage, deletePage, paneIconClick, railPageClickNow, usePagePopover } from "../../lib/shelves";
import { CountBadge } from "../../components/Tag";
import { digitBindingLabel } from "../../lib/keybindings";
import { SelectionMark } from "../SelectionMark";
import { RoomFoldedContext, STACK_RAIL_H, useRailEdge } from "../../lib/portrait";
import { shelfCollapseForetell } from "../../lib/menuForetells";
import { isElement, ownerWindowOf } from "../../lib/ownerWindow";
import { InfoMark } from "../InfoMark";
import { useRailScroll } from "../../lib/railScroll";
import { inWindow, useWindowKey } from "../../lib/windowScope";
import { RailTrayEntries } from "./RailTrayEntries";
import { useShelfPeer } from "../../lib/shelfSourceContext";

/** The owner avatar's wrapper on a horizontal rail (portrait): the avatar, then a short vertical separator. */
const OWNER_ACROSS = "mr-0.5 flex shrink-0 flex-row items-center gap-1 pl-0.5";

/** Spare room (px) a compact rail needs before it goes back to the roomy 公共区 divider (that adds about 12 px). */
const ROOMY_EXTRA = 24;

const BTN = `relative flex size-[34px] shrink-0 items-center justify-center rounded-ctl text-muted transition-[background,color,transform] duration-(--motion-short) ease-(--ease-standard) hover:bg-hover hover:text-foreground ${PRESS_ICON}`;
/** 「Rail 显示文字」: a page row (icon where the narrow rail has it, the name right beside it). */
const BTN_WIDE = BTN.replace("size-[34px]", "h-[34px] w-full").replace("justify-center", "justify-start gap-1.5 px-2");

/** The Shelf's collapse / expand icon: a panel toward the window edge it sits on, open or closed (never a page's icon). */
export function shelfToggleIcon(side: ShelfSide, collapsed: boolean) {
  const right = side === "right";
  return collapsed ? (right ? PanelRightOpen : PanelLeftOpen) : right ? PanelRightClose : PanelLeftClose;
}

/**
 * The owning conversation's small avatar at the top of a Shelf Rail (owner 2026-10-21): whose Shelf this is,
 * beside two workspaces above all. `onClick`: another workspace's rail focuses that workspace.
 */
export function RailOwner({ hostId, sessionId, onClick }: { hostId: string; sessionId: string | null; onClick?: () => void }) {
  const session = useConvSession(hostId, sessionId);
  const across = useRailEdge() !== null;
  if (!session) return null;
  const avatar = <Avatar name={session.displayName} avatar={session.avatar} seed={session.cutexSessionId} size={20} />;
  return (
    <span data-shelf-owner={session.cutexSessionId} data-tip={session.displayName} className={across ? OWNER_ACROSS : "mb-0.5 flex shrink-0 flex-col items-center gap-1 pt-0.5"}>
      {onClick ? (
        <button type="button" onClick={onClick} aria-label={session.displayName} className={`rounded-full ${PRESS_AVATAR}`}>
          {avatar}
        </button>
      ) : (
        avatar
      )}
      <span aria-hidden className={across ? "h-5 w-px bg-border" : "h-px w-5 bg-border"} />
    </span>
  );
}

/**
 * The avatar at the top of a Shelf's rail (design 009, owner 2026-10-22): whose Shelf this is (`owner`, a 公共区 page
 * in view too — owner 2026-12-05; a Shelf of no agent: the Shelf's toggle icon — same behaviour) and its toggle: a click
 * folds the Shelf to its rail / expands it, right-click the Shelf's menu (lib/shelfAvatar). Another workspace's
 * Shelf (`peerKey`) becomes the live one on the press first. Both carry 动作预告 from the same effects.
 */
export function ShelfAvatar({ shelfId, owner, collapsed, side = "right", peerKey = null }: { shelfId: string; owner: { hostId: string; sessionId: string } | null; collapsed: boolean; side?: ShelfSide; peerKey?: string | null }) {
  const session = useConvSession(owner?.hostId ?? "", owner?.sessionId ?? null);
  const who: ShelfOwner | null = owner && session ? { hostId: owner.hostId, sessionId: owner.sessionId, name: session.displayName } : null;
  // Portrait (P4): a rail folded only for lack of room in the band — a click shows that Shelf (SideArea showRoomFolded),
  // so it previews that, not 「收成 Rail」 (its layout keeps it expanded).
  const roomFolded = useContext(RoomFoldedContext);
  const fh = useForetell(() => (roomFolded ? shelfCollapseForetell(side, true) : shelfToggleEffect(shelfId).foretell));
  const tip = shelfAvatarTip(who);
  const Toggle = shelfToggleIcon(side, collapsed);
  const across = useRailEdge() !== null;
  return (
    <span data-shelf-owner={who?.sessionId ?? ""} className={across ? OWNER_ACROSS : "mb-0.5 flex shrink-0 flex-col items-center gap-1 pt-0.5"}>
      <button
        type="button"
        data-shelf-avatar={shelfId}
        data-side-nodrag
        data-tip={tip}
        aria-label={tip}
        aria-expanded={!collapsed}
        {...withHandlers({ onPointerDown: () => peerKey && focusPeer(peerKey) }, fh)}
        onClick={() => shelfToggleEffect(shelfId).run()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (peerKey) focusPeer(peerKey);
          openMenuAt(e.clientX, e.clientY, shelfAvatarMenu(shelfId, who));
        }}
        className={`flex size-[26px] items-center justify-center rounded-full text-muted hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/50 ${PRESS_ICON}`}
      >
        {who && session ? (
          <Avatar name={session.displayName} avatar={session.avatar} seed={session.cutexSessionId} size={20} />
        ) : (
          <Toggle size={15} />
        )}
      </button>
      <span aria-hidden className={across ? "h-5 w-px bg-border" : "h-px w-5 bg-border"} />
    </span>
  );
}

/** The host of a 公共区 page's host- or workspace-bound pane (a terminal) that is not `hostId` (the first; null: none). */
function pageOtherHost(layout: { instances: Record<string, { binding: { kind: string; hostId?: string } }> }, page: SidePage, hostId: string): string | null {
  for (const c of page.cards)
    for (const id of c.tabs) {
      const b = layout.instances[id]?.binding;
      if (b && (b.kind === "host" || b.kind === "workspace") && b.hostId && b.hostId !== hostId) return b.hostId;
    }
  return null;
}

/**
 * The rail's divider between the private zone and the 公共区 (owner 2026-12-05): a line with 「公共」 under it; while a
 * page / pane is dragged a dashed drop box 「公共区」 (lib/sideDnd `data-shelf-zone`). Horizontal rail (portrait): a
 * vertical line. `roomy` (owner 2026-12-14: no card — a gap, a clearer line, a small 「公共」): more space either side and
 * a stronger line; a rail that has to scroll keeps the tight hairline.
 */
function ZoneLine({ shelfId, across, dragging, roomy }: { shelfId: string; across: boolean; dragging: boolean; roomy: boolean }) {
  const { t } = useI18n();
  const peerKey = useShelfPeer()?.key ?? null;
  // This conversation's box only: Shelf ids repeat across conversations (review of 834636a70).
  const hot = useSideDnd((s) => s.target?.kind === "zone" && s.target.shelfId === shelfId && (s.peer ?? null) === peerKey);
  if (dragging)
    return (
      <div data-shelf-zone={shelfId} data-shelf-zone-armed="" className={`flex shrink-0 items-center justify-center rounded-ctl border-[1.5px] border-dashed text-center text-caption/[inherit] leading-tight ${across ? "mx-[3px] h-[30px] px-2" : "my-[3px] w-[34px] py-1.5"} ${hot ? `border-accent text-accent ${DROP_TINT}` : "border-accent/70 text-accent"}`}>
        {t("shelf.zone.name")}
      </div>
    );
  const line = !roomy
    ? <span aria-hidden className={across ? "h-5 w-px bg-border" : "h-px w-6 bg-border"} />
    // Owner 2026-12-14 「一根亮线或双横线」: one short, stronger line (the double hairline was busier; see the review shots).
    : <span aria-hidden data-shelf-zone-mark="line" className={`rounded-full bg-subtle/55 ${across ? "h-5 w-[2px]" : "h-[2px] w-6"}`} />;
  return (
    <div data-shelf-zone={shelfId} data-shelf-zone-roomy={roomy ? "" : undefined} role="separator" aria-label={t("shelf.zone.name")} data-tip={t("shelf.zone.publicTip")}
      className={`flex shrink-0 items-center text-subtle ${across ? `h-[30px] flex-row ${roomy ? "mx-[8px] gap-1" : "mx-[3px] gap-0.5"}` : `w-[34px] flex-col ${roomy ? "my-[8px] gap-1" : "my-[3px] gap-0.5"}`}`}>
      {line}
      <span className="text-[9px] leading-none">{t("shelf.zone.short")}</span>
    </div>
  );
}

/**
 * 「私有区」 drop box (owner 2026-12-19): while a page is dragged and there is a current {{agent}} (a private zone), beside
 * the ＋ 「新页」 and before the 公共区 box: a 公共区 page dropped here goes back to this agent's private zone (lib/sideDrop
 * `private`, the page menu's 移回私有区). A private page of this Shelf shows nothing changes (like 公共区 for a 公共区 page).
 */
function PrivateDrop({ shelfId, across }: { shelfId: string; across: boolean }) {
  const { t } = useI18n();
  const peerKey = useShelfPeer()?.key ?? null;
  const hot = useSideDnd((s) => s.target?.kind === "private" && s.target.shelfId === shelfId && (s.peer ?? null) === peerKey);
  return (
    <div data-shelf-private={shelfId} className={`flex shrink-0 items-center justify-center rounded-ctl border-[1.5px] border-dashed text-center text-caption/[inherit] leading-tight ${across ? "mx-[3px] h-[30px] px-2" : "my-[3px] w-[34px] py-1.5"} ${hot ? `border-accent text-accent ${DROP_TINT}` : "border-accent/70 text-accent"}`}>
      {t("shelf.zone.privateName")}
    </div>
  );
}

export function ShelfRail({ shelf, pages, shown, collapsed = false, at, owner, ctx }: { shelf: Shelf; pages: readonly SidePage[]; shown: string | null; collapsed?: boolean; at?: ShelfSide; owner?: ReactNode; /** The view the rail is drawn for (its tooltips say what of a page is empty for it). */ ctx?: SideViewContext }) {
  const { t } = useI18n();
  const registry = useSideRegistry();
  const tabInfo = useSide((s) => s.tabInfo);
  const privateIcons = useIconBindings();
  const iconScope = useSide(s => s.scope);
  const news = useRailNews((s) => s.pages);
  // The Shelf being drawn: the focused one, or the other workspace's live Shelf (§24.13).
  const layout = useShelfLayout();
  const peer = useShelfPeer();
  const focused = layout.activePage;
  const popover = usePagePopover();
  const windowKey = useWindowKey();
  const hot = useSideDnd((s) => (s.target?.kind === "page" ? s.target.pageId : null));
  const hotAdd = useSideDnd((s) => s.target?.kind === "newPage" && s.target.shelfId === shelf.id);
  // A page / ＋ under a dragged pane: an accent ring (only 框线+底色 also tints it).
  const hotLook = `scale-[1.08] text-accent ring-1 ring-accent/70 ${DROP_TINT}`;
  const hotTint = dropTint("var(--accent)", 15);
  const dragging = useSideDnd((s) => s.drag !== null);
  const draggingPage = useSideDnd((s) => s.drag?.type === "page");
  const focusedCard = useSide((s) => s.focusedCard);
  const all = layout.pages.filter((p) => p.shelf === shelf.id).length;
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  // The rail sits on the Shelf's window side ("outer") or next to the conversations ("inner"); the mark of
  // the page in view is on the rail's outer edge.
  const side = at ?? shelf.side;
  const atWindowEdge = shelf.options.railPlacement === "outer";
  const markRight = (side === "right") === atWindowEdge;
  // Portrait: across the Shelf's top (or bottom) edge; the page in view marked on the edge toward the panes.
  const edge = useRailEdge();
  // 「Rail 显示文字」 (owner 2026-12-14, 外观, default off): the side rail is RAIL_WIDE, each page's name right beside
  // its icon (the icons stay where the narrow rail has them). Not across the Shelf's edge (portrait), not in a narrow
  // window (lib/railLabels).
  const wide = useRailLabels((s) => s.on) && !edge;
  const pageLane = useRef<HTMLDivElement>(null);
  useRailScroll(pageLane, shown, pages.map(p => `${p.id}:${p.cards.length}`).join("|"), !!edge, dragging);
  // 公共区 divider (owner 2026-12-13 / 12-14): roomy (gap + clearer line) while every page fits; a rail that would
  // have to scroll draws the compact divider. Room = the lane's own size + the free space before ⋯ (it sits at the far
  // end); switching back needs ROOMY_EXTRA spare, more than the roomy look adds, so it never flaps at the edge.
  const navRef = useRef<HTMLElement>(null);
  const [roomy, setRoomy] = useState(true);
  const laneKey = pages.map((p) => `${p.id}:${p.shared ? 1 : 0}:${p.cards.length}`).join("|");
  useLayoutEffect(() => {
    const lane = pageLane.current, nav = navRef.current;
    if (!lane || !nav) return;
    const check = () => {
      const menu = nav.querySelector<HTMLElement>("[data-shelf-menu]");
      const l = lane.getBoundingClientRect(), m = menu?.getBoundingClientRect();
      const need = edge ? lane.scrollWidth : lane.scrollHeight;
      const free = m ? Math.max(0, (edge ? m.left - l.right : m.top - l.bottom) - 3) : 0;
      const room = (edge ? lane.clientWidth : lane.clientHeight) + free;
      setRoomy((was) => (was ? need <= room : need + ROOMY_EXTRA <= room));
    };
    check();
    const win = ownerWindowOf(nav);
    if (!win.ResizeObserver) return;
    const watch = new win.ResizeObserver(check);
    watch.observe(nav);
    watch.observe(lane);
    return () => watch.disconnect();
  }, [edge, laneKey, dragging]);
  const toward: "left" | "right" | "up" | "down" = edge === "top" ? "down" : edge === "bottom" ? "up" : side === "right" ? "left" : "right";
  const kindIcon = (kind: string) => registry.get(kind as ItemId)?.item.icon ?? null;
  // 公共区 (owner 2026-12-05): the private zone (this agent's own pages), ＋, the divider, then the 公共区.
  const own = pages.filter((p) => !p.shared);
  const pub = pages.filter((p) => p.shared);
  const hosts = useHostScope();
  const hereName = useApp((s) => (ctx?.sessionId ? ownerName(s, { hostId: ctx.hostId, sessionId: ctx.sessionId }) : null));
  const zoneOn = pub.length > 0 || dragging;
  // ＋ at the end of the private zone (a drop target while dragging: 新页面), and the 公共区's own ＋ at the end of the
  // 公共区 (owner 2026-12-05 「给公共shelf也加一个「添加」按钮」): the same new empty page, made a 公共区 page. Hidden while
  // a page / pane is dragged (the divider's 「公共区」 box takes those drops).
  const addTile = (shared: boolean) => {
    const label = t(shared ? "shelf.zone.addPage" : "shelf.addPage");
    const armed = !shared && dragging;
    const hotHere = !shared && hotAdd;
    return (
      <button
        {...(shared ? { "data-shelf-add-public": shelf.id } : { "data-shelf-add": shelf.id })}
        data-tip={label}
        aria-label={label}
        onClick={() => addPage(shelf.id, shared ? { shared: true } : {})}
        data-shelf-add-armed={armed ? "" : undefined}
        style={hotHere ? hotTint : undefined}
        className={
          edge
            ? `ml-[3px] flex h-[30px] shrink-0 items-center justify-center rounded-ctl border-[1.5px] border-dashed text-subtle transition-[transform,width,border-color] hover:bg-hover hover:text-foreground ${PRESS_ICON} ${armed ? "border-accent/70 px-2 text-caption/[inherit] leading-tight text-accent" : "w-[30px] border-subtle/45"} ${hotHere ? `border-accent ${hotLook}` : ""}`
            : `mt-[3px] ${wide ? "ml-[2px] " : ""}flex w-[30px] shrink-0 items-center justify-center rounded-ctl border-[1.5px] border-dashed text-subtle transition-[transform,height,border-color] hover:bg-hover hover:text-foreground ${PRESS_ICON} ${armed ? "h-10 border-accent/70 text-caption/[inherit] leading-tight text-accent" : "h-[30px] border-subtle/45"} ${hotHere ? `border-accent ${hotLook}` : ""}`
        }
      >
        {/* Design 038: while a page / pane is dragged the ＋ says what a drop there does. */}
        {armed ? t("shelf.dnd.newPageSlot") : <Plus size={14} />}
      </button>
    );
  };
  const addAndZone = () => (
    <>
      {all < MAX_SHELF_PAGES && addTile(false)}
      {draggingPage && ctx?.sessionId && <PrivateDrop shelfId={shelf.id} across={!!edge} />}
      {zoneOn && <ZoneLine shelfId={shelf.id} across={!!edge} dragging={dragging} roomy={roomy && pub.length > 0} />}
    </>
  );
  const popPage = useSide((state) => popover.scope === state.scope && popover.conv === inWindow(windowKey, liveConversation)
    ? findPage(state.layout, popover.pageId)
    : null);
  const popIndex = popPage ? pages.findIndex((p) => p.id === popPage.id) + 1 : 0;
  // A capsule's popover lists its panes, each with its own icon (owner 2026-12-21).
  const popCards = popPage ? (ctx ? shownCards(layout, popPage, ctx) : popPage.cards.filter((c) => c.tabs.length > 0)) : [];
  const popPanes = popPage && popCards.length > 1 ? popCards.map((card) => {
    let name = card.kind as string;
    try {
      name = cardName(card);
    } catch {
      // registry not up
    }
    return { card, name, first: popPage.cards[0]?.id === card.id, auto: autoGlyph({ cards: [card] }, kindIcon, (id) => tabInfo[id]) };
  }) : null;
  const [popAnchor, setPopAnchor] = useState<HTMLButtonElement | null>(null);
  const popId = popPage?.id;
  useLayoutEffect(() => {
    setPopAnchor(popId && popIndex > 0 ? buttons.current[popId] ?? null : null);
  }, [popId, popIndex]);
  // One page button (with its host mark and quick close): the private zone and the 公共区 draw the same tile.
  const tile = (page: SidePage) => {
        const k = pages.indexOf(page);
        // Icon, name and tooltip: what opens (lib/sideLayout pageAsShown).
        const seen = ctx ? pageAsShown(layout, page, ctx) : page;
        // The page's icon (its own, else 自动: what it shows) and its colour (the icon only: lib/shelfIcons pageInkStyle).
        const glyph = pageGlyph(seen, kindIcon, (id) => tabInfo[id]);
        const ink = pageInkStyle(page.color);
        // A collapsed Shelf marks no page (none is on screen).
        const on = !collapsed && page.id === shown;
        // Never the internal page id (p1) in front of the owner.
        let name = page.name ?? t("side.launcherName");
        try {
          name = pageLabel(seen);
        } catch {
          // registry not up
        }
        const attention = page.cards.reduce((n, c) => n + c.tabs.reduce((m, id) => m + (tabInfo[id]?.attention ?? 0), 0), 0);
        const busy = !attention && page.cards.some((c) => c.tabs.some((id) => tabInfo[id]?.busy));
        const pageKey = k === pages.length - 1 ? digitBindingLabel("shelfPage", 9) : k < 8 ? digitBindingLabel("shelfPage", k + 1) : "";
        const keyTip = pageKey ? `${name}  ·  ${pageKey}` : name;
        // Owner 2026-10-23: where the page shows (a shared page: every workspace), and — on hover only — which of its
        // panes are empty for this agent (empty slots, components/side/EmptySlot) and whose things they hold.
        const scopeTip = page.shared ? t("shelf.zone.publicTip") : hereName ? t("shelf.zone.privateTip", { name: hereName }) : t("shelf.zone.privateTipNone");
        // A 公共区 page holding another host's thing (a service page, a browser tab): that host's mark.
        const otherHost = page.shared && ctx ? pageOtherHost(layout, page, ctx.hostId) : null;
        const otherLook = otherHost ? hosts.host(otherHost) : null;
        const hostTip = otherHost ? t("shelf.zone.hostTip", { host: otherLook?.label ?? otherHost }) : null;
        // Only a page that keeps its layout draws empty slots (a page made by placement leaves them out).
        const empty = ctx && (page.kept || page.shared) ? emptySlots(layout, page, ctx) : [];
        const emptyInfo = ctx && empty.length ? slotInfo(layout, empty, ctx) : null;
        const emptyTip = emptyInfo ? emptySlotsTip(empty.length, page.cards.filter((c) => c.tabs.length > 0).length, emptyInfo, emptyInfo.owners.slice(0, 2).map((o) => ownerName(useApp.getState(), o))) : null;
        // Design 038: a page of several panes is a capsule of their icons (the frame drags the page, an icon its pane):
        // the panes the page draws for this agent (empty slots included).
        const cards = ctx ? shownCards(layout, page, ctx) : page.cards.filter((c) => c.tabs.length > 0);
        const multi = cards.length > 1;
        const privateKey = pageIconKey(privateIcons, iconScope, page);
        // The capsule's pane icons (each its own drag handle), none for the page (owner 2026-12-21): the icon picked for
        // the pane (我的图标 or the shared set), else its 自动 — its site's icon, a word of its title, else its kind — so
        // two panes of one kind (two web pages) tell apart. The page's colour tints them all.
        const paneIcons = () =>
          cards.map((card) => {
            const paneGlyph = pageGlyph({ cards: [card] }, kindIcon, (id) => tabInfo[id]);
            const paneKey = paneIconKey(privateIcons, iconScope, page.id, card.id, page.cards[0]?.id === card.id);
            let pane = card.kind as string;
            try {
              pane = cardName(card);
            } catch {
              // registry not up
            }
            return (
              <span
                key={card.id}
                data-shelf-pane={card.id}
                data-shelf-pane-focus={on && focusedCard === card.id ? "" : undefined}
                data-tip={dragging ? undefined : pane}
                // The icon is the pane's own handle: it claims the press before the capsule (lib/sideDnd).
                {...sideDragHandle(() => ({ type: "card", cardId: card.id }))}
                className="flex size-6 items-center justify-center rounded-full"
              >
                <GlyphView privateKey={paneKey} glyph={paneGlyph} size="sm" ink={ink} />
              </span>
            );
          });
        const tip = [keyTip, scopeTip, hostTip, emptyTip].filter(Boolean).join("\n");
        return (
          // The page button and its pin (a sibling: no button inside a button).
          <div key={page.id} className={wide ? "group/page relative flex w-full shrink-0" : "group/page relative flex shrink-0"}>
            <button
              ref={(el) => {
                buttons.current[page.id] = el;
              }}
              data-shelf-page={page.id}
              data-shelf-page-on={on ? "" : undefined}
              data-shelf-page-news={news[page.id] !== undefined ? "" : undefined}
              data-shelf-page-public={page.shared ? "" : undefined}
              data-shelf-page-host={otherHost ?? undefined}
              data-tip={dragging ? undefined : tip}
              aria-label={hostTip ? `${name} · ${hostTip}` : name}
              aria-current={on ? "page" : undefined}
              // Owner 2026-10-22: a page button drags its page (reorder in this rail, or to the other Shelf's rail); a
              // short press stays a click (lib/sideDnd), the click after a drop is swallowed.
              {...sideDragHandle(() => ({ type: "page", pageId: page.id }))}
              onClick={(e) => {
                const pane = isElement(e.target) ? e.target.closest<HTMLElement>("[data-shelf-pane]") : null;
                if (pane?.dataset.shelfPane) paneIconClick(page.id, pane.dataset.shelfPane);
                else railPageClickNow(page.id);
              }}
              onContextMenu={(e) => {
                const pane = isElement(e.target) ? e.target.closest<HTMLElement>("[data-shelf-pane]") : null;
                contextMenu(() => pageMenu(page.id, pane?.dataset.shelfPane ?? null))(e);
              }}
              data-shelf-capsule={multi ? "" : undefined}
              style={hot === page.id ? hotTint : undefined}
              className={
                multi && edge
                  ? `${PRESS_ROW} shelf-capsule relative flex h-[30px] shrink-0 flex-row items-center gap-[3px] rounded-card px-1 text-muted transition-[background,color,box-shadow,transform] duration-(--motion-short) ease-(--ease-standard) ${on ? "bg-surface text-foreground" : ""} ${hot === page.id ? hotLook : ""}`
                  : multi && wide
                  ? `${PRESS_ROW} shelf-capsule relative flex w-full shrink-0 flex-row items-start gap-1 rounded-card py-1 pr-2 pl-[2px] text-muted transition-[background,color,box-shadow,transform] duration-(--motion-short) ease-(--ease-standard) ${on ? "bg-surface text-foreground" : ""} ${hot === page.id ? hotLook : ""}`
                  : multi
                  ? `${PRESS_ROW} shelf-capsule relative flex w-[30px] shrink-0 flex-col items-center gap-[3px] rounded-card py-1 text-muted transition-[background,color,box-shadow,transform] duration-(--motion-short) ease-(--ease-standard) ${on ? "bg-surface text-foreground" : ""} ${hot === page.id ? hotLook : ""}`
                  : `${wide ? BTN_WIDE : BTN} ${on ? "bg-surface text-foreground shadow-e1" : ""} ${hot === page.id ? hotLook : ""} ${on && focused === page.id ? "ring-1 ring-accent/30" : ""}`
              }
            >
              {multi && wide ? (
                <>
                  <span className="flex w-[30px] shrink-0 flex-col items-center gap-[3px]">{paneIcons()}</span>
                  <span data-shelf-page-name="" className="min-w-0 flex-1 truncate pt-[5px] text-left text-ui">
                    {name}
                  </span>
                </>
              ) : multi ? (
                <>{paneIcons()}</>
              ) : wide ? (
                <>
                  <GlyphView privateKey={privateKey} glyph={glyph} size="md" ink={ink} />
                  <span data-shelf-page-name="" className="min-w-0 flex-1 truncate text-left text-ui">
                    {name}
                  </span>
                </>
              ) : (
                <GlyphView privateKey={privateKey} glyph={glyph} size="md" ink={ink} />
              )}
              {edge ? (
                <SelectionMark horizontal level={on ? "on" : "off"} className={`rounded-full ${edge === "top" ? "-bottom-[3px]" : "-top-[3px]"}`} on="w-4 bg-foreground" dim="w-2 bg-foreground" />
              ) : (
                <SelectionMark level={on ? "on" : "off"} className={`rounded-full ${markRight ? "-right-[3px]" : "-left-[3px]"}`} on="h-4 bg-foreground" dim="h-2 bg-foreground" />
              )}
              {attention > 0 && <CountBadge tone="danger" count={attention} max={9} className="absolute -top-1 -right-1" />}
              {busy && <span className="absolute right-1 bottom-1 size-1.5 animate-pulse rounded-full bg-ok" />}
              {/* Design 017: something arrived on this page while its Shelf stayed folded — a flash, then a dot until it is opened. */}
              {news[page.id] !== undefined && <span key={news[page.id]} aria-hidden className="side-flash pointer-events-none absolute inset-0 rounded-ctl" style={{ animationIterationCount: 2 }} />}
              {news[page.id] !== undefined && !attention && <span aria-hidden className="absolute top-1 right-1 size-[7px] rounded-full bg-accent ring-2 ring-background" />}
            </button>
            {/* 公共区: another host's page carries a short line in that host's colour inside the tile's left edge (owner
                2026-12-05 「太丑了，改成左侧一个小的线段」, replacing the lettered badge); the host is named in the tooltip and the
                label. Inside the tile, clear of the page-in-view bar just outside its edge. */}
            {otherHost && (
              <span aria-hidden data-shelf-page-host-mark={otherHost} className="pointer-events-none absolute top-1/2 left-[3px] h-[11px] w-[2px] -translate-y-1/2 rounded-full" style={{ background: otherLook?.color ?? "var(--muted)" }} />
            )}
            {/* Owner 2026-12-05: a quick close on hover — the page menu's 删除这一页 (deletePage: at once, 撤销 in the
                toast; its panes' onClose — a terminal ending — waits for the toast to go). The corner across from the
                pin; a sibling of the page button, so it never starts a drag or opens the page. Hidden while dragging. */}
            {!dragging && (
              <button
                data-shelf-page-close={page.id}
                data-side-nodrag
                data-tip={t("shelf.page.delete")}
                aria-label={`${name}: ${t("shelf.page.delete")}`}
                onClick={() => deletePage(page.id)}
                className={`absolute -top-1 -right-1 z-[1] flex size-4 items-center justify-center rounded-full bg-background text-subtle opacity-0 ring-1 ring-border transition-opacity duration-(--motion-short) group-hover/page:opacity-100 group-focus-within/page:opacity-100 hover:text-foreground focus-visible:opacity-100 ${PRESS_ICON} ${REVEAL_ON_FOCUS}`}
              >
                <X size={12} />
              </button>
            )}
          </div>
        );
  };
  return (
    <nav
      ref={navRef}
      data-shelf-rail={shelf.id}
      data-shelf-rail-at={shelf.options.railPlacement}
      data-shelf-rail-collapsed={collapsed ? "" : undefined}
      aria-label={t(collapsed ? "shelf.railCollapsed" : "shelf.rail")}
      // A double-click on the rail's own space (its 「header」): 最大化 (rule 2, lib/panelGrow) the whole Shelf / back;
      // in 独占 (§24.16) it puts that back.
      onDoubleClick={(e) => {
        if (isElement(e.target) && e.target.closest("button, input")) return;
        const m = useSide.getState().mode;
        if (m?.kind === "maximised" && !m.card && m.shelf === shelf.id) toggleShelfMode("maximised", shelf.id);
        else toggleShelfGrow(shelf.id);
      }}
      // Collapsed it fills the Shelf's card; expanded it is a full-height card of its own (Rail look A, shelfCard.css).
      data-shelf-rail-edge={edge ?? undefined}
      data-shelf-rail-labels={wide ? "" : undefined}
      style={wide && !collapsed ? { width: RAIL_WIDE } : undefined}
      className={edge ? `flex shrink-0 flex-row items-center gap-[3px] px-1 ${collapsed ? "min-h-0 min-w-0 flex-1" : "shelf-rail-card h-10 min-w-0"}` : wide ? `flex min-h-0 max-h-full shrink-0 flex-col items-start gap-[3px] px-[3px] py-1 ${collapsed ? "min-w-0 flex-1" : "shelf-rail-card"}` : `flex min-h-0 max-h-full shrink-0 flex-col items-center gap-[3px] py-1 ${collapsed ? "min-w-0 flex-1" : "shelf-rail-card w-10"}`}
    >
      {owner}
      <div ref={pageLane} data-shelf-rail-pages data-native-scrollbar
        className={edge ? "shelf-rail-pages flex min-w-0 flex-[0_1_auto] items-center gap-[3px] overflow-x-auto overflow-y-hidden px-1" : wide ? "shelf-rail-pages flex min-h-0 w-full flex-[0_1_auto] flex-col items-start gap-[3px] overflow-x-hidden overflow-y-auto py-1" : "shelf-rail-pages flex min-h-0 w-full flex-[0_1_auto] flex-col items-center gap-[3px] overflow-x-hidden overflow-y-auto py-1"}>
      {own.map(tile)}
      {addAndZone()}
      {pub.map(tile)}
      {pub.length > 0 && !dragging && all < MAX_SHELF_PAGES && addTile(true)}
      </div>
      {/* 正在播放 and other `shelfRail` tray entries while the tray is off (owner 2026-12-16; lib/railEntries). */}
      <RailTrayEntries rank={peer ? 1 : 0} row={!!edge} />
      <button data-shelf-menu={shelf.id} data-tip={t("shelf.menu")} aria-label={t("shelf.menu")} onClick={(e) => openMenuFrom(e.currentTarget, shelfMenu(shelf.id))} className={`${BTN} ${edge ? "ml-auto" : "mt-auto"}`}>
        <Icon name="more" size="md" />
      </button>
      {/* How pages and panes move (design 040 §2.1: not in the tips). */}
      <InfoMark text={[shelfAvatarHowTo(collapsed), t("shelf.page.capsuleTip"), t("shelf.zone.info")].join("\n")} className={`hover-info ${edge ? "px-0.5" : "py-0.5"}`} />
      {popPage && popIndex > 0 && popAnchor?.dataset.shelfPage === popPage.id && <PagePopover key={popPage.id} page={popPage} index={popIndex} anchor={popAnchor} toward={toward} auto={autoGlyph(ctx ? pageAsShown(layout, popPage, ctx) : popPage, kindIcon, (id) => tabInfo[id])} panes={popPanes} pane={popover.cardId} />}
    </nav>
  );
}

/**
 * An empty Shelf's rail (Shelf Rail 常驻, owner 2026-10-21; §24.12.3): the conversation's avatar and a ＋ that
 * opens the launchers (the pick opens in this conversation's Shelf) — no pages, no collapse button, no ⋯. Drawn
 * where the conversation's Shelf would be (components/side/SideArea). `focus`: another workspace's — a press
 * brings it over first.
 */
export function EmptyShelfRail({ hostId, sessionId, at, order, focus = null, paneId = null }: { hostId: string; sessionId: string; at: ShelfSide; order?: number; focus?: (() => void) | null; paneId?: string | null }) {
  const { t } = useI18n();
  const tip = t("convHeader.shelfLaunch");
  const edge = useRailEdge();
  // Portrait (lib/portrait): a 40 px bar across the stack's end; at the stack's top (swapped) it leaves no tray room under it.
  if (edge)
    return (
      <div data-side-root data-shelf-box={at} data-shelf-rail-empty={at} data-ws-shelf={paneId ?? undefined} className="relative flex shrink-0" style={{ height: STACK_RAIL_H, order, marginBottom: edge === "bottom" ? 0 : undefined }}>
        <nav aria-label={t("shelf.emptyRail")} data-shelf-card="" data-shelf-collapsed="" data-shelf-rail-edge={edge} className="shelf-card flex min-w-0 flex-1 flex-row items-center gap-[3px] shelf-rail-card rounded-xl border border-card-border px-1">
          <RailOwner hostId={hostId} sessionId={sessionId} onClick={focus ?? undefined} />
          <button
            data-shelf-rail-launch=""
            data-tip={tip}
            aria-label={tip}
            aria-haspopup="menu"
            onClick={(e) => openMenuFrom(e.currentTarget, [...shelfLauncherMenu(focus), ...panelGuideTail({ panel: "shelf", paneId, hostId, sessionId })])}
            className={`ml-[3px] flex size-[30px] shrink-0 items-center justify-center rounded-ctl border-[1.5px] border-dashed border-subtle/45 text-subtle hover:bg-hover hover:text-foreground ${PRESS_ICON}`}
          >
            <Plus size={14} />
          </button>
          <RailTrayEntries rank={focus ? 1 : 0} row />
        </nav>
      </div>
    );
  return (
    <div data-side-root data-shelf-box={at} data-shelf-rail-empty={at} data-ws-shelf={paneId ?? undefined} className={`relative flex shrink-0 ${at === "left" ? "pr-2" : "justify-end pl-2"}`} style={{ width: NARROW_RAIL_BOX, order }}>
      <nav aria-label={t("shelf.emptyRail")} data-shelf-card="" data-shelf-collapsed="" className="shelf-card flex w-10 shrink-0 flex-col items-center gap-[3px] shelf-rail-card rounded-xl border border-card-border py-1">
        <RailOwner hostId={hostId} sessionId={sessionId} onClick={focus ?? undefined} />
        <button
          data-shelf-rail-launch=""
          data-tip={tip}
          aria-label={tip}
          aria-haspopup="menu"
          onClick={(e) => openMenuFrom(e.currentTarget, [...shelfLauncherMenu(focus), ...panelGuideTail({ panel: "shelf", paneId, hostId, sessionId })])}
          className={`mt-[3px] flex size-[30px] shrink-0 items-center justify-center rounded-ctl border-[1.5px] border-dashed border-subtle/45 text-subtle hover:bg-hover hover:text-foreground ${PRESS_ICON}`}
        >
          <Plus size={14} />
        </button>
        <RailTrayEntries rank={focus ? 1 : 0} />
      </nav>
    </div>
  );
}
