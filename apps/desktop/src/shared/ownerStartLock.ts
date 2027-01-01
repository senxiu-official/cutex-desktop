// 主人启动锁 (cutex `runtime-owner-start-lock`, owner 2026-12-19; cutex docs/stop-idle-agents.md §Owner startup lock):
// a locked agent is started only by the owner by hand — no delegation, message, Director, personal assistant, boot
// start or owner schedule starts it (a scheduled occurrence that needed the start records `ownerStartLocked` and is not
// retried). Default off. The session resource and the idle-runtime list carry `ownerStartLocked` (the list only when
// true); the owner-only update takes `{ enabled }` and no revision fence (store performSessionAction). Hosts without the
// capability show nothing.
import type { SessionResource } from "@cutex-desktop/protocol";
import { isOwnerFeatures } from "./users";

export const OWNER_START_LOCK_FEATURE = "runtime-owner-start-lock";
export const OWNER_START_LOCK_METHOD = "cutex/session/ownerStartLock/update";
export function checkOwnerStartLockParams(params: Record<string, unknown>): void {
  const keys = Object.keys(params);
  if (keys.length !== 1 || keys[0] !== "enabled" || typeof params.enabled !== "boolean") throw new Error("ownerStartLock: params must be { enabled: boolean }");
}

/** The lock as the session says it; a host with the capability that leaves it out means off. */
export function ownerStartLockOf(s: Pick<SessionResource, "ownerStartLocked">): boolean {
  return s.ownerStartLocked === true;
}

/**
 * The 编辑信息 switch: only with the capability, for the owner, on an agent that is not archived; else none. It shows
 * cutex's value from the store (renderer lib/ownerStartLock), not one taken when the panel opened.
 */
export function startLockSwitchOf(features: ReadonlySet<string>, session: Pick<SessionResource, "cutexSessionId" | "lifecycle" | "displayName">, host: string): { host: string; sessionId: string; name: string } | null {
  if (!features.has(OWNER_START_LOCK_FEATURE) || !isOwnerFeatures(features) || session.lifecycle === "retired") return null;
  return { host, sessionId: session.cutexSessionId, name: session.displayName };
}
