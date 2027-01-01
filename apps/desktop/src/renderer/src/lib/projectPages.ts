// The project page's pages (project page v2, owner 2026-12-03 — B1): 概览 · 成员 · 委托 · 成果 · 服务 · 记忆 · 设置, then
// any other module's `project.tab` item, then any `project.page` item (v1.35, public). A built-in tab may sit before a
// fixed page (setProjectTabBefore: 概览 · 成员 · 议程 · 委托 …, owner 2026-12-12). Pure data and helpers, shared by the page (modules/projects: its title bar
// and pages/registry, which adds the components) and the project menus (lib/projectMenus). Older links — the tabs and
// 视图 / 管理 / 协作 segments of 2026-12-02, and module tabs that are now a part of a page — land through `landing`.
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { isOwnerFeatures } from "../../../shared/users";
import type { LucideIcon } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import type { ProjectTabSlot } from "./projectTabs";
import type { AppSlotEntry, Icon } from "../modules/slots";

/** A module's `project.page` item (v1.35): a page of its own after the others. */
export type ProjectPageEntry = AppSlotEntry<"project.page">;

/** The fixed pages, in tab order. The `tab` page param names one of these (or an extra module tab). */
export const PROJECT_PAGE_IDS = ["overview", "members", "delegations", "communications", "artifacts", "services", "memory", "settings"] as const;
export type ProjectPageId = (typeof PROJECT_PAGE_IDS)[number];

export interface ProjectPageMeta {
  id: ProjectPageId;
  titleKey: MessageKey;
  icon: LucideIcon;
  /** A module's `project.tab` body is the page (成果, 服务): offered only where that tab is. */
  moduleTab?: string;
}

export const PROJECT_PAGE_META: readonly ProjectPageMeta[] = [
  { id: "overview", titleKey: "projects.page.overview", icon: ICONS.overview },
  { id: "members", titleKey: "projects.page.members", icon: ICONS.members },
  { id: "delegations", titleKey: "projects.page.delegations", icon: ICONS.delegations },
  { id: "communications", titleKey: "projects.page.communications", icon: ICONS.message },
  { id: "artifacts", titleKey: "projects.page.artifacts", icon: ICONS.artifacts, moduleTab: "artifacts" },
  { id: "services", titleKey: "projects.page.services", icon: ICONS.services, moduleTab: "services" },
  { id: "memory", titleKey: "projects.page.memory", icon: ICONS.memories },
  { id: "settings", titleKey: "projects.page.settings", icon: ICONS.settings },
];

/** Where an older `tab` or a module tab that is part of a page lands: page + part (`focus`). */
const LANDS: Readonly<Record<string, { page: ProjectPageId; focus?: string }>> = {
  "project-view": { page: "overview" },
  agents: { page: "members" },
  tasks: { page: "delegations" },
  // 委托树 is the 委托 page's nested list (owner 2026-12-03); its members / review parts moved to 成员 and 设置.
  "delegation-tree": { page: "delegations" },
  "delegation-members": { page: "members" },
  "delegation-review": { page: "settings", focus: "delegation-review" },
  // 项目议程's switch (module agenda, §34): a part of 设置.
  "agenda-settings": { page: "settings", focus: "agenda-settings" },
  "assistant-requests": { page: "delegations", focus: "requests" },
  // 成员请示 (module member-requests): a part of 委托; its switch a part of 设置.
  "member-requests": { page: "delegations", focus: "member-requests" },
  "member-requests-settings": { page: "settings", focus: "member-requests-settings" },
  // 项目可用 Profile (module profile-scope): a part of 设置.
  "profile-scope-settings": { page: "settings", focus: "profile-scope-settings" },
  // 主人变量 (module owner-variables): the project's switch and values, a part of 设置.
  "owner-variables-settings": { page: "settings", focus: "owner-variables-settings" },
  // 构筑 (module work-modes): a line in 设置 pointing to 项目 › 构筑.
  "work-modes-settings": { page: "settings", focus: "work-modes-settings" },
  collab: { page: "settings", focus: "collab" },
  users: { page: "settings", focus: "users" },
  "approval-rules": { page: "settings", focus: "approval-rules" },
};

/** Module tabs shown inside a fixed page rather than as a tab of their own. */
export const FOLDED_TABS: ReadonlySet<string> = new Set([...Object.keys(LANDS), ...PROJECT_PAGE_META.flatMap((p) => (p.moduleTab ? [p.moduleTab] : []))]);

export const isProjectPageId = (v: string): v is ProjectPageId => (PROJECT_PAGE_IDS as readonly string[]).includes(v);

/** The page (and part) a link's `tab` + `focus` params open; no tab: 概览. An unknown tab stays (an extra module tab). */
export function landing(tab: string | null | undefined, focus?: string | null): { page: string; focus: string | null } {
  if (!tab) return { page: "overview", focus: focus ?? null };
  const old = LANDS[tab];
  if (old) return { page: old.page, focus: focus ?? old.focus ?? null };
  return { page: tab, focus: focus ?? null };
}

// App-internal (built-in modules only, not the public contract; as lib/projectAddonsView setOverviewCardLead): a
// built-in module's tab placed before a fixed page instead of after them all — 议程 before 委托 (owner 2026-12-12).
// Registered once, at module load. Any other module tab (and every `project.page` item) still follows the fixed pages.
const tabBefore = new Map<string, readonly ProjectPageId[]>();
/**
 * Places built-in module tab `tab` before the fixed page `before` in the project page's title bar and menus; a list: before
 * the first of them the host offers (项目通信 is not on every host).
 */
export function setProjectTabBefore(tab: string, before: ProjectPageId | readonly ProjectPageId[]): void {
  tabBefore.set(tab, typeof before === "string" ? [before] : before);
}

/** One tab of the title bar: a fixed page, another module's `project.tab` item, or a `project.page` item. */
export type ProjectPageTab = { kind: "page"; meta: ProjectPageMeta } | { kind: "module"; slot: ProjectTabSlot } | { kind: "addon"; entry: ProjectPageEntry };

/**
 * The tabs a host offers: the fixed pages (成果 / 服务 only where their module tab is), the other module tabs, then the
 * `project.page` items (already filtered for the host) by order. A built-in tab placed with setProjectTabBefore goes right
 * before its fixed page (several there keep their order); when that page is not offered, with the other module tabs. A page reusing a fixed page, an old-link name or any
 * tab name, or an earlier item's page, is dropped.
 */
export function projectPageTabs(moduleTabs: readonly ProjectTabSlot[], pages: readonly ProjectPageEntry[] = [], communications = false): ProjectPageTab[] {
  const offered = new Set(moduleTabs.map((x) => x.tab));
  const taken = new Set<string>([...PROJECT_PAGE_IDS, ...FOLDED_TABS, ...offered]);
  const addons = [...pages]
    .sort((a, b) => a.item.order - b.item.order || a.item.id.localeCompare(b.item.id))
    .filter((e) => (!e.item.page || taken.has(e.item.page) ? false : (taken.add(e.item.page), true)));
  const fixed = PROJECT_PAGE_META.filter((p) => p.id === "communications" ? communications : !p.moduleTab || offered.has(p.moduleTab));
  const shownIds = new Set<string>(fixed.map((p) => p.id));
  const modules = moduleTabs.filter((x) => x.entry && !FOLDED_TABS.has(x.tab));
  const placed = (x: ProjectTabSlot) => tabBefore.get(x.tab)?.find((before) => shownIds.has(before)) ?? null;
  return [
    ...fixed.flatMap((meta): ProjectPageTab[] => [
      ...modules.filter((x) => placed(x) === meta.id).map((slot): ProjectPageTab => ({ kind: "module", slot })),
      { kind: "page", meta },
    ]),
    ...modules.filter((x) => placed(x) === null).map((slot): ProjectPageTab => ({ kind: "module", slot })),
    ...addons.map((entry): ProjectPageTab => ({ kind: "addon", entry })),
  ];
}

/** Bus history is an owner read. The first version only resolves endpoints on this machine. */
export function hasProjectComms(host: string, features: ReadonlySet<string>): boolean {
  return host === LOCAL_HOST_ID && isOwnerFeatures(features);
}

export const tabId = (t: ProjectPageTab): string => (t.kind === "page" ? t.meta.id : t.kind === "module" ? t.slot.tab : t.entry.item.page);
export const tabTitleKey = (t: ProjectPageTab): MessageKey => (t.kind === "page" ? t.meta.titleKey : t.kind === "module" ? t.slot.titleKey : t.entry.item.titleKey);
/** The tab's icon, if it has one (a `project.tab` item only when it gives one). */
export const tabIcon = (t: ProjectPageTab): Icon | undefined => (t.kind === "page" ? t.meta.icon : t.kind === "addon" ? t.entry.item.icon : t.slot.entry?.item.icon);

/** The project has no folder (`workspace_root` null or empty from the host; absent = an older host, unknown): 设置 needs an action. */
export function projectNeedsFolder(project: { workspace_root?: string | null }): boolean {
  return project.workspace_root !== undefined && !project.workspace_root;
}
