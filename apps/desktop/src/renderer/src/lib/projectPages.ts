// The project page's pages (project page v2, owner 2026-12-03 — B1): 概览 · 成员 · 委托 · 成果 · 服务 · 记忆 · 设置, then
// any other module's `project.tab` item, then any `project.page` item (v1.35, public). Pure data and helpers, shared by the page (modules/projects: its title bar
// and pages/registry, which adds the components) and the project menus (lib/projectMenus). Older links — the tabs and
// 视图 / 管理 / 协作 segments of 2026-12-02, and module tabs that are now a part of a page — land through `landing`.
import type { LucideIcon } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import type { ProjectTabSlot } from "./projectTabs";
import type { AppSlotEntry, Icon } from "../modules/slots";

/** A module's `project.page` item (v1.35): a page of its own after the others. */
export type ProjectPageEntry = AppSlotEntry<"project.page">;

/** The fixed pages, in tab order. The `tab` page param names one of these (or an extra module tab). */
export const PROJECT_PAGE_IDS = ["overview", "members", "delegations", "artifacts", "services", "memory", "settings"] as const;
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
  "assistant-requests": { page: "delegations", focus: "requests" },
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

/** One tab of the title bar: a fixed page, another module's `project.tab` item, or a `project.page` item. */
export type ProjectPageTab = { kind: "page"; meta: ProjectPageMeta } | { kind: "module"; slot: ProjectTabSlot } | { kind: "addon"; entry: ProjectPageEntry };

/**
 * The tabs a host offers: the fixed pages (成果 / 服务 only where their module tab is), the other module tabs, then the
 * `project.page` items (already filtered for the host) by order. A page reusing a fixed page, an old-link name or any
 * tab name, or an earlier item's page, is dropped.
 */
export function projectPageTabs(moduleTabs: readonly ProjectTabSlot[], pages: readonly ProjectPageEntry[] = []): ProjectPageTab[] {
  const offered = new Set(moduleTabs.map((x) => x.tab));
  const taken = new Set<string>([...PROJECT_PAGE_IDS, ...FOLDED_TABS, ...offered]);
  const addons = [...pages]
    .sort((a, b) => a.item.order - b.item.order || a.item.id.localeCompare(b.item.id))
    .filter((e) => (!e.item.page || taken.has(e.item.page) ? false : (taken.add(e.item.page), true)));
  return [
    ...PROJECT_PAGE_META.filter((p) => !p.moduleTab || offered.has(p.moduleTab)).map((meta): ProjectPageTab => ({ kind: "page", meta })),
    ...moduleTabs.filter((x) => x.entry && !FOLDED_TABS.has(x.tab)).map((slot): ProjectPageTab => ({ kind: "module", slot })),
    ...addons.map((entry): ProjectPageTab => ({ kind: "addon", entry })),
  ];
}

export const tabId = (t: ProjectPageTab): string => (t.kind === "page" ? t.meta.id : t.kind === "module" ? t.slot.tab : t.entry.item.page);
export const tabTitleKey = (t: ProjectPageTab): MessageKey => (t.kind === "page" ? t.meta.titleKey : t.kind === "module" ? t.slot.titleKey : t.entry.item.titleKey);
/** The tab's icon, if it has one (a `project.tab` item has none). */
export const tabIcon = (t: ProjectPageTab): Icon | undefined => (t.kind === "page" ? t.meta.icon : t.kind === "addon" ? t.entry.item.icon : undefined);
