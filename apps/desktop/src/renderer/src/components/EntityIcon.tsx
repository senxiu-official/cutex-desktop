// One icon for anything named in a row (owner 2026-11-24: projects, agents and Profiles always show their icon where
// they are named — pickers, pair lists, chips, settings lists). It draws the existing faces, so every surface shows the
// same thing: an agent's Avatar (by its session id: its own avatar from lib/agentAvatar, the rest from lib/agentLook), a project's
// ProjectBadge (prefs `projectIcons` over the cutex presentation), a Profile's ProfileAvatar.
//
// Alignment: the icon sits in a fixed slot (`slot`, default the icon box) centred on the text line, so names after
// symbol, emoji, letter and text icons start at the same x. A project text icon wider than the box ("MAST", "音声", "ABCD")
// keeps its width: the box grows to it (min-width max-content) instead of spilling both sides of a fixed box, where a truncating
// parent cut its first letters (2026-12-06: 「:CRD」 「OMP」 on the services page). A list gives every row the widest one's
// slot (entityIconSlot) so its names still line up.
import { memo, type ReactNode } from "react";
import { Avatar } from "./Avatar";
import { ProjectBadge } from "./ProjectBadge";
import { ProfileAvatar, type AvatarProfile } from "./ProfileAvatar";
import { projectIcon } from "../lib/projectIcons";
import { ENTITY_PROJECT_SIZE as PROJECT_SIZE, type EntityIconSize, type EntityRef } from "../lib/entityIcon";
import { useProjectIcons } from "../lib/projectIconSync";
import { sidebarOf, useApp } from "../store";
import { profileLookOf, useProfileLooksVersion } from "../lib/profileLooks";
import { focusHostId } from "../lib/hostKeys";
import { AgentLink } from "./AgentLink";

// Memoised: lists hand stable entity objects, so a picker adding icons chunk by chunk does not re-render the ones shown.
export const EntityIcon = memo(function EntityIcon({ entity, size = 16, slot, fit }: { entity: EntityRef; size?: EntityIconSize; slot?: number; /** A mention in a sentence: the content-sized project badge. */ fit?: boolean }) {
  return (
    <span data-entity-icon={entity.kind} className="inline-flex shrink-0 items-center justify-center" style={{ width: Math.max(slot ?? size, size), minWidth: "max-content", height: size }} aria-hidden>
      {entity.kind === "agent" ? <Avatar name={entity.name} seed={entity.id} hostId={entity.hostId} size={size} />
        : entity.kind === "profile" ? <ProfileEntityAvatar entity={entity} size={size} />
        : <ProjectEntityBadge entity={entity} size={size} fit={fit} />}
    </span>
  );
});

function ProjectEntityBadge({ entity, size, fit }: { entity: Extract<EntityRef, { kind: "project" }>; size: EntityIconSize; fit?: boolean }) {
  const icons = useProjectIcons();
  // Only a reference by id reads the snapshot (rows that pass badge and colour subscribe to nothing more).
  const known = useApp((s) => entity.badge !== undefined && entity.color !== undefined ? null : sidebarOf(s, entity.hostId)?.projects?.projects.find((p) => p.project_id === entity.id)?.presentation ?? null);
  const badge = entity.badge ?? (known?.badge_label || (known?.display_name || entity.id).slice(0, 1));
  return <ProjectBadge icon={projectIcon(icons, entity.hostId, entity.id)} badge={badge} color={entity.color ?? known?.color ?? "gray"} size={PROJECT_SIZE[size]} fit={fit} />;
}

function ProfileEntityAvatar({ entity, size }: { entity: Extract<EntityRef, { kind: "profile" }>; size: EntityIconSize }) {
  useProfileLooksVersion();
  const hostId = entity.hostId ?? focusHostId();
  const look = entity.profile ? null : profileLookOf(hostId, entity.ref);
  const profile = entity.profile ?? (look ? { ...look, authKind: undefined, baseUrl: undefined } as unknown as AvatarProfile : { id: entity.ref ?? "", name: entity.ref ?? "?" } as AvatarProfile);
  return <ProfileAvatar profile={profile} size={size} host={hostId} />;
}

/**
 * A name in running text with its icon before it (owner 2026-11-25: summaries, banners, system cards). The icon box is
 * 0.9em tall, vertically centred on the text (the 16 px icon overflows it), so the line height never changes; icon and
 * name do not wrap apart. `entity` null = just the name. The name is semibold (owner 2026-12-03: an entity in running
 * text stands out at 600, not full bold).
 */
export function EntityMention({ entity, children, className = "", link = true, plain = false, hostId }: { entity: EntityRef | null | undefined; /** Omitted for an agent link: the agent's current name (AgentLink's default). */ children?: ReactNode; className?: string; /** An agent's name opens it (components/AgentLink; owner 2026-12-07); false where the surrounding control already does. */ link?: boolean; /** A row's detail line (not running text): the name keeps the line's weight. */ plain?: boolean; /** Resolve an agent's face and link on this host. */ hostId?: string }) {
  if (!entity) return <>{children}</>;
  const target = entity.kind === "agent" && hostId ? { ...entity, hostId } : entity;
  return (
    <span data-entity-mention={target.kind} className={`whitespace-nowrap ${className}`}>
      <span className="mr-1 inline-flex h-[0.9em] items-center align-middle"><EntityIcon entity={target} fit /></span>
      <span className={plain ? undefined : "font-semibold"}>{link && target.kind === "agent" && target.id ? <AgentLink id={target.id} name={target.name} hostId={target.hostId}>{children}</AgentLink> : children}</span>
    </span>
  );
}
