// The avatar of a system sender (lib/systemSenders): a square logo instead of an agent's round
// letter. The ONE place that picks the icon — swap the import (or map a kind to its own asset).
import type { SessionAvatar } from "@cutex-desktop/protocol";
import { useAppLogo } from "../lib/appIcon";
import { systemSender, type SystemSender } from "../lib/systemSenders";
import { useAgentAvatar } from "../lib/agentAvatar";
import { Avatar } from "./Avatar";
import { EVENT_ICONS } from "../lib/eventIcons";
import { SYSTEM_SENDER_EVENT } from "../lib/systemSenders";

// Every system sender shows the app logo, in the 外观 → 应用图标 style (lib/appIcon), except 闹钟: an alarm clock on the
// same square tile (owner 2026-12-05), so an alarm looks the same as its kind icon in 接下来 / 历史 / 通知.
export function SystemAvatar({ kind, size = 28 }: { kind: SystemSender; size?: number }) {
  const logo = useAppLogo(size);
  if (kind === "alarm") {
    const Clock = EVENT_ICONS.alarm;
    return (
      <span aria-hidden data-system-avatar={kind} className="flex shrink-0 select-none items-center justify-center rounded-[22%] bg-warn/15 text-warn-text" style={{ width: size, height: size }}>
        <Clock size={Math.max(10, Math.round(size * 0.68))} aria-hidden />
      </span>
    );
  }
  return (
    <img
      {...logo}
      alt=""
      aria-hidden
      draggable={false}
      data-system-avatar={kind}
      className="shrink-0 select-none rounded-[22%] bg-surface-2 object-cover"
      style={{ width: size, height: size }}
    />
  );
}

/**
 * The kind-slot mark of a row from cutex itself (lib/systemSenders SYSTEM_SENDER_EVENT): the 闹钟 / 委托系统 / 作业 event
 * icon, else the app logo. `iconSize`: the lucide size the row's other kind icons use; `size`: the logo's box.
 */
export function SystemSenderMark({ kind, size = 16, iconSize = 14, label, className = "text-subtle" }: { kind: SystemSender; size?: number; iconSize?: number; label: string; className?: string }) {
  const event = SYSTEM_SENDER_EVENT[kind];
  if (!event) return <span role="img" aria-label={label} title={label} className="flex shrink-0" data-system-mark={kind}><SystemAvatar kind={kind} size={size} /></span>;
  const Icon = EVENT_ICONS[event];
  return (
    <span role="img" aria-label={label} title={label} className={`flex shrink-0 items-center justify-center ${className}`} style={{ width: size, height: size }} data-system-mark={kind} data-event-icon={event}>
      <Icon size={iconSize} aria-hidden />
    </span>
  );
}

/**
 * A message sender's avatar: the system logo for cutex services (lib/systemSenders), else the agent's. `agent`: the
 * sender is an agent even without an id (bus messages), so it draws the agent letter tile, not a person's round letter.
 */
export function SenderAvatar({ id, sourceKind, name, avatar, size = 28, agent = false }: { id: string | null | undefined; sourceKind?: string | null; name: string; avatar?: SessionAvatar | null; size?: number; agent?: boolean }) {
  const system = systemSender(id, sourceKind);
  // The sender's own avatar when the caller has none (timeline messages carry only the id).
  // Every host the app has read (lib/agentAvatar): a sender on another host (a personal assistant, a peer) keeps its face.
  const own = useAgentAvatar(avatar === undefined && !system ? id : null) ?? null;
  return system ? <SystemAvatar kind={system} size={size} /> : <Avatar name={name} avatar={avatar ?? own} seed={id} agent={agent ? {} : null} size={size} />;
}
