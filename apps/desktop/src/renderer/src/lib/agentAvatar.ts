// One source for an agent's avatar (owner 2026-11-29: 「把 PA 头像同步到各个地方」): the `avatar` of its cutex session
// as the store holds it, looked up by cutexSessionId over every host the app has read (the focus host's snapshot and
// each other host's), live and retired. A personal assistant's avatar is its session's (头像… = the agent's own
// 编辑信息), so every surface that names it by session id draws the same face and follows a change at once.
// components/Avatar falls back to it when a caller passes a `seed` but no `avatar`; surfaces that know only an
// assistant (needs-you items, the conversation header's chip, the 今日 Shelf) look up its session id here.
import { useMemo } from "react";
import type { SessionAvatar } from "@cutex-desktop/protocol";
import { useApp } from "../store";
import { agentIndex } from "./agentLook";
import { pictureVersionOf, useRemotePicture } from "./agentPictureRemote";

type Snapshot = { active?: readonly { cutexSessionId: string; avatar?: SessionAvatar | null }[]; retired?: readonly { cutexSessionId: string; avatar?: SessionAvatar | null }[] } | null | undefined;
type Source = { sidebar: Snapshot; byHost: Readonly<Record<string, { sidebar: Snapshot }>>; hosts?: { active?: string } | null };

let memo: { sidebar: unknown; byHost: unknown; focus: string; map: Map<string, SessionAvatar | null>; hosts: Map<string, string> } | null = null;

/** id → avatar (and the host holding it) over every snapshot (the focus host's wins on equal ids, live over retired). */
function avatarIndex(s: Source): { map: Map<string, SessionAvatar | null>; hosts: Map<string, string> } {
  const focus = s.hosts?.active ?? "local";
  if (memo && memo.sidebar === s.sidebar && memo.byHost === s.byHost && memo.focus === focus) return memo;
  const map = new Map<string, SessionAvatar | null>(), hosts = new Map<string, string>();
  const add = (snap: Snapshot, hostId: string) => {
    for (const list of [snap?.retired, snap?.active]) for (const r of list ?? []) { map.set(r.cutexSessionId, r.avatar ?? null); hosts.set(r.cutexSessionId, hostId); }
  };
  for (const [hostId, slice] of Object.entries(s.byHost ?? {})) if (hostId !== focus) add(slice?.sidebar, hostId);
  add(s.sidebar, focus);
  memo = { sidebar: s.sidebar, byHost: s.byHost, focus, map, hosts };
  return memo;
}

/** The host whose snapshot holds agent `id` (where its picture avatar is read), or null. */
export function agentHostOf(s: Source, id: string | null | undefined): string | null {
  return id ? (avatarIndex(s).hosts.get(id) ?? null) : null;
}

/** The avatar of agent `id` (cutexSessionId); undefined when no snapshot holds it, null when it has none. */
export function agentAvatarOf(s: Source, id: string | null | undefined): SessionAvatar | null | undefined {
  if (!id) return undefined;
  const { map } = avatarIndex(s);
  return map.has(id) ? map.get(id)! : undefined;
}

/**
 * The avatar of agent `id`, live. Subscribed by value (a sidebar refresh rebuilds every session object, so an
 * object selector would re-render each face on every refresh).
 */
export function useAgentAvatar(id: string | null | undefined, hostId?: string): SessionAvatar | null | undefined {
  const key = useApp((s) => {
    const entry = hostId && id ? agentIndex(s, hostId).get(id) : undefined;
    const a = hostId ? entry && (entry.session.avatar ?? null) : agentAvatarOf(s as unknown as Source, id);
    return a === undefined ? "" : JSON.stringify(a);
  });
  return useMemo(() => (key === "" ? undefined : (JSON.parse(key) as SessionAvatar | null)), [key]);
}

/**
 * A picture avatar (cutex `session-avatar-pictures`) as an image URL: read once per host and version through main's
 * cache (lib/agentPictureRemote); null for other avatars, while loading, or when the host has none. `id` is the
 * agent (its host is the one whose snapshot holds it; the focus host when none does).
 */
export function useAgentPictureUrl(avatar: SessionAvatar | null | undefined, id: string | null | undefined, hostId?: string): string | null {
  const version = pictureVersionOf(avatar);
  const host = useApp((s) => {
    if (!version || !id) return null;
    if (hostId) return agentIndex(s, hostId).has(id) ? hostId : null;
    return agentHostOf(s as unknown as Source, id) ?? s.hosts?.active ?? "local";
  });
  return useRemotePicture(version && id ? host : null, id ?? null, version);
}
