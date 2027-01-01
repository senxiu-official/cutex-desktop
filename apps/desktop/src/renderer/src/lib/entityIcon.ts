// What components/EntityIcon draws, and the slot a list gives its rows (outside the component file for Fast Refresh).
import type { ReactNode } from "react";
import type { AvatarProfile } from "../components/ProfileAvatar";
import { projectBadgeWidth } from "./projectBadgeSize";
import { projectIcon, type ProjectIconChoice } from "./projectIcons";

/**
 * What a row or sentence names. A project without `badge` / `color` and a Profile without `profile` (only its name or
 * id in `ref`) are looked up when drawn: the host's sidebar snapshot, lib/profileLooks (the lists the app loads anyway).
 */
export type EntityRef =
  | { kind: "agent"; id: string; name: string; hostId?: string }
  | { kind: "project"; id: string; hostId: string; badge?: string; color?: string }
  | { kind: "profile"; profile?: AvatarProfile; ref?: string; hostId?: string };

/** An option of components/EntitySelect (a select whose options name projects, agents or Profiles). */
export type EntitySelectOption = { value: string; label: string; title?: string; disabled?: boolean; group?: string; entity?: EntityRef | null; searchText?: string; pinned?: boolean; icon?: ReactNode;
  /** Grey text at the row's end (a Profile's model). */
  detail?: string;
  /** Why a disabled option cannot be picked (its hover). */
  disabledReason?: string };

/** Icon box per row size: 16 = a text line (pickers, chips, lists), 18 = sidebar-sized rows, 22 = page lists. */
export type EntityIconSize = 16 | 18 | 22;
export const ENTITY_PROJECT_SIZE = { 16: "md", 18: "sm", 22: "lg" } as const;

/** The widest icon of `entities` at `size` (px): the slot a list gives every row so the names line up. */
export function entityIconSlot(entities: readonly (EntityRef | null | undefined)[], icons: Readonly<Record<string, ProjectIconChoice>>, size: EntityIconSize = 16): number {
  let slot: number = size;
  for (const entity of entities) {
    if (entity?.kind !== "project") continue;
    slot = Math.max(slot, projectBadgeWidth(projectIcon(icons, entity.hostId, entity.id), entity.badge ?? "?", ENTITY_PROJECT_SIZE[size]));
  }
  return slot;
}

/**
 * A project named by id on `hostId`, live or archived (an archived one is not in the live list the icon reads): its own
 * badge and colour; unknown to both lists, a neutral grey letter of `name` — never a namesake's look.
 */
export function projectEntityIn(lists: { projects?: readonly ProjectLike[]; archived_projects?: readonly ProjectLike[] } | null | undefined, hostId: string, id: string, name: string): EntityRef {
  const found = lists?.projects?.find((p) => p.project_id === id) ?? lists?.archived_projects?.find((p) => p.project_id === id);
  return found ? projectEntity(hostId, found) : { kind: "project", id, hostId, badge: (name || id).slice(0, 1), color: "gray" };
}
type ProjectLike = { project_id: string; presentation: { badge_label?: string | null; color: string; display_name: string } };

/** A sidebar project (ProjectSummary) as an entity: its badge falls back to the name's first letter, as on the sidebar. */
export function projectEntity(hostId: string, project: { project_id: string; presentation: { badge_label?: string | null; color: string; display_name: string } }): EntityRef {
  const p = project.presentation;
  return { kind: "project", id: project.project_id, hostId, badge: p.badge_label || (p.display_name || project.project_id).slice(0, 1), color: p.color };
}
