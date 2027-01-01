import { Icon } from "@cutex-desktop/ui-icons";
// 钉到托盘 for a project's Project 视图: a home pin of kind `page` with the key
// `project-view:<projectId>` (hostId = the project's host; cutex `user-home-page-pins`). The pin list's
// keeper draws and opens it through lib/pagePins (registered on activate): the project's icon and name, the
// number of its agents that need you, dimmed when the project is gone or its host offline; a click opens
// the project page for the project in the Shelf. The action shows only where the list can keep such a pin (lib/trayPins
// `supports("page")`: an older host refuses page pins). Entry: the sidebar project menu (lib/projectMenuExtras);
// PinButton is kept for a header that wants it.
import { useMemo } from "react";
import { translate, useI18n } from "../../i18n";
import { hostData } from "../../lib/hostScope";
import { pagePinKey, registerPagePin, type PagePinCandidate, type PagePinView } from "../../lib/pagePins";
import { registerProjectMenuExtra } from "../../lib/projectMenuExtras";
import { trayShownNow, useShownTrayMode } from "../../lib/trayMode";
import { projectIcon, type ProjectIconChoice } from "../../lib/projectIcons";
import { PROJECT_BADGE_SIZES, projectBadgeWidth } from "../../lib/projectBadgeSize";
import { ProjectBadge } from "../../components/ProjectBadge";
import { useProjectIcons } from "../../lib/projectIconSync";
import { useUiPrefs } from "../../lib/prefs";
import { useScopedAttention, useScopedSidebar } from "../../lib/scopedSidebarView";
import { rowKey, type ProjectGroup } from "../../lib/sidebar";
import { trayPins, trayPinSupported, useTrayPin, type TrayPinRef } from "../../lib/trayPins";
import { sidebarOf, useApp } from "../../store";
import { services } from "../app";
import { openProjectInShelf } from "../../lib/projectFollow";
import { projectEntity } from "../../lib/entityIcon";

/** The page id in the pin key (`project-view:<projectId>`). */
export const PAGE_ID = "project-view";

export function projectPinRef(hostId: string, projectId: string, title?: string | null): TrayPinRef {
  return { hostId, kind: "page", key: pagePinKey(PAGE_ID, projectId), ...(title ? { title: title.slice(0, 200) } : {}) };
}

/** Pins or unpins; a notice says what happened. */
export async function toggleProjectPin(ref: TrayPinRef, name: string): Promise<void> {
  const pins = trayPins();
  if (!pins) return;
  const was = pins.isPinned(ref);
  const ok = await (was ? pins.unpin(ref) : pins.pin(ref));
  if (ok) services.ui.notice(translate(was ? "project-view.unpinned" : "project-view.pinned", { name }));
  else services.ui.notice(translate("project-view.pinFailed"), "error");
}

/**
 * How much the `lg` badge (drawn `fit`, no slot padding) grows to fill a `size` px pin: by its larger side, so a wide
 * text badge (「MAST」「测试」) stays inside the square and never reaches the next pin (review P1-15 r1 P2).
 */
export function projectPinScale(icon: ProjectIconChoice | null, badge: string, size: number): number {
  return size / Math.max(PROJECT_BADGE_SIZES.lg.box, projectBadgeWidth(icon, badge, "lg", true));
}

/**
 * The project's tile icon: the project's own ProjectBadge (its chosen emoji / icon / letters, the owner's 项目图标样式),
 * scaled up to the tile — not a second drawing of the project (docs/ui/identity.md §2; UI audit P1-15).
 */
function ProjectPinIcon({ size, icon, badge, color }: { size: number; icon: ProjectIconChoice | null; badge: string; color: string }) {
  return (
    <span data-project-pin-icon="" className="flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <span className="inline-flex" style={{ transform: `scale(${projectPinScale(icon, badge, size)})` }}>
        <ProjectBadge icon={icon} badge={badge} color={color} size="lg" fit />
      </span>
    </span>
  );
}

/** lib/pagePins usePin: the project's live look on the tray and the desktop. */
function useProjectPin(hostId: string, projectId: string, title: string | null): PagePinView {
  const { t } = useI18n();
  const scoped = useScopedSidebar();
  const attention = useScopedAttention(scoped.model, scoped.scope);
  const prefs = useUiPrefs();
  const projectIcons = useProjectIcons();
  const focus = scoped.scope.focus;
  const online = useApp((s) => hostData(s, hostId)?.daemon.kind === "connected");
  const group = useMemo(
    () => (scoped.model.groups.find((g) => g.kind === "project" && g.id === projectId && (g.hostId ?? focus) === hostId) as ProjectGroup | undefined) ?? null,
    [scoped.model.groups, projectId, hostId, focus],
  );
  const needs = group ? [...group.online, ...group.offline].filter((r) => attention.signals.get(rowKey(r)) === "needsYou").length : 0;
  const name = group?.name ?? title ?? projectId;
  const icon = projectIcon(projectIcons, hostId, projectId);
  const badge = group?.badge || name.slice(0, 1);
  const color = group?.color ?? "#64748b";
  return {
    name,
    subtitle: t("project-view.title"),
    icon: (size) => <ProjectPinIcon size={size} icon={icon} badge={badge} color={color} />,
    needs,
    dim: !group || !online,
  };
}

/** A pin click: the project page of the project in the Shelf (owner 2026-12-03). */
function openProject(hostId: string, projectId: string): boolean {
  openProjectInShelf({ hostId, projectId });
  return true;
}

/** The pin button (pane header, 项目 page tab): shown only where the pin can be kept. */
export function PinButton({ hostId, projectId, name, className = "" }: { hostId: string; projectId: string; name: string; className?: string }) {
  const { t } = useI18n();
  const ref = projectPinRef(hostId, projectId, name);
  const { available, pinned } = useTrayPin(ref);
  const tray = useShownTrayMode();
  if (tray === "off" || (!available && !pinned)) return null;
  const label = t(pinned ? "project-view.unpin" : "project-view.pin");
  return (
    <button
      type="button"
      data-project-view-pin={pinned ? "pinned" : ""}
      title={label}
      aria-label={label}
      aria-pressed={pinned}
      onClick={(e) => {
        e.stopPropagation();
        void toggleProjectPin(ref, name);
      }}
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-hover hover:text-foreground ${pinned ? "text-accent" : "text-subtle"} ${className}`}
    >
      {pinned ? <Icon name="unpin" /> : <Icon name="pin" />}
    </button>
  );
}

/** The 「＋ 固定」 picker (desktop, tray): the projects of the connected hosts. */
function pinCandidates(): PagePinCandidate[] {
  const s = useApp.getState();
  const hostIds = (s.hosts?.hosts ?? [{ id: "local" }]).map((h) => h.id).filter((id) => hostData(s, id)?.daemon.kind === "connected");
  return hostIds.flatMap((hostId) =>
    (sidebarOf(s, hostId)?.projects?.projects ?? []).map((p) => ({ hostId, arg: p.project_id, title: (p.presentation.display_name || p.project_id).slice(0, 200), entity: projectEntity(hostId, p) })),
  );
}

/** activate: the page-pin look / opener and the project menu row; returns the cleanup. */
export function startPins(): () => void {
  const offPage = registerPagePin({ id: PAGE_ID, usePin: useProjectPin, open: openProject, titleKey: "project-view.title", candidates: pinCandidates });
  const offMenu = registerProjectMenuExtra(PAGE_ID, ({ hostId, projectId, name }) => {
    if (!trayShownNow()) return null;
    const pins = trayPins();
    if (!pins) return null;
    const ref = projectPinRef(hostId, projectId, name);
    const pinned = pins.isPinned(ref);
    if (!pinned && !trayPinSupported("page")) return null;
    return {
      label: translate(pinned ? "project-view.unpin" : "project-view.pin"),
      icon: pinned ? <Icon name="unpin" /> : <Icon name="pin" />,
      onSelect: () => void toggleProjectPin(ref, name),
    };
  });
  return () => {
    offPage();
    offMenu();
  };
}
