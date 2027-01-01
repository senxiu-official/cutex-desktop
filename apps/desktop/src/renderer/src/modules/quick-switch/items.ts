// Quick-switch items from the data the app already holds (built once per data change, never per
// keystroke): the merged sidebar rows of the view scope, each host's service list, the artifact lists
// fetched when the palette opens (artifacts.ts), the `nav.primary` pages and the Shelf pages. Pure.
import { pageBinding } from "../../lib/iconPacks";
import { FileBox } from "lucide-react";
import type { ArtifactKind, ArtifactSummary } from "../../../../shared/artifactStore";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import type { ServiceView } from "../../../../shared/ipc";
import type { MessageKey } from "../../i18n";
import type { AgentSignal } from "../../lib/agentAttention";
import type { AgentRow, ProjectGroup, SidebarGroup } from "../../lib/sidebar";
import type { ItemId } from "../types";
import { ICONS } from "@cutex-desktop/ui-icons";
import { PROJECT_PAGE_META, tabId, tabTitleKey, type ProjectPageTab } from "../../lib/projectPages";
import { hostKey } from "../../lib/hostKeys";
import { DEFAULT_TERMS, FRONT_PAGE_FORMER_NAMES, type TermLocale } from "../../lib/terms";
import type { Icon, NavItem } from "../slots";
import type { QsBadge, QsItem } from "./model";
import type { ShelfPageInfo } from "./shelfPages";
import { bindingLabel } from "../../lib/keybindings";
import { realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { withKey } from "../../lib/useKeybindings";

export type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
/** A host's state in the view scope (lib/scopedSidebarView HostSidebarState). */
export type HostState = "live" | "loading" | "offline";

const SIGNAL_ORDER: Record<AgentSignal, number> = { needsYou: 0, running: 1, error: 2, done: 2, idle: 3, unknown: 4, offline: 5 };

function agentBadge(signal: AgentSignal | undefined, t: T): QsBadge | undefined {
  switch (signal) {
    case "needsYou":
      return { text: t("quick-switch.status.needsYou"), tone: "attention" };
    case "running":
      return { text: t("quick-switch.status.running"), tone: "accent" };
    case "done":
      return { text: t("quick-switch.status.done"), tone: "accent" };
    case "error":
      return { text: t("quick-switch.status.error"), tone: "danger" };
    case "offline":
      return { text: t("quick-switch.status.offline"), tone: "muted" };
    default:
      return undefined;
  }
}

export interface AgentSource {
  groups: readonly SidebarGroup[];
  chats: readonly AgentRow[];
  /** Row key (lib/sidebar rowKey) → signal (lib/scopedSidebarView useScopedAttention). */
  signals: ReadonlyMap<string, AgentSignal>;
  stateOf(hostId: string | undefined): HostState;
  /** The focus host (rows without a hostId belong to it). */
  focus: string;
}

/** Every agent of the scope: attention first (需要你, running, new result), then the latest activity. */
export function agentItems(src: AgentSource, t: T): QsItem[] {
  const rows: { row: AgentRow; group: string | null; project: ProjectGroup | null }[] = [];
  for (const g of src.groups) for (const row of [...g.online, ...g.offline]) rows.push({ row, group: g.kind === "project" ? g.name : null, project: g.kind === "project" ? g : null });
  for (const row of src.chats) rows.push({ row, group: t("quick-switch.chats"), project: null });
  const items = rows.map(({ row, group, project }) => {
    const hostId = row.hostId ?? src.focus;
    const key = row.key ?? row.id;
    const signal = src.signals.get(key);
    const offlineHost = src.stateOf(hostId) === "offline";
    // Under an owner-set 显示名称 the agent's own name finds it too (as in the sidebar filter, lib/agentAlias).
    const own = row.session.cutexSessionId ? realAgentName(row.session) : row.name;
    const item: QsItem = {
      id: `agent:${hostId}:${row.id}`,
      kind: "agent",
      title: row.name,
      subtitle: group ?? t("quick-switch.noProject"),
      // The project beside the agent keeps its own icon (docs/ui/identity.md, 已定 12-16); 快速对话 / 无项目 stay words.
      ...(project ? { subtitleEntity: { kind: "project", id: project.id, hostId: project.hostId ?? src.focus, badge: project.badge, color: project.color } as const } : {}),
      terms: [row.id, ...(own && own !== row.name ? [own] : []), ...(row.profile ? [row.profile] : []), ...(row.subtitle ? [row.subtitle] : [])],
      hostId,
      rank: 0,
      ...(offlineHost ? { disabled: true } : {}),
      badge: offlineHost ? { text: t("quick-switch.status.hostOffline"), tone: "muted" } : agentBadge(signal, t),
      lead: { kind: "avatar", name: row.name, color: row.color, seed: row.session.cutexSessionId ?? row.id, ...(row.initial ? { initial: row.initial } : {}), avatar: row.session.avatar },
      target: { kind: "agent", hostId, sessionId: row.id },
    };
    return { item, order: SIGNAL_ORDER[signal ?? (row.status === "offline" ? "offline" : "idle")] + (offlineHost ? 10 : 0), at: row.lastActivity };
  });
  items.sort((a, b) => a.order - b.order || b.at - a.at);
  return items.map((x, i) => ({ ...x.item, rank: i }));
}

export interface ServiceSource {
  hostId: string;
  services: readonly ServiceView[];
  state: HostState;
}

export function serviceItems(hosts: readonly ServiceSource[], t: T): QsItem[] {
  const out: QsItem[] = [];
  for (const h of hosts) {
    for (const s of h.services) {
      const name = s.displayName?.trim() || s.slug;
      const stopped = s.health === "stopped" || s.health === "unreachable" || s.health === "crashLooped";
      out.push({
        id: `service:${h.hostId}:${s.slug}`,
        kind: "service",
        title: name,
        subtitle: t(s.runtime === "worker" ? "quick-switch.sub.worker" : "quick-switch.sub.service", { slug: s.slug }),
        terms: [s.slug],
        hostId: h.hostId,
        rank: 0,
        ...(h.state === "offline" ? { disabled: true, badge: { text: t("quick-switch.status.hostOffline"), tone: "muted" as const } } : stopped ? { badge: { text: t("quick-switch.status.stopped"), tone: "muted" as const } } : {}),
        lead: { kind: "icon", icon: ICONS.service, tone: "service" },
        // A background service (cutex `worker`) has no page for a browser tab: the 服务 page, searched to it
        // (lib/serviceWorker showWorker; "services.page" is that page's nav item).
        target: s.runtime === "worker" ? { kind: "page", page: "services.page", params: { q: s.slug } } : { kind: "service", hostId: h.hostId, slug: s.slug },
      });
    }
  }
  // Running first, then by name.
  out.sort((a, b) => Number(!!a.badge) - Number(!!b.badge) || a.title.localeCompare(b.title));
  return out.map((item, i) => ({ ...item, rank: i }));
}

export const ARTIFACT_ICON: Record<ArtifactKind, Icon> = { report: ICONS.artifact, figure: ICONS.artifactFigure, table: ICONS.artifactTable, data: ICONS.artifactData, plan: ICONS.request, handoff: ICONS.artifactHandoff, other: FileBox };

export interface ArtifactSource {
  hostId: string;
  project: string;
  items: readonly ArtifactSummary[];
}

/** Newest first (`updatedAt`), one row per artifact (latest version). */
export function artifactItems(lists: readonly ArtifactSource[], t: T): QsItem[] {
  const out: { item: QsItem; at: string }[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const a of list.items) {
      const id = `artifact:${list.hostId}:${a.artifactId}`;
      if (seen.has(id) || a.archivedAt) continue;
      seen.add(id);
      out.push({
        at: a.updatedAt,
        item: {
          id,
          kind: "artifact",
          title: a.name,
          subtitle: t("quick-switch.sub.artifact", { project: list.project, n: a.latestVersion }),
          terms: [a.artifactId, t(`artifacts.kind.${a.kind}` as MessageKey)],
          hostId: list.hostId,
          rank: 0,
          lead: { kind: "icon", icon: ARTIFACT_ICON[a.kind] ?? FileBox, tone: "artifact" },
          target: { kind: "artifact", hostId: list.hostId, ref: `${a.artifactId}@latest`, name: a.name },
        },
      });
    }
  }
  out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return out.map((x, i) => ({ ...x.item, rank: i }));
}

export interface PageSource {
  item: NavItem;
  /** Shown but not openable (unavailable on this host). */
  disabled: boolean;
}

/** The sidebar's pages (`nav.primary`, top list then footer), in their order. */
export function pageItems(entries: readonly PageSource[], t: T): QsItem[] {
  return entries.map(({ item, disabled }, i) => {
    const title = item.title?.trim() || t(item.titleKey);
    return {
      id: `page:${item.id}`,
      kind: "page" as const,
      title,
      subtitle: t(item.area === "footer" ? "quick-switch.sub.footer" : "quick-switch.sub.page"),
      terms: ["page" in item.target ? item.target.page : item.id],
      rank: i,
      ...(disabled ? { disabled: true } : {}),
      lead: { kind: "icon" as const, icon: item.icon, tone: "page" },
      target: "page" in item.target ? { kind: "page" as const, page: item.target.page, ...(item.target.params ? { params: item.target.params } : {}) } : { kind: "run" as const, run: item.target.run },
    };
  });
}

/**
 * The projects of the scope (sidebar project groups) and each project's pages (project page v2, owner 2026-12-03):
 * 「cutex-E」 opens its 概览, 「cutex-E › 委托」 that page. Listed after the sidebar's pages; the page rows only show
 * on a query (they rank last in the empty list, past its cap).
 */
/** The core pages only (no module data): the default of `pagesOf`. */
const CORE_PAGES = (host: string): readonly ProjectPageTab[] => PROJECT_PAGE_META.filter((p) => p.id !== "communications" || host === LOCAL_HOST_ID).map((meta) => ({ kind: "page" as const, meta }));

/**
 * `pagesOf(hostId)`: that host's page list as the project's title bar has it (lib/projectPages projectPageTabs: the core
 * pages, module tabs and v1.35 `project.page` pages, owner 2026-12-03).
 */
export function projectItems(groups: readonly SidebarGroup[], focus: string, t: T, coordination: ReadonlySet<string> = new Set(), pagesOf: (hostId: string) => readonly ProjectPageTab[] = CORE_PAGES): QsItem[] {
  // A 个人助理's coordination project (hostKey in `coordination`) is not listed: its assistant is.
  const projects = groups.filter((g): g is ProjectGroup => g.kind === "project" && !coordination.has(hostKey(g.hostId ?? focus, g.id)));
  const out: QsItem[] = [];
  projects.forEach((g, i) => {
    const hostId = g.hostId ?? focus;
    const params = { project: g.id, ...(hostId === focus ? {} : { host: hostId }) };
    const key = `project:${hostId}:${g.id}`;
    // The project's own icon on its row and its pages' rows (the page name follows in the title).
    const lead = { kind: "project", hostId, id: g.id, badge: g.badge, color: g.color } as const;
    out.push({
      id: key,
      kind: "page",
      title: g.name,
      subtitle: t("quick-switch.sub.project"),
      terms: [g.id],
      hostId,
      rank: 1000 + i,
      lead,
      target: { kind: "page", page: "projects.page" as ItemId, params },
    });
    pagesOf(hostId).forEach((p, k) => {
      const page = tabId(p);
      out.push({
        id: `${key}:${page}`,
        kind: "page",
        title: `${g.name} › ${t(tabTitleKey(p))}`,
        subtitle: t("quick-switch.sub.projectPage"),
        terms: [g.id, page],
        hostId,
        rank: 100000 + i * 100 + k,
        lead,
        target: { kind: "page", page: "projects.page" as ItemId, params: { ...params, tab: page } },
      });
    });
  });
  return out;
}

/**
 * 「个人助理 › 要闻」, as a project's pages are listed: the 个人助理 page on its first tab. Its name is the owner's term
 * (Settings → 通用 → 术语); the default names and the former 「À LA UNE」 find it too. Ranked with the project pages.
 */
export function frontPageItem(t: T, locale: TermLocale, run: () => void): QsItem {
  return {
    id: "page:personal-assistants.page:today",
    kind: "page",
    title: `${t("personal-assistants.nav")} › ${t("personal-assistants.todayView.title")}`,
    subtitle: t("quick-switch.sub.page"),
    terms: [...new Set([DEFAULT_TERMS[locale].frontpage.one, DEFAULT_TERMS.en.frontpage.one, ...FRONT_PAGE_FORMER_NAMES])],
    rank: 99999,
    lead: { kind: "icon", icon: ICONS.today, tone: "page" },
    target: { kind: "run", run },
  };
}

/** 新建空页 at the end of the Shelf pages (lib/sideActions newPage: also the first page, when there is none). */
export function newShelfPageItem(t: T, run: () => void, rank: number): QsItem {
  return {
    id: "shelf:new",
    kind: "shelfPage",
    title: t("side.newPage"),
    subtitle: withKey(t("quick-switch.sub.newShelfPage"), bindingLabel("sideNewPage")),
    terms: ["new page", "empty page"],
    rank,
    lead: { kind: "icon", icon: ICONS.add, tone: "shelf" },
    target: { kind: "run", run },
  };
}

/** The Shelves' pages (lib/shelves order: left Shelf first, rail order); the one in view is marked. */
export function shelfPageItems(pages: readonly ShelfPageInfo[], t: T, scope?: string | null): QsItem[] {
  return pages.map((p, i) => ({
    id: `shelf:${p.shelfId}:${p.pageId}`,
    kind: "shelfPage" as const,
    title: p.name,
    subtitle: t(p.side === "left" ? "quick-switch.sub.shelfLeft" : "quick-switch.sub.shelfRight", { n: p.index }),
    terms: [p.pageId],
    rank: i,
    ...(p.current ? { badge: { text: t("quick-switch.status.showing"), tone: "muted" as const } } : {}),
    lead: { kind: "icon" as const, icon: p.icon, tone: "shelf", ...(scope && { iconBinding: pageBinding(scope, p.pageId) }) },
    target: { kind: "shelfPage" as const, shelfId: p.shelfId, pageId: p.pageId },
  }));
}
