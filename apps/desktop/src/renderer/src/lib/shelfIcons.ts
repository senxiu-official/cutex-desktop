// A Shelf page's icon (the Rail, the workspace rail, quick switch). Shell code: names no feature.
// Owner 2026-12-16 (「图标、改色做了么」): the page icon picker offers the shared grouped icon set the project / folder
// pickers use (lib/folderIcons, with its search), and a colour for the Rail icon (lib/colorRange via ColorChoices).
// A page stores the icon's id (`SidePage.icon`): one of the shared set, or one of PAGE_ONLY_ICONS — the 24-icon set of
// earlier builds whose glyph the shared set does not hold (and the fixed pages' own marks), kept so an earlier choice
// still draws the same. Earlier ids the shared set holds under another id are renamed on load (lib/sideLayout LEGACY_PAGE_ICON_RENAME).
// 自动 (no icon chosen): what the page shows — its first pane's tab favicon, else an icon its title or file type names
// (autoIconId, from data already on screen; no request), else the pane's kind icon, else the empty page's.
import { File, LayoutGrid, Square, SquareCheck, SquareChevronRight, SquareDashed } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import type { Icon, SideTabInfo } from "../modules/slots";
import type { CSSProperties } from "react";
import { cleanPageColor, LEGACY_PAGE_ICON_RENAME, type SidePage } from "./sideLayout";
import { folderInks } from "./folderInk";
import { autoIconId } from "./pageAutoIcon";
import { FOLDER_ICON_BY_ID, searchFolderIcons, type FolderIconGroup } from "./folderIcons";

/**
 * Page icons outside the shared set: the earlier picker's glyphs it has no match for (file, prompt, check, grid,
 * square) and the fixed pages' own marks (WhatsApp's chat app, ChatGPT's blossom — never offered in the picker).
 */
export const PAGE_ONLY_ICONS: Readonly<Record<string, Icon>> = {
  file: File,
  prompt: SquareChevronRight,
  check: SquareCheck,
  grid: LayoutGrid,
  square: Square,
  /** A chat app's own page (WhatsApp, owner 2026-12-04). */
  chat: ICONS.chatApp,
  /** ChatGPT's own page (owner 2026-12-05): the OpenAI blossom as line art. */
  chatgpt: ICONS.chatgpt,
};
/** The fixed pages' marks: drawn, never offered in the picker. */
export const BRAND_PAGE_ICONS: readonly string[] = ["chat", "chatgpt"];
const BRAND_GLYPHS: ReadonlySet<Icon> = new Set(BRAND_PAGE_ICONS.map((id) => PAGE_ONLY_ICONS[id]!));

/** The glyph of a page icon id; null for one this build does not know (the page then draws 自动). */
export function pageIconById(id: string | null | undefined): Icon | null {
  if (!id) return null;
  const key = LEGACY_PAGE_ICON_RENAME[id] ?? id;
  return PAGE_ONLY_ICONS[key] ?? FOLDER_ICON_BY_ID.get(key) ?? null;
}

/**
 * The picker's groups (the project / folder pickers' set, lib/folderIcons, filtered by `query`). Before them, unnamed
 * (`current`): with no query, the page's own icon when the shared set does not hold it (an earlier pick such as
 * `prompt`, a fixed page's mark), so the choice in use is always shown selected.
 */
export function pageIconGroups(current: string | null | undefined, query: string, groupName: (id: string) => string): FolderIconGroup[] {
  const groups = searchFolderIcons(query, groupName);
  const key = current ? (LEGACY_PAGE_ICON_RENAME[current] ?? current) : null;
  const own = key && !query.trim() && !FOLDER_ICON_BY_ID.has(key) ? PAGE_ONLY_ICONS[key] : undefined;
  return own ? [{ id: "current", icons: [{ id: key!, Icon: own as FolderIconGroup["icons"][number]["Icon"] }] }, ...groups] : groups;
}

/**
 * An empty page (no pane yet): a dashed square — never the Shelf's own icons (its avatar / the header's Shelf toggle:
 * panel icons) nor a feature's (服务: the server).
 */
export const EMPTY_PAGE_ICON: Icon = SquareDashed;

/**
 * A page's Rail glyph: a line icon, or a tab's favicon (a `data:` image). With a page colour both are drawn in it: the
 * favicon as a mask (lib/faviconMask), or `fallback` (the line icon 自动 would draw without it) when its background is
 * opaque. Without a colour the favicon is drawn as it is.
 */
export type PageGlyph = { kind: "icon"; Icon: Icon } | { kind: "image"; src: string; fallback: Icon };

/** A `data:image/…` favicon only (SideTabInfo.favicon's rule: nothing that would fetch). */
const safeFavicon = (src: string | undefined) => (src && /^data:image\//i.test(src) ? src : null);

/** The icon picked for a page: its own, else its first pane's (a capsule's panes carry theirs, SideCard.icon). */
const pickedIcon = (page: Pick<SidePage, "icon" | "cards">) => pageIconById(page.icon) ?? pageIconById(page.cards[0]?.icon);

/**
 * A page's icon: its own (or its first pane's), else its first pane's kind icon (`kindIcon`: 服务 = the server, 浏览器 = the globe…), else
 * the empty page's. A pinned page (固定, `shared`) keeps it — the Rail and the Shelf's top-left add a pin corner
 * (owner 2026-10-25).
 */
export function pageIcon(page: Pick<SidePage, "icon" | "cards" | "emptyKind">, kindIcon: (kind: string) => Icon | null): Icon {
  const own = pickedIcon(page);
  if (own) return own;
  const first = page.cards[0];
  return (first ? kindIcon(first.kind) : page.emptyKind ? kindIcon(page.emptyKind) : null) ?? EMPTY_PAGE_ICON;
}

/**
 * The Rail's glyph of a page (owner 2026-12-16): its own icon; else (自动) its first pane's shown tab — the favicon,
 * else an icon its title names (autoIconId) — else pageIcon's kind / empty icon. `tabInfo`: what the panes report
 * (lib/sideLayoutStore); nothing is fetched.
 * A page whose first pane is a fixed page's kind with its own mark (ChatGPT, WhatsApp: the kind's icon is one of
 * BRAND_PAGE_ICONS) draws that mark in 自动 too — never a word from the tab's title nor the site's favicon (owner
 * 2026-12-18: 「为啥给 ChatGPT 搞了个齿轮」, a ChatGPT page without its own icon whose conversation title named 设置).
 */
export function pageGlyph(page: Pick<SidePage, "icon" | "cards" | "emptyKind">, kindIcon: (kind: string) => Icon | null, tabInfo: (id: string) => SideTabInfo | undefined): PageGlyph {
  if (pickedIcon(page)) return { kind: "icon", Icon: pageIcon(page, kindIcon) };
  const first = page.cards[0];
  const kind = first ? kindIcon(first.kind) : null;
  if (kind && BRAND_GLYPHS.has(kind)) return { kind: "icon", Icon: kind };
  const tab = first ? (first.active ?? first.tabs[0] ?? null) : null;
  const info = tab ? tabInfo(tab) : undefined;
  const favicon = safeFavicon(info?.favicon);
  const named = pageIconById(autoIconId(info?.title));
  const line = named ?? pageIcon(page, kindIcon);
  if (favicon) return { kind: "image", src: favicon, fallback: line };
  return { kind: "icon", Icon: line };
}


/** What 自动 draws for a page, or a pane (`{ cards: [card] }`): pageGlyph with no icon picked for it. */
export function autoGlyph(page: Pick<SidePage, "cards" | "emptyKind">, kindIcon: (kind: string) => Icon | null, tabInfo: (id: string) => SideTabInfo | undefined): PageGlyph {
  const [first, ...rest] = page.cards;
  const plain = first?.icon ? (({ icon: _icon, ...card }) => card)(first) : first;
  return pageGlyph({ cards: plain ? [plain, ...rest] : [], ...(page.emptyKind ? { emptyKind: page.emptyKind } : {}) }, kindIcon, tabInfo);
}
/**
 * A page colour on the Rail (owner 2026-12-16): the icon only — the tile's selected / hover background, its mark and
 * its badges stay the theme's. The colour is drawn as the sidebar folders' ink (styles.css `.folder-ink`, lib/folderInk):
 * moved toward black in light themes / white in dark ones until it reads ≥ 4.5:1 on every Rail background, so a white
 * or a pale yellow pick still shows. Null: not tinted.
 */
export function pageInkStyle(color: string | null | undefined): CSSProperties | null {
  const hex = cleanPageColor(color);
  if (!hex) return null;
  const ink = folderInks(hex);
  return { "--folder-color": hex, "--folder-ink-light": ink.light, "--folder-ink-dark": ink.dark } as CSSProperties;
}
