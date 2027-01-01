// Agent avatars: cutex stores `{kind: emoji|color|icon, value, color?}` (or null) via
// `cutex/session/metadata/update`; null falls back to the profile color / a stable hash color.
// `color` (#rrggbb) on an emoji / icon avatar needs the host capability `agent-avatar-color`.
import type { AvatarMode, SessionBadge, SessionAvatar } from "@cutex-desktop/protocol";

export const AVATAR_PALETTE = ["#4c8dff", "#22b8cf", "#40c057", "#d6336c", "#fab005", "#7950f2", "#fd7e14", "#12b886"];
/** cutex SESSION_AVATAR_VALUE_MAX_CHARS. */
export const AVATAR_VALUE_MAX = 64;

export function hashColor(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length]!;
}

/** cutex capability: an emoji / icon avatar may carry its own circle colour. */
export const AVATAR_COLOR_FEATURE = "agent-avatar-color";
/** r318: `POST /v2/human/agents` takes `avatarMode` (inherit = 跟随 Profile, fixed = the face picked on 新建智能体). */
export const HUMAN_AGENT_AVATAR_MODE_FEATURE = "human-agent-avatar-mode";

const HEX = /^#[0-9a-f]{6}$/i;
export const isHexColor = (value: string | null | undefined): value is string => !!value && HEX.test(value);

/** The value cutex would accept (non-empty, ≤ 64 chars, no control chars, `color` only `#rrggbb` on emoji / icon); null = default avatar. */
export function cleanAvatar(avatar: SessionAvatar | null): SessionAvatar | null {
  if (!avatar) return null;
  const value = avatar.value.trim();
  // eslint-disable-next-line no-control-regex
  if (!value || [...value].length > AVATAR_VALUE_MAX || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return null;
  const color = avatar.kind !== "color" && isHexColor(avatar.color) ? avatar.color.toLowerCase() : null;
  return color ? { kind: avatar.kind, value, color } : { kind: avatar.kind, value };
}

/**
 * A colour picked for an avatar. On a host with `agent-avatar-color` (`combine`) it joins an emoji / picture face as its
 * circle colour (编辑信息 and 新建智能体 alike, owner 2026-12-03); otherwise, or with no face, it is a colour avatar.
 */
export function avatarWithColor(face: SessionAvatar | null, color: string, combine: boolean): SessionAvatar {
  const c = color.toLowerCase();
  return combine && face && (face.kind === "emoji" || face.kind === "icon") ? { ...face, color: c } : { kind: "color", value: c };
}

/** The circle colour an avatar sets itself (a `color` avatar, or an emoji / icon with `color`); null = profile / hash colour. */
export function avatarColor(avatar: SessionAvatar | null | undefined): string | null {
  if (!avatar) return null;
  if (avatar.kind === "color") return avatar.value;
  return isHexColor(avatar.color) ? avatar.color : null;
}

export interface AgentInfo {
  avatarMode?: AvatarMode;
  avatar: SessionAvatar | null;
  note: string | null;
  /** 显示名 (cutex `displayNameOverride`); undefined = not edited here. */
  displayName?: string | null;
  badge?: SessionBadge | null;
  /** cutex agent-memory-injection (a runtime default, saved with `cutex/session/defaults/update`); undefined = not shown. */
  memoryInjection?: boolean;
  /** cutex runtime-auto-online-on-boot (shared/autoOnline); undefined = not shown. */
  autoOnlineOnBoot?: boolean;
}

/** `cutex/session/metadata/update` params for what changed (empty = nothing to send). */
export function agentInfoPatch(before: AgentInfo, after: AgentInfo): Partial<AgentInfo> {
  const patch: Partial<AgentInfo> = {};
  const avatar = after.avatarMode === "inherit" ? null : cleanAvatar(after.avatar);
  const was = before.avatar ?? null;
  if (avatar?.kind !== was?.kind || avatar?.value !== was?.value || (avatar?.color ?? null) !== (was?.color ?? null)) patch.avatar = avatar;
  if (after.avatarMode !== undefined && ((after.avatarMode ?? null) !== (before.avatarMode ?? null) || "avatar" in patch)) {
    patch.avatarMode = after.avatarMode;
    patch.avatar = avatar;
  }
  const note = after.note?.trim() || null;
  if (note !== (before.note ?? null)) patch.note = note;
  if (after.displayName !== undefined) {
    const name = after.displayName?.trim() || null;
    if (name !== (before.displayName ?? null)) patch.displayName = name;
  }
  if (after.badge !== undefined && JSON.stringify(after.badge) !== JSON.stringify(before.badge ?? null)) patch.badge = after.badge;
  return patch;
}

/** What the 编辑信息 dialog may edit on this host. */
export interface AgentInfoOptions {
  /** The agent's real name (placeholder of 显示名, shown under it). */
  realName: string;
  /** The agent's own (formal) name, null without one: the 显示名称 hint says which case it is. */
  ownName?: string | null;
  /** `agent-avatar-color`: 表情 / 图片 and 颜色 combine. */
  combineColor: boolean;
  /** `session-metadata` displayName: the 显示名 field. */
  editName: boolean;
  editBadge?: boolean;
  /** `agent-badge-tint-hex` (r318): the badge colour is any #rrggbb (the shared colour picker). */
  badgeTintHex?: boolean;
  /** session-avatar-mode: fixed choices and draw-time Profile following. */
  editAvatarMode?: boolean;
  avatarSwitch?: { direction: "show" | "hide"; avatar: SessionAvatar | null } | null;
  /** formal-agent-name-rename-v1 (owner, agent with an own name): the 自己的名字 block (components/AgentOwnName). */
  /** `archived`: the 已归档 tag (owner 2026-11-05: an archived agent can be renamed, it stays archived). */
  rename?: { host: string; sessionId: string; revision: number; archived?: boolean } | null;
  /** `runtime-owner-start-lock` (owner, agent not archived): the 主人启动锁 switch, written at once (components/OwnerStartLockSwitch). */
  startLock?: { host: string; sessionId: string; name: string } | null;
}
