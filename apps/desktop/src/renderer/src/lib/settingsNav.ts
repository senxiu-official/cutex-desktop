// Settings navigation model and pure page helpers (docs/research/settings-design-review-20261009.md §2):
// groups ordered by "what you are changing" — this machine first, then the connection, then the
// connected host (agents, codex tools, data), the app's own system pages last. The pages themselves are `settings.page` items contributed by modules
// (docs/desktop-modules.md §9 step 1). Kept free of React / store imports so it is unit-testable.

import { cutexBuildChannelTag, cutexBuildLabel, type CutexBuild } from "@cutex-desktop/cutex-client";
import type { SettingsTab } from "../store"; // type only (erased)
import type { MessageKey } from "../i18n"; // type only (erased)
import { FEATURE_PROFILES_OLD_PAGE, FEATURE_PROFILES_OLD_SUB, FEATURE_PROFILES_SECTION, FEATURE_PROFILES_SUB } from "./featureProfilesNav";
import { INPUT_REFINEMENT_OLD_PAGE, INPUT_REFINEMENT_PAGE, INPUT_REFINEMENT_SECTION, INPUT_REFINEMENT_TEMPLATE_SUB } from "./inputRefinementNav";

/** Where a setting lives; host/codex resolve to its actual target host. */
export type SettingsSource = "local" | "host" | "codex" | "person";

/**
 * Whether agents feel a declared setting (summarized mechanically at page/card/row):
 * none = only the UI; next = agents started (or restarted) afterwards; now = running agents at once;
 * newAgents = future creation requests only; access = immediate admission changes for subsequent requests (devices, users, peers);
 * chatsNow = quick chats at once, from their next message (自动标题; agents are not affected, so no agent glyph).
 */
export type SettingsAgents = "none" | "next" | "now" | "newAgents" | "access" | "chatsNow" | "offNowOnNext" | "hostNowRuntimeNext" | "hostRestart" | "hostRestartRuntimeNext";

export type SettingsGroupId = "app" | "connection" | "agents" | "tools" | "data" | "system";

/** Group order of the settings nav (the shell owns it). */
export const SETTINGS_GROUP_ORDER: readonly SettingsGroupId[] = ["app", "connection", "agents", "tools", "data", "system"];

/**
 * 面板 (design 006 v1, owner 2026-10-22: 「合面板」): the pages of the panels on screen. Since 2026-12-26 they are one nav
 * row, 窗口布局, with a tab each (NAV_TAB_SETS).
 */
export const PANEL_PAGES: readonly string[] = ["sidebar", "conversation", "sides", "tray", "desktop"];

/**
 * The nav's groups: 快捷导航 and 你 on top, then 应用,
 * {{智能体}}, 工具, 主机与数据, 更新与帮助. A display grouping: the modules still declare one of the six
 * SettingsGroupId values (module contract unchanged) and the shell maps it (NAV_GROUP_OF_DECLARED), with a few
 * first-party pages placed by id (NAV_PAGE_GROUPS).
 */
export type SettingsNavGroupId = "you" | "app" | "agents" | "tools" | "hostData" | "updates";

/** The nav's groups in order. */
export const SETTINGS_NAV_GROUP_ORDER: readonly SettingsNavGroupId[] = ["you", "app", "agents", "tools", "hostData", "updates"];

/** Groups shown without a heading (你: 快捷导航 and 你, each saying what it is). */
export const SETTINGS_NAV_UNTITLED: readonly SettingsNavGroupId[] = ["you"];

/** Where a module's declared group shows (a third-party page lands in one of these too). */
export const NAV_GROUP_OF_DECLARED: Readonly<Record<SettingsGroupId, SettingsNavGroupId>> = { app: "app", connection: "hostData", agents: "agents", tools: "tools", data: "hostData", system: "updates" };

/**
 * First-party pages shown in another group than their declared one maps to: 快捷导航 and 你 on top; 键盘与手势, 模块 with 应用; MCP and the other tools under 工具; 关于 / 新功能 / 帮助 at the bottom.
 * Page ids, routes and the modules' `group` are unchanged.
 */
export const NAV_PAGE_GROUPS: Readonly<Record<string, SettingsNavGroupId>> = {
  quicknav: "you", me: "you", shortcuts: "app", modules: "app",
  mcp: "tools", "registered-mcp": "tools", skills: "tools", plugins: "tools", hooks: "tools",
  about: "updates", "whats-new": "updates", help: "updates",
};

/** First-party pages in nav order (inside their group); other pages follow, in slot order. */
export const NAV_PAGE_ORDER: readonly string[] = [
  "quicknav", "me",
  "general", "appearance", "conversation", "sidebar", "sides", "tray", "desktop", "notifications", "shortcuts", "modules",
  "profiles", "runtime", "defaults", "instructions", "owner-variables", "collab",
  "mcp", "registered-mcp", "skills", "plugins", "hooks", "browser",
  "hosts", "proxy", "usage", "archive", "storage",
  "updates", "backend", "help", "whats-new", "about",
];

/**
 * Nav rows that hold several pages as tabs. Each tab is the page it was: its id,
 * route, anchors and search results are unchanged; the row opens its first available page, and a page of the set
 * shows the set's tabs under the header. A set with one page left (精简, a module off, a host without the
 * capability) is that page's own row, without tabs. `icon`: a page of the set whose icon the row takes.
 */
export interface NavTabSet { id: string; titleKey: MessageKey; pages: readonly string[]; icon?: string; prominent?: boolean; /** Override a tab label when a page title is shared with its row. */ tabKeys?: Readonly<Record<string, MessageKey>> }
export const NAV_TAB_SETS: readonly NavTabSet[] = [
  { id: "layout", titleKey: "settings.navSet.layout", pages: ["sidebar", "sides", "tray", "desktop"], icon: "sides", prominent: true },
  { id: "mcp", titleKey: "settings.navSet.mcp", pages: ["mcp", "registered-mcp"], prominent: true,
    tabKeys: { mcp: "settings.mcp.hostTab", "registered-mcp": "settings.mcp.externalTab" } },
  { id: "updates", titleKey: "settings.navSet.updates", pages: ["updates", "backend"] },
];

/** The tab set a page belongs to (directly, or through its nav parent), if any. */
export function navTabSetOf(pages: readonly { item: { page: string; navParent?: string } }[], tab: string): NavTabSet | undefined {
  const parent = pages.find((e) => e.item.page === tab)?.item.navParent;
  return NAV_TAB_SETS.find((s) => s.pages.includes(tab)) ?? (parent ? NAV_TAB_SETS.find((s) => s.pages.includes(parent)) : undefined);
}

/** The nav group a page shows in (a page placed by id, else its declared group's). */
export function navGroupOf(item: { page: string; group: SettingsGroupId }): SettingsNavGroupId {
  return NAV_PAGE_GROUPS[item.page] ?? NAV_GROUP_OF_DECLARED[item.group];
}

const navRank = (page: string) => {
  const i = NAV_PAGE_ORDER.indexOf(page);
  return i < 0 ? NAV_PAGE_ORDER.length : i;
};

/**
 * The settings pages by nav group, in nav order (first-party by NAV_PAGE_ORDER, other pages after them in slot
 * order); empty groups left out. `details`: also the pages without a nav row (settings search finds those).
 */
export function settingsNavGroups<T extends { item: { page: string; group: SettingsGroupId; navParent?: string } }>(pages: readonly T[], details = false): { group: SettingsNavGroupId; entries: T[] }[] {
  return SETTINGS_NAV_GROUP_ORDER.map((group) => {
    const entries = pages.filter((e) => navGroupOf(e.item) === group && (details || !e.item.navParent));
    entries.sort((a, b) => navRank(a.item.page) - navRank(b.item.page));
    return { group, entries };
  }).filter((g) => g.entries.length > 0);
}

/** One nav row: a page, or a tab set with two or more of its pages present (in tab order). */
export type SettingsNavRow<T> = { kind: "page"; entry: T } | { kind: "set"; set: NavTabSet; entries: T[] };

/** A group's entries (settingsNavGroups) as nav rows: a set's pages become one row where its first page was. */
export function settingsNavRows<T extends { item: { page: string } }>(entries: readonly T[]): SettingsNavRow<T>[] {
  const rows: SettingsNavRow<T>[] = [];
  const done = new Set<string>();
  for (const entry of entries) {
    const set = NAV_TAB_SETS.find((s) => s.pages.includes(entry.item.page));
    if (!set) { rows.push({ kind: "page", entry }); continue; }
    if (done.has(set.id)) continue;
    done.add(set.id);
    const members = set.pages.map((p) => entries.find((e) => e.item.page === p)).filter((e): e is T => !!e);
    rows.push(members.length > 1 ? { kind: "set", set, entries: members } : { kind: "page", entry: members[0] ?? entry });
  }
  return rows;
}

/**
 * Old page ids (design 006 v1): 输入区 is a part of the 会话 page now. `openSettings("composer")`, saved params
 * and search results land there (its cards keep their anchors).
 */
/** Settings → 自定义桌面 (onboarding v3, 2026-11-26) became part of the guide (module start); 外观 holds its settings. */
export const CUSTOMIZE_OLD_PAGE = "customize-desktop";
/**
 * 状态显示 (owner 2026-11-28): the status row is part of the conversation, so which items it shows is on 会话 → 输入
 * (「输入框上方」, anchor `aboveInput`); the capsule's settings are the status-capsule module's own page.
 */
export const STATUS_OLD_PAGE = "status";
export const STATUS_ROW_ANCHOR = "aboveInput";
/** 会话 → 布局 → 并排工作区 (owner 2026-11-28: 允许 3 个工作区 moved here from 托盘). */
export const WORKSPACES_ANCHOR = "workspaces";
export const PAGE_ALIASES: Readonly<Record<string, SettingsTab>> = { "runtime-config": "mcp", features: "modules", composer: "conversation", [FEATURE_PROFILES_OLD_PAGE]: "profiles", [INPUT_REFINEMENT_OLD_PAGE]: "conversation", [CUSTOMIZE_OLD_PAGE]: "appearance", [STATUS_OLD_PAGE]: "conversation" };


/**
 * Pages that became a card of another page (owner 2026-11-26: 功能 Profile is a card of 智能体 → Profile now;
 * 输入优化 a card of 会话). `openSettings(old)` lands on the page with that card in view; an old sub-page key maps to
 * the new page's own, or to a sub-page of another page (`{ tab, sub }`: 输入优化's template editor sits on its
 * detail page under 会话).
 */
export const MOVED_PAGES: Readonly<Record<string, { tab: SettingsTab; anchor: string; subs: Readonly<Record<string, string | { tab: SettingsTab; sub: string }>> }>> = {
  "runtime-config": { tab: "mcp", anchor: "sync", subs: {} },
  features: { tab: "modules", anchor: "module-list", subs: {} },
  [FEATURE_PROFILES_OLD_PAGE]: { tab: "profiles", anchor: FEATURE_PROFILES_SECTION, subs: { [FEATURE_PROFILES_OLD_SUB]: FEATURE_PROFILES_SUB } },
  [INPUT_REFINEMENT_OLD_PAGE]: { tab: "conversation", anchor: INPUT_REFINEMENT_SECTION, subs: { [INPUT_REFINEMENT_TEMPLATE_SUB]: { tab: INPUT_REFINEMENT_PAGE, sub: INPUT_REFINEMENT_TEMPLATE_SUB } } },
  [STATUS_OLD_PAGE]: { tab: "conversation", anchor: STATUS_ROW_ANCHOR, subs: {} },
};

/**
 * 跨主机 (owner 2026-12-16, multi-host study v2 + Astra review): the cross-host records moved from the host page's sub-page
 * 跨机协作 (`access` › `peers`) to 协作 (page `collab`): the 我的主机 / 其他主机 lists on the page, the rest on its sub-page
 * `peers`. These anchors (cards and parts of that sub-page, before and after the move) land on the sub-page.
 */
export const CROSS_HOST_SUB_ANCHORS: readonly string[] = ["peers.access", "peers-settings", "peers-pair", "peers-list", "users.peers", "users-peers"];
/** The page's 跨主机 part (its two lists). */
export const CROSS_HOST_ANCHORS: readonly string[] = ["peers.crossHost", "peers-mine", "peers-others"];

/** An old link to the cross-host records (`peers`, `access` › `peers`, their anchors): where it lands now, else null. */
function crossHostRoute<F extends { anchor?: string; sub?: string }>(tab: SettingsTab, focus: F | undefined): { tab: SettingsTab; focus: F | undefined } | null {
  if (tab !== "access" && tab !== "peers") return null;
  const anchor = focus?.anchor;
  if (anchor && CROSS_HOST_ANCHORS.includes(anchor)) return { tab: "collab", focus: { ...focus, sub: undefined } as F };
  if (focus?.sub === "peers" || (anchor && CROSS_HOST_SUB_ANCHORS.includes(anchor))) return { tab: "collab", focus: { ...focus, sub: "peers" } as F };
  // `openSettings("peers")` with nothing more: the page's 跨主机 part.
  if (tab === "peers") return { tab: "collab", focus: { ...focus, anchor: "peers.crossHost" } as F };
  return null;
}

/** Old search and deep links into Shelf keep their original section anchors. */
const MOVED_SHELF_SECTIONS: Readonly<Record<string, SettingsTab>> = {
  "artifacts.settings": "notifications", "artifacts.pageData": "storage",
  "remote-copies.settings": "storage", "workspace.viewerSettings": "conversation",
};

/** `openSettings(tab, focus)` for a page that moved: the new page, the card as the anchor (or the new sub-page). */
export function movedSettingsRoute<F extends { anchor?: string; sub?: string }>(tab: SettingsTab, focus: F | undefined): { tab: SettingsTab; focus: F | undefined } {
  if (tab === "sides" && focus?.anchor && Object.hasOwn(MOVED_SHELF_SECTIONS, focus.anchor))
    return { tab: MOVED_SHELF_SECTIONS[focus.anchor]!, focus };
  const crossHost = crossHostRoute(tab, focus);
  if (crossHost) return crossHost;
  const moved = MOVED_PAGES[tab];
  if (!moved) return { tab, focus };
  const target = focus?.sub ? moved.subs[focus.sub] ?? focus.sub : undefined;
  if (typeof target === "object") return { tab: target.tab, focus: { ...focus, sub: target.sub, anchor: focus?.anchor } as F };
  const sub = target;
  return { tab: moved.tab, focus: { ...focus, sub, anchor: focus?.anchor ?? (sub ? undefined : moved.anchor) } as F };
}

/** The page the nav marks while `tab` shows (a detail page marks its parent). */
export function settingsNavPage(pages: readonly { item: { page: string; navParent?: string } }[], tab: string): string {
  return pages.find((e) => e.item.page === tab)?.item.navParent ?? tab;
}

/** The sub-page a card lives on (`SettingsPageItem.subPages`), if it moved to one. */
export function subPageOfAnchor(item: { subPages?: Readonly<Record<string, { anchors?: readonly string[] }>> } | undefined, anchor: string | null | undefined): string | undefined {
  if (!item?.subPages || !anchor) return undefined;
  return Object.entries(item.subPages).find(([, s]) => s.anchors?.includes(anchor))?.[0];
}

/**
 * Pages folded into a host's page (owner 2026-11-07, one 主机 entry): 接入 and 用户 are its cards and
 * sub-pages now (互联 moved on to 协作, 2026-12-16). Old links (`openSettings("peers", { anchor })`, saved params) land there; anchors unchanged.
 */
const FOLDED_INTO_ACCESS: ReadonlySet<string> = new Set(["remote", "users"]);

/** The settings page of the `shell.settings` main page params (default 通用). */
export function settingsTab(params: Readonly<Record<string, string | undefined>>): SettingsTab {
  const tab = (params.tab as SettingsTab | undefined) ?? "general";
  // 互联 (`peers`) went to the host page in 2026-11 and to 协作 on 2026-12-16 (crossHostRoute); a saved `access` › `peers` too.
  if (tab === "peers" || (tab === "access" && params.sub === "peers")) return "collab";
  return FOLDED_INTO_ACCESS.has(tab) ? "access" : (PAGE_ALIASES[tab] ?? tab);
}

/** "c20812e · 2026-10-07 12:20" for the running desktop build, or null (dev run / unknown). */
export function buildLabel(current: { commit: string; committedAt: string | null; version?: string } | null | undefined): string | null {
  if (!current?.commit) return null;
  const date = current.committedAt ? current.committedAt.slice(0, 16).replace("T", " ") : null;
  const build = date ? `${current.commit.slice(0, 7)} · ${date}` : current.commit.slice(0, 7);
  // Release packages (binary installs): the version first.
  return current.version ? `${current.version} · ${build}` : build;
}

/**
 * The cutex build text (About / 运行时 / connection line), in the same `commit · date` style as the
 * desktop row: `r224 · 5f30a7c`, `5f30a7c`, plus ` · release` on the release channel; `text.dev` for a
 * build without release and commit; `text.legacy` for a cutex before r224 (no `cutexBuild`).
 */
export function cutexBuildText(build: CutexBuild | null | undefined, text: { dev: string; legacy: string }): string {
  if (!build) return text.legacy;
  const label = cutexBuildLabel(build) ?? text.dev;
  const channel = cutexBuildChannelTag(build);
  return channel ? `${label} · ${channel}` : label;
}

/**
 * DOM id of a searchable settings card (settings search; `SettingsSearchSection.anchor`, or a
 * `settings.section` item id). `openSettings(page, { anchor })` uses the same ids.
 */
export function settingsAnchorId(anchor: string): string {
  return `settings-${anchor}`;
}
